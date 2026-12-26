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
  match: number; // how alike the two sounds are where they overlap at the best match (correlation, 0 to 1)
}

export function findOffset(video: AudioBuffer, cut: AudioBuffer): SyncResult {
  const v = onsets(video);
  const c = onsets(cut);
  const minOverlap = Math.min(v.length, c.length, 5 * RATE);
  const scores: number[] = [];
  const lags: number[] = [];
  // lag: the cut sample lined up with the video's first sample (negative when the video starts before the music)
  const matches: number[] = [];
  for (let lag = -(v.length - minOverlap); lag <= c.length - minOverlap; lag++) {
    const from = Math.max(0, -lag);
    const to = Math.min(v.length, c.length - lag);
    let sum = 0;
    let vv = 0;
    let cc = 0;
    for (let i = from; i < to; i++) {
      sum += v[i] * c[i + lag];
      vv += v[i] * v[i];
      cc += c[i + lag] * c[i + lag];
    }
    scores.push(sum / Math.sqrt(to - from));
    matches.push(sum / (Math.sqrt(vv * cc) || 1));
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
  return { start: lags[best] / RATE, confidence: (scores[best] - mean) / sd, match: matches[best] ?? 0 };
}

// A match is trusted when it stands out from every other position AND the sounds really are alike there. Standing out
// alone isn't enough: a long video of other music always has some spot that stands out a little by chance (measured on
// real rehearsal videos against the wrong song: match 0.09 to 0.2; the right song: 0.86 and up).
export const trusted = (r: SyncResult) => r.confidence >= 4 && r.match >= 0.3;

// The video's sound. The browser reads most phone videos directly; when it can't (some phones add a second audio
// track in a format browsers don't play, like spatial audio, and the browser may pick that one) or what it reads is
// silent, ffmpeg (the export engine) pulls each audio track out as plain WAV and the first one with sound is used.
export async function decodeVideoAudio(blob: Blob, ctx: BaseAudioContext, note: (line: string) => void = () => {}) {
  note(`Video file: ${blob.size >= 1e9 ? `${(blob.size / 1e9).toFixed(2)} GB` : `${Math.round(blob.size / 1e6)} MB`}${blob.type ? `, ${blob.type}` : ""}`);
  let direct: AudioBuffer | null = null;
  // The browser can only decode a video it can hold in memory whole; a big phone video (often 2 GB or more) goes
  // straight to ffmpeg, which reads it a piece at a time.
  if (blob.size < 1e9) {
    try {
      direct = await ctx.decodeAudioData(await blob.arrayBuffer());
      note(`Browser read ${direct.duration.toFixed(1)} s of sound, ${direct.numberOfChannels} channel(s), loudest ${loudest(direct).toFixed(3)}`);
      if (!isSilent(direct)) return direct;
    } catch (e) {
      note(`Browser couldn't read it: ${e instanceof Error ? e.message : e}`);
    }
  } else note("Browser skipped (file over 1 GB)");
  const { extractAudioTracks, probeStreams } = await import("./exportVideo");
  try {
    for (const line of await probeStreams(blob)) note(`ffmpeg sees: ${line}`);
    let i = 0;
    for await (const wav of extractAudioTracks(blob)) {
      i++;
      try {
        const sound = await ctx.decodeAudioData(wav.buffer as ArrayBuffer);
        note(`Audio track ${i}: ${sound.duration.toFixed(1)} s, loudest ${loudest(sound).toFixed(3)}`);
        if (!isSilent(sound)) return sound;
      } catch (e) {
        note(`Audio track ${i}: couldn't decode (${e instanceof Error ? e.message : e})`);
      }
    }
    if (!i) note("ffmpeg couldn't pull out any audio track");
  } catch (e) {
    note(`ffmpeg failed: ${e instanceof Error ? e.message : e}`);
  }
  if (direct) return direct; // really silent
  throw new Error("Couldn't read this video's sound");
}

export function loudest(b: AudioBuffer) {
  let peak = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i += 31) peak = Math.max(peak, Math.abs(d[i]));
  }
  return peak;
}

function isSilent(b: AudioBuffer) {
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i += 31) if (Math.abs(d[i]) > 0.0005) return false;
  }
  return true;
}
