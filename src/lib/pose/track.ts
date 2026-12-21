import { createStore, del, get, set } from "idb-keyval";

// The dancers' poses through a video, found once by MediaPipe (see analyze.ts) and kept in this browser only (they're
// too big to sync, and any computer can find them again). Samples are evenly spaced (`fps` a second, from 0:00).
// Each sample has SLOTS places for dancers; a dancer keeps the same place from sample to sample (matched by where
// their body is), so effects that look back in time (trails, sparkles) follow one person.
// Per landmark: x and y (0 to 1 across the video's width and height) and visibility (0 to 1).

export const SLOTS = 6;
export const LANDMARKS = 33;
const PER_POSE = LANDMARKS * 3;
export const VERSION = 1;

export interface PoseTrack {
  version: number;
  fps: number;
  count: number; // samples
  duration: number; // the video's seconds
  width: number; // the video's size, for its shape
  height: number;
  data: Float32Array; // count * SLOTS * LANDMARKS * 3
  present: Uint8Array; // count * SLOTS: 1 when a dancer is in that place
}

export function emptyTrack(count: number, fps: number, duration: number, width: number, height: number): PoseTrack {
  return { version: VERSION, fps, count, duration, width, height, data: new Float32Array(count * SLOTS * PER_POSE), present: new Uint8Array(count * SLOTS) };
}

// ---- the cache (per video file) ----
const poses = createStore("choreographer-poses", "poses");
export async function loadTrack(fileKey: string) {
  const track = await get<PoseTrack>(fileKey, poses).catch(() => undefined);
  return track && track.version === VERSION ? track : null;
}
export const saveTrack = (fileKey: string, track: PoseTrack) => set(fileKey, track, poses);
export const forgetTrack = (fileKey: string) => del(fileKey, poses);

// ---- reading it ----
export interface Pose {
  slot: number;
  p: Float32Array; // LANDMARKS * 3: x, y, visibility
}

const at = (track: PoseTrack, i: number, slot: number) => track.data.subarray((i * SLOTS + slot) * PER_POSE, (i * SLOTS + slot + 1) * PER_POSE);
export const isPresent = (track: PoseTrack, i: number, slot: number) => i >= 0 && i < track.count && track.present[i * SLOTS + slot] === 1;

// The poses at a moment of the video, smoothly in between samples.
export function posesAt(track: PoseTrack, t: number): Pose[] {
  const f = t * track.fps;
  const i = Math.floor(f);
  const k = f - i;
  const result: Pose[] = [];
  for (let slot = 0; slot < SLOTS; slot++) {
    const a = isPresent(track, i, slot);
    const b = isPresent(track, i + 1, slot);
    if (a && b) {
      const pa = at(track, i, slot);
      const pb = at(track, i + 1, slot);
      const p = new Float32Array(PER_POSE);
      for (let j = 0; j < PER_POSE; j++) p[j] = pa[j] + (pb[j] - pa[j]) * k;
      result.push({ slot, p });
    } else if (a && k < 0.5) result.push({ slot, p: at(track, i, slot) });
    else if (b && k >= 0.5) result.push({ slot, p: at(track, i + 1, slot) });
  }
  return result;
}

// One landmark of one dancer at a sample (null when they aren't there or it isn't seen).
export function pointAt(track: PoseTrack, i: number, slot: number, landmark: number, minVisibility = 0.4): [number, number] | null {
  if (!isPresent(track, i, slot)) return null;
  const p = at(track, i, slot);
  return p[landmark * 3 + 2] >= minVisibility ? [p[landmark * 3], p[landmark * 3 + 1]] : null;
}

// Where a pose's body is (the middle of the hips and shoulders that are seen), for matching dancers between samples.
export function center(p: ArrayLike<number>): [number, number] {
  let x = 0, y = 0, n = 0;
  for (const j of [11, 12, 23, 24]) {
    if (p[j * 3 + 2] < 0.3) continue;
    x += p[j * 3];
    y += p[j * 3 + 1];
    n++;
  }
  if (!n) for (let j = 0; j < LANDMARKS; j++) { x += p[j * 3]; y += p[j * 3 + 1]; n++; }
  return [x / n, y / n];
}

// Put the poses found in a sample into the dancers' places: each goes where a dancer was last seen closest to it.
export function placePoses(track: PoseTrack, i: number, found: Float32Array[], last: ({ c: [number, number]; i: number } | null)[]) {
  const centers = found.map(center);
  const pairs: { d: number; f: number; slot: number }[] = [];
  centers.forEach((c, f) => last.forEach((l, slot) => {
    if (!l || i - l.i > track.fps * 2) return; // gone for 2 s: the place is free again
    pairs.push({ d: Math.hypot(c[0] - l.c[0], c[1] - l.c[1]), f, slot });
  }));
  pairs.sort((a, b) => a.d - b.d);
  const slotOf = new Map<number, number>();
  const taken = new Set<number>();
  for (const { d, f, slot } of pairs) {
    if (d > 0.25 || slotOf.has(f) || taken.has(slot)) continue;
    slotOf.set(f, slot);
    taken.add(slot);
  }
  found.forEach((_, f) => {
    if (slotOf.has(f)) return;
    // A new dancer: an empty place, the one unused the longest.
    let best = -1;
    for (let s = 0; s < SLOTS; s++) {
      if (taken.has(s)) continue;
      if (best < 0 || (last[s]?.i ?? -1e9) < (last[best]?.i ?? -1e9)) best = s;
    }
    if (best >= 0) { slotOf.set(f, best); taken.add(best); }
  });
  for (const [f, slot] of slotOf) {
    track.data.set(found[f], (i * SLOTS + slot) * PER_POSE);
    track.present[i * SLOTS + slot] = 1;
    last[slot] = { c: centers[f], i };
  }
}
