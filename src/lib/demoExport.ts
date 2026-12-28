import { drawScene, FRAME_SIZES, itemAt, sceneAt, stretches } from "./demo";
import { getMedia } from "./media";
import { renderOverlay, canEncodeOverlay } from "./pose/overlayVideo";
import type { Demo, DemoItem, Project } from "./types";
import { decodeVideoAudio } from "./video";

// Exporting a demo as an MP4, in the browser. Each frame is drawn with the same scene as the preview (lib/demo.ts):
// every piece showing is moved to exactly the right moment of its video, drawn in its box, and the frame goes to the
// browser's H.264 encoder. The sound (music cut, the videos' own sound, or both) is mixed offline, then ffmpeg.wasm puts
// picture and sound together. It takes a while (each frame waits for its videos), but it matches the preview exactly.

export const DEMO_FPS = 30;
export const canExportDemo = canEncodeOverlay;

interface Options {
  project: Project;
  demo: Demo;
  length: number;
  only: Set<number> | null; // just these tracks (one layer, or one track for a single-angle version), or null for everything
  cut: AudioBuffer | null;
  aspect: (item: DemoItem) => number;
  onStage: (stage: "videos" | "frames" | "sound" | "finishing") => void;
  onProgress: (fraction: number) => void;
  isCancelled: () => boolean;
}

export async function renderDemo({ project, demo, length, only, cut, aspect, onStage, onProgress, isCancelled }: Options): Promise<Blob | null> {
  // Each piece gets its own video (not the preview's), so the preview isn't disturbed.
  onStage("videos");
  const blobs = new Map<string, Blob>();
  for (const id of new Set(demo.items.map((i) => i.takeId))) {
    const take = project.takes.find((t) => t.id === id);
    const blob = take && (await getMedia(take));
    if (blob) blobs.set(id, blob);
  }
  const urls = new Map([...blobs].map(([id, b]) => [id, URL.createObjectURL(b)] as const));
  const videos = new Map<string, HTMLVideoElement>();
  try {
    for (const item of demo.items) {
      const url = urls.get(item.takeId);
      if (!url) continue;
      const v = document.createElement("video");
      v.muted = true;
      v.playsInline = true;
      v.preload = "auto";
      v.src = url;
      await new Promise<void>((resolve, reject) => {
        v.onloadeddata = () => resolve();
        v.onerror = () => reject(new Error(`Couldn't open ${project.takes.find((t) => t.id === item.takeId)?.name ?? "a video"}`));
      });
      videos.set(item.id, v);
    }

    // ---- the picture ----
    onStage("frames");
    const list = stretches(demo, project.takes, length);
    const [width, height] = FRAME_SIZES[demo.aspect];
    const h264 = await renderOverlay({
      width,
      height,
      seconds: length,
      isCancelled,
      onProgress,
      draw: async (g, t) => {
        const scene = sceneAt(demo, project.takes, list, t, aspect, only);
        await Promise.all(scene.map((s) => seekTo(videos.get(s.item.id), s.videoTime)));
        drawScene(g, width, height, scene, (item) => videos.get(item.id) ?? null, (item) => {
          const v = videos.get(item.id);
          return v ? [v.videoWidth, v.videoHeight] : [0, 0];
        });
      },
    });
    if (!h264 || isCancelled()) return null;

    // ---- the sound ----
    onStage("sound");
    const sound = await mixSound(project, demo, length, only, cut, blobs);
    if (isCancelled()) return null;
    onStage("finishing");
    const { muxMp4 } = await import("./exportVideo");
    return await muxMp4(h264, DEMO_FPS, sound);
  } finally {
    for (const v of videos.values()) v.removeAttribute("src");
    for (const u of urls.values()) URL.revokeObjectURL(u);
  }
}

// Move a video to a moment and wait until that frame is ready to draw.
function seekTo(v: HTMLVideoElement | undefined, time: number): Promise<void> {
  if (!v) return Promise.resolve();
  if (Math.abs(v.currentTime - time) < 0.004 && v.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(done, 3000); // a frame that never comes doesn't stop the export
    v.addEventListener("seeked", done, { once: true });
    v.currentTime = time;
  });
}

// The demo's sound: the music cut where it sits (quieter under the videos in a mix), and each piece's own sound
// where it plays, at its volume. A single-angle version has only that track's sound.
async function mixSound(project: Project, demo: Demo, length: number, only: Set<number> | null, cut: AudioBuffer | null, blobs: Map<string, Blob>): Promise<AudioBuffer> {
  const rate = 48000;
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(length * rate)), rate);
  if (cut && demo.sound !== "video") {
    const music = ctx.createBufferSource();
    music.buffer = cut;
    const gain = ctx.createGain();
    gain.gain.value = demo.sound === "mix" ? demo.musicVolume : 1;
    music.connect(gain).connect(ctx.destination);
    music.start(demo.musicAt);
  }
  if (demo.sound !== "music") {
    const decoded = new Map<string, AudioBuffer | null>();
    const decoder = new AudioContext({ sampleRate: rate });
    try {
      for (const item of demo.items) {
        if (item.muted || item.volume <= 0 || (only !== null && !only.has(item.track))) continue;
        if (!decoded.has(item.takeId)) {
          const blob = blobs.get(item.takeId);
          decoded.set(item.takeId, blob ? await decodeVideoAudio(blob, decoder).catch(() => null) : null);
        }
        const buffer = decoded.get(item.takeId);
        if (!buffer) continue;
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const gain = ctx.createGain();
        gain.gain.value = item.volume;
        src.connect(gain).connect(ctx.destination);
        src.start(Math.max(0, itemAt(item, demo, project.takes)), item.in, item.out - item.in);
      }
    } finally {
      void decoder.close();
    }
  }
  return ctx.startRendering();
}
