import { FFmpeg } from "@ffmpeg/ffmpeg";
import coreURL from "@ffmpeg/core?url";
import wasmURL from "@ffmpeg/core/wasm?url";
import { encodeWav } from "./audio/engine";
import { editedLength } from "./finalEdit";
import { ffmpegLook } from "./looks";
import type { Look, Segment } from "./types";

// Exporting the final video as an MP4, made in the browser by ffmpeg.wasm. Its engine (about 31 MB) comes with the
// app and is loaded the first time someone exports; after that the browser keeps it.

let instance: FFmpeg | null = null;
let loading: Promise<FFmpeg> | null = null;

function ffmpeg() {
  if (instance) return Promise.resolve(instance);
  loading ??= (async () => {
    const f = new FFmpeg();
    await f.load({ coreURL, wasmURL });
    instance = f;
    return f;
  })().finally(() => (loading = null));
  return loading;
}

export const ffmpegReady = () => instance !== null;

// Stop an export in progress. (ffmpeg.wasm can only stop by shutting down; it's loaded again next time.)
export function cancelExport() {
  instance?.terminate();
  instance = null;
}

export interface ExportOptions {
  video: Blob;
  segments: Segment[];
  look: Look;
  sound: AudioBuffer;
  height: number | null; // e.g. 720; null keeps the video's size
  onStage: (stage: "loading" | "encoding") => void;
  onProgress: (fraction: number) => void;
}

export async function exportMp4({ video, segments, look, sound, height, onStage, onProgress }: ExportOptions): Promise<Blob> {
  onStage("loading");
  const f = await ffmpeg();
  onStage("encoding");
  const total = editedLength(segments);
  const onLog = ({ message }: { message: string }) => {
    const m = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (m) onProgress(Math.min(1, (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / (total || 1)));
  };
  f.on("log", onLog);
  try {
    await f.writeFile("input", new Uint8Array(await video.arrayBuffer()));
    await f.writeFile("sound.wav", new Uint8Array(await encodeWav(sound).arrayBuffer()));
    const parts = segments.map((s, i) => `[0:v]trim=start=${s.in.toFixed(3)}:end=${s.out.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
    const joined = segments.length > 1 ? `${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0[cut]` : "";
    const size = height ? `scale=-2:'min(${height},ih)'` : "scale=trunc(iw/2)*2:trunc(ih/2)*2";
    const color = ffmpegLook(look);
    const finish = `[${segments.length > 1 ? "cut" : "v0"}]${[color, size, "format=yuv420p"].filter(Boolean).join(",")}[out]`;
    const graph = [...parts, joined, finish].filter(Boolean).join(";");
    const code = await f.exec([
      "-i", "input", "-i", "sound.wav",
      "-filter_complex", graph,
      "-map", "[out]", "-map", "1:a",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "21",
      "-c:a", "aac", "-b:a", "192k",
      "-shortest", "-movflags", "+faststart",
      "out.mp4",
    ]);
    if (code !== 0) throw new Error("ffmpeg couldn't make the video");
    const data = await f.readFile("out.mp4");
    onProgress(1);
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "video/mp4" });
  } finally {
    f.off("log", onLog);
    for (const name of ["input", "sound.wav", "out.mp4"]) await f.deleteFile(name).catch(() => {});
  }
}
