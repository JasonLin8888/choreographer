// The effect as a video of its own, for the export: each frame is drawn on black and encoded as H.264 by the
// browser's own encoder (WebCodecs, usually the graphics chip, so it's quick). ffmpeg then blends it onto the video
// with "screen" (light adds to the picture; black changes nothing), the same as the preview's mix-blend-mode.
// A mostly black video is tiny, so this costs little memory, unlike a picture per frame.

export const OVERLAY_FPS = 30;

export interface OverlayOptions {
  width: number;
  height: number;
  seconds: number; // of the finished video
  draw: (g: OffscreenCanvasRenderingContext2D, editedTime: number) => void | Promise<void>;
  onProgress: (fraction: number) => void;
  isCancelled: () => boolean;
}

export const canEncodeOverlay = () => typeof VideoEncoder !== "undefined" && typeof OffscreenCanvas !== "undefined";

async function config(width: number, height: number): Promise<VideoEncoderConfig> {
  for (const codec of ["avc1.640028", "avc1.4d0028", "avc1.42002a", "avc1.42001f"]) {
    const c: VideoEncoderConfig = { codec, width, height, bitrate: Math.round(width * height * OVERLAY_FPS * 0.15), framerate: OVERLAY_FPS, avc: { format: "annexb" } };
    if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) return c;
  }
  throw new Error("This browser can't make the effect's frames (it has no H.264 encoder). Try Chrome or Edge.");
}

// Returns the H.264 stream (Annex B), or null when cancelled.
export async function renderOverlay({ width, height, seconds, draw, onProgress, isCancelled }: OverlayOptions): Promise<Uint8Array | null> {
  width -= width % 2;
  height -= height % 2;
  const chunks: Uint8Array[] = [];
  let failed: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const bytes = new Uint8Array(chunk.byteLength);
      chunk.copyTo(bytes);
      chunks.push(bytes);
    },
    error: (e) => (failed = e instanceof Error ? e : new Error(String(e))),
  });
  encoder.configure(await config(width, height));
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext("2d")!;
  const frames = Math.max(1, Math.ceil(seconds * OVERLAY_FPS));
  try {
    for (let i = 0; i < frames; i++) {
      if (isCancelled()) return null;
      if (failed) throw failed;
      g.globalAlpha = 1;
      g.fillStyle = "#000";
      g.fillRect(0, 0, width, height);
      await draw(g, i / OVERLAY_FPS);
      const frame = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / OVERLAY_FPS), duration: Math.round(1e6 / OVERLAY_FPS) });
      encoder.encode(frame, { keyFrame: i % (OVERLAY_FPS * 2) === 0 });
      frame.close();
      while (encoder.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 1));
      if (i % 15 === 0) {
        onProgress(i / frames);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (failed) throw failed;
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
  onProgress(1);
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
