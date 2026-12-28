import { FFFSType, FFmpeg } from "@ffmpeg/ffmpeg";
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

// Lets ffmpeg read the video straight from the file, a piece at a time, instead of copying it all in. (A phone video
// is often 2 GB or more, and the browser can't hold a file that big in memory in one piece.) Returns the path to use
// with -i, and a function that lets go of it.
let mounts = 0;
async function mountVideo(f: FFmpeg, video: Blob): Promise<[string, () => Promise<void>]> {
  const dir = `/video-${++mounts}`;
  await f.createDir(dir);
  await f.mount(FFFSType.WORKERFS, { blobs: [{ name: "input", data: video }] }, dir);
  return [`${dir}/input`, async () => {
    await f.unmount(dir).catch(() => {});
    await f.deleteDir(dir).catch(() => {});
  }];
}

// Stop an export in progress. (ffmpeg.wasm can only stop by shutting down; it's loaded again next time.)
export function cancelExport() {
  instance?.terminate();
  instance = null;
}

// What ffmpeg finds in a video: one line per stream (for the Sound details in Final edit).
export async function probeStreams(video: Blob): Promise<string[]> {
  const f = await ffmpeg();
  const [input, release] = await mountVideo(f, video);
  const lines: string[] = [];
  const onLog = ({ message }: { message: string }) => {
    if (/Stream #/.test(message)) lines.push(message.trim());
  };
  f.on("log", onLog);
  try {
    await f.exec(["-hide_banner", "-i", input]);
  } finally {
    f.off("log", onLog);
    await release();
  }
  return lines;
}

// Each audio track of a video as a 48 kHz stereo WAV (for videos whose sound the browser can't read itself).
export async function* extractAudioTracks(video: Blob, maxTracks = 4): AsyncGenerator<Uint8Array> {
  const f = await ffmpeg();
  const [input, release] = await mountVideo(f, video);
  try {
    for (let i = 0; i < maxTracks; i++) {
      const code = await f.exec(["-v", "error", "-i", input, "-map", `0:a:${i}`, "-vn", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s16le", "-y", "probe.wav"]);
      if (code !== 0) {
        await f.deleteFile("probe.wav").catch(() => {});
        if (i > 0) break; // no more tracks
        continue;
      }
      const data = await f.readFile("probe.wav");
      await f.deleteFile("probe.wav").catch(() => {});
      if (data instanceof Uint8Array && data.length > 1000) yield data;
    }
  } finally {
    await f.deleteFile("probe.wav").catch(() => {});
    await release();
  }
}

export interface ExportOptions {
  video: Blob;
  segments: Segment[];
  look: Look;
  sound: AudioBuffer;
  height: number | null; // e.g. 720; null keeps the video's size
  overlay?: { h264: Uint8Array; fps: number } | null; // an effect, blended on with "screen" (see lib/pose/overlayVideo.ts)
  onStage: (stage: "loading" | "encoding") => void;
  onProgress: (fraction: number) => void;
}

export async function exportMp4({ video, segments, look, sound, height, overlay, onStage, onProgress }: ExportOptions): Promise<Blob> {
  onStage("loading");
  const f = await ffmpeg();
  onStage("encoding");
  const total = editedLength(segments);
  const onLog = ({ message }: { message: string }) => {
    const m = message.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/);
    if (m) onProgress(Math.min(1, (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) / (total || 1)));
  };
  f.on("log", onLog);
  const [input, release] = await mountVideo(f, video);
  try {
    await f.writeFile("sound.wav", new Uint8Array(await encodeWav(sound).arrayBuffer()));
    if (overlay) await f.writeFile("fx.h264", overlay.h264);
    const parts = segments.map((s, i) => `[0:v]trim=start=${s.in.toFixed(3)}:end=${s.out.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
    const joined = segments.length > 1 ? `${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0[cut]` : "";
    const size = height ? `scale=-2:'min(${height},ih)'` : "scale=trunc(iw/2)*2:trunc(ih/2)*2";
    const color = ffmpegLook(look);
    const base = `[${segments.length > 1 ? "cut" : "v0"}]${[color, size].filter(Boolean).join(",")}`;
    // The effect is blended in RGB (screen in YUV would shift the colors), at the video's size.
    const finish = overlay
      ? `${base},format=gbrp[base];[2:v]format=gbrp[fx0];[fx0][base]scale2ref=w=main_w:h=main_h[fx][base2];[base2][fx]blend=all_mode=screen,format=yuv420p[out]`
      : `${base},format=yuv420p[out]`;
    const graph = [...parts, joined, finish].filter(Boolean).join(";");
    const code = await f.exec([
      "-i", input, "-i", "sound.wav",
      ...(overlay ? ["-f", "h264", "-framerate", String(overlay.fps), "-i", "fx.h264"] : []),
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
    for (const name of ["sound.wav", "fx.h264", "out.mp4"]) await f.deleteFile(name).catch(() => {});
    await release();
  }
}

// An H.264 stream (Annex B, made by the browser's encoder) and a sound, put together as an MP4. The picture is copied
// as is; only the sound is encoded (AAC).
export async function muxMp4(h264: Uint8Array, fps: number, sound: AudioBuffer): Promise<Blob> {
  const f = await ffmpeg();
  try {
    await f.writeFile("mux.h264", h264);
    await f.writeFile("mux.wav", new Uint8Array(await encodeWav(sound).arrayBuffer()));
    const code = await f.exec(["-f", "h264", "-framerate", String(fps), "-i", "mux.h264", "-i", "mux.wav", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", "mux.mp4"]);
    if (code !== 0) throw new Error("ffmpeg couldn't put the video together");
    const data = await f.readFile("mux.mp4");
    return new Blob([data as Uint8Array<ArrayBuffer>], { type: "video/mp4" });
  } finally {
    for (const name of ["mux.h264", "mux.wav", "mux.mp4"]) await f.deleteFile(name).catch(() => {});
  }
}
