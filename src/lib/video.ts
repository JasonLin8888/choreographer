// Videos of the dance: recording format, length, and lining an uploaded video up with the music cut.

// The best format this browser can record: MP4 where it can (it opens everywhere, including QuickTime and YouTube),
// otherwise WebM.
export function recordingMime() {
  const options = ["video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

export const extensionFor = (mime: string) => (mime.includes("mp4") ? "mp4" : mime.includes("quicktime") ? "mov" : "webm");

// A video's length, read from the file. (Recordings in some formats don't say; then the caller's timing is used.)
export function videoDuration(blob: Blob): Promise<number> {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(blob);
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(video.duration) ? video.duration : 0);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    video.src = url;
  });
}

// Lining a video up with the music: both soundtracks are boiled down to an "onset" curve (how much louder each moment
// is than the one before, which spikes on beats and hits), and the video's curve is slid along the cut's to find where
// they match best. Works for videos filmed with the music playing in the room.
const RATE = 50; // curve samples per second (20 ms steps)

function onsets(buffer: AudioBuffer) {
  const step = Math.floor(buffer.sampleRate / RATE);
  const frames = Math.floor(buffer.length / step);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (const data of channels) for (let i = f * step; i < (f + 1) * step; i += 4) sum += data[i] * data[i];
    energy[f] = Math.log1p(sum * 1000);
  }
  const curve = new Float32Array(frames);
  for (let f = 1; f < frames; f++) curve[f] = Math.max(0, energy[f] - energy[f - 1]);
  // Zero mean, unit variance, so loud and quiet recordings compare fairly.
  let mean = 0;
  for (const v of curve) mean += v;
  mean /= frames || 1;
  let variance = 0;
  for (let f = 0; f < frames; f++) {
    curve[f] -= mean;
    variance += curve[f] * curve[f];
  }
  const sd = Math.sqrt(variance / (frames || 1)) || 1;
  for (let f = 0; f < frames; f++) curve[f] /= sd;
  return curve;
}

export interface SyncResult {
  start: number; // timeline seconds at the video's 0:00
  confidence: number; // how many standard deviations the best match stands out from all the others
}

export function findOffset(video: AudioBuffer, cut: AudioBuffer): SyncResult {
  const v = onsets(video);
  const c = onsets(cut);
  const minOverlap = Math.min(v.length, c.length, 5 * RATE);
  const scores: number[] = [];
  const lags: number[] = [];
  // lag: the cut sample lined up with the video's first sample (negative when the video starts before the music)
  for (let lag = -(v.length - minOverlap); lag <= c.length - minOverlap; lag++) {
    const from = Math.max(0, -lag);
    const to = Math.min(v.length, c.length - lag);
    let sum = 0;
    for (let i = from; i < to; i++) sum += v[i] * c[i + lag];
    scores.push(sum / Math.sqrt(to - from));
    lags.push(lag);
  }
  let best = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
  // How far the best match stands out from all the others (in standard deviations).
  let mean = 0;
  for (const s of scores) mean += s;
  mean /= scores.length || 1;
  let variance = 0;
  for (const s of scores) variance += (s - mean) ** 2;
  const sd = Math.sqrt(variance / (scores.length || 1)) || 1;
  return { start: lags[best] / RATE, confidence: (scores[best] - mean) / sd };
}

// Above this, a match is trusted.
export const CONFIDENT = 4;

export async function decodeVideoAudio(blob: Blob, ctx: BaseAudioContext) {
  return ctx.decodeAudioData(await blob.arrayBuffer());
}
