import { NO_LOOK } from "./looks";
import type { FinalEdit, Segment, Take } from "./types";
import { uid } from "./util";
import { findOffset, type SyncResult } from "./video";

// The final edit: which parts of the video are kept (trimming the ends and cutting out stops), and the soundtrack that
// goes with them. Times are the video's own seconds unless they're called "edited" (seconds into the finished video).

export const MIN_PART = 0.2;

export function newEdit(take: Take): FinalEdit {
  return { takeId: take.id, segments: [{ id: uid("g_"), in: 0, out: take.duration }], sound: "music", look: { ...NO_LOOK } };
}

export const editedLength = (segments: Segment[]) => segments.reduce((sum, s) => sum + (s.out - s.in), 0);

// Where in the music cut a moment of the video falls, for a part (its own line-up, or the video's).
export const partStart = (segment: Segment, take: Take) => segment.start ?? take.start;

export const segmentAt = (segments: Segment[], t: number) => segments.find((s) => t >= s.in - 1e-4 && t < s.out - 1e-4);

// The finished video's time at a moment of the video (in a cut-out part: where the next kept part starts).
export function editedTimeAt(segments: Segment[], t: number) {
  let sum = 0;
  for (const s of segments) {
    if (t < s.in) return sum;
    if (t < s.out) return sum + (t - s.in);
    sum += s.out - s.in;
  }
  return sum;
}

// The video's time at a moment of the finished video.
export function videoTimeAt(segments: Segment[], edited: number) {
  let sum = 0;
  for (const s of segments) {
    const length = s.out - s.in;
    if (edited < sum + length) return s.in + (edited - sum);
    sum += length;
  }
  const last = segments[segments.length - 1];
  return last ? last.out : 0;
}

export function split(segments: Segment[], t: number): Segment[] {
  const s = segmentAt(segments, t);
  if (!s || t - s.in < MIN_PART || s.out - t < MIN_PART) return segments;
  return segments.flatMap((x) => (x === s ? [{ ...s, out: t }, { ...s, id: uid("g_"), in: t }] : [x]));
}

// Keep only what's from t on (or, with `end`, up to t).
export function trimAt(segments: Segment[], t: number, end: boolean): Segment[] {
  const kept = segments
    .map((s) => (end ? { ...s, out: Math.min(s.out, t) } : { ...s, in: Math.max(s.in, t) }))
    .filter((s) => s.out - s.in >= MIN_PART);
  return kept.length ? kept : segments;
}

// The cut-out stretches between and around the kept parts.
export function gaps(segments: Segment[], duration: number) {
  const result: { from: number; to: number }[] = [];
  let at = 0;
  for (const s of segments) {
    if (s.in - at > 1e-3) result.push({ from: at, to: s.in });
    at = s.out;
  }
  if (duration - at > 1e-3) result.push({ from: at, to: duration });
  return result;
}

// Put a cut-out stretch back, joined to the part before it (or after it).
export function restore(segments: Segment[], gap: { from: number; to: number }): Segment[] {
  const before = segments.find((s) => Math.abs(s.out - gap.from) < 1e-3);
  const after = segments.find((s) => Math.abs(s.in - gap.to) < 1e-3);
  if (before && after && before.start === after.start) return segments.filter((s) => s !== after).map((s) => (s === before ? { ...s, out: after.out } : s));
  if (before) return segments.map((s) => (s === before ? { ...s, out: gap.to } : s));
  if (after) return segments.map((s) => (s === after ? { ...s, in: gap.from } : s));
  return [...segments, { id: uid("g_"), in: gap.from, out: gap.to }].sort((a, b) => a.in - b.in);
}

// The finished video's sound: for each kept part, the matching stretch of `source` (the rendered music cut, or the
// video's own sound), back to back, with a few milliseconds of fade at each join so cuts don't click. `sourceTime`
// says where in the source a moment of the video is.
export function soundtrack(segments: Segment[], source: AudioBuffer | null, sourceTime: (segment: Segment, t: number) => number, sampleRate = 44100) {
  const rate = source?.sampleRate ?? sampleRate;
  const length = Math.max(1, Math.round(editedLength(segments) * rate));
  const out = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: rate });
  if (!source) return out;
  const fade = Math.round(0.006 * rate);
  let at = 0;
  for (const s of segments) {
    const n = Math.round((s.out - s.in) * rate);
    const from = Math.round(sourceTime(s, s.in) * rate);
    for (let c = 0; c < 2; c++) {
      const input = source.getChannelData(Math.min(c, source.numberOfChannels - 1));
      const output = out.getChannelData(c);
      for (let i = 0; i < n && at + i < length; i++) {
        const j = from + i;
        if (j < 0 || j >= input.length) continue;
        const edge = Math.min(i, n - 1 - i);
        output[at + i] = input[j] * (edge < fade ? edge / fade : 1);
      }
    }
    at += n;
  }
  return out;
}

// Line one part up with the music cut by its sound alone (for when the dancers stopped and restarted the music).
export function lineUpPart(videoSound: AudioBuffer, cut: AudioBuffer, segment: Segment): SyncResult {
  const rate = videoSound.sampleRate;
  const from = Math.floor(segment.in * rate);
  const n = Math.max(1, Math.floor((segment.out - segment.in) * rate));
  const part = new AudioBuffer({ length: n, numberOfChannels: videoSound.numberOfChannels, sampleRate: rate });
  for (let c = 0; c < videoSound.numberOfChannels; c++) part.copyToChannel(videoSound.getChannelData(c).subarray(from, from + n), c);
  const result = findOffset(part, cut);
  return { ...result, start: result.start - segment.in };
}
