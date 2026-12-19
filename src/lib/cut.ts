import { clipEnd } from "./counts";
import { makeSilence } from "./project";
import type { Clip, Project } from "./types";

// Editing the music cut as a whole: its rows (tracks), silences, and length.

export const DEFAULT_LIMIT = 180;

// How many rows the cut uses: one, plus one for each row something sits on.
export function rowCount(project: Project) {
  return Math.max(1, ...project.clips.map((c) => c.track + 1));
}

// Close up empty rows, so a row disappears once nothing is on it.
export function compactTracks(clips: Clip[]): Clip[] {
  const used = [...new Set(clips.map((c) => c.track))].sort((a, b) => a - b);
  const map = new Map(used.map((t, i) => [t, i]));
  return clips.map((c) => (c.track === map.get(c.track) ? c : { ...c, track: map.get(c.track)! }));
}

export const cutLength = (project: Project) => Math.max(0, ...project.clips.map(clipEnd));

// Where a silence can go: the start, the end, and every moment between songs (where nothing is playing across it).
export function silenceSpots(project: Project) {
  const times = new Set<number>([0]);
  for (const c of project.clips) {
    times.add(Math.round(c.start * 1000) / 1000);
    times.add(Math.round(clipEnd(c) * 1000) / 1000);
  }
  return [...times].filter((t) => !project.clips.some((c) => c.start < t - 0.001 && clipEnd(c) > t + 0.001)).sort((a, b) => a - b);
}

// Push everything that starts at or after `from` later by `by` seconds (earlier when negative).
function shiftAfter(clips: Clip[], from: number, by: number, exceptId?: string) {
  return clips.map((c) => (c.id !== exceptId && c.start >= from - 0.001 ? { ...c, start: Math.max(0, c.start + by) } : c));
}

export function insertSilence(project: Project, at: number, length = 1): { project: Project; id: string } {
  const silence = makeSilence(at, length);
  return { project: { ...project, clips: [...shiftAfter(project.clips, at, length), silence] }, id: silence.id };
}

export function resizeSilence(project: Project, id: string, length: number): Project {
  const silence = project.clips.find((c) => c.id === id);
  if (!silence) return project;
  const next = Math.max(0.1, Math.min(30, length));
  const by = next - (silence.out - silence.in);
  if (Math.abs(by) < 1e-4) return project;
  const clips = shiftAfter(project.clips, clipEnd(silence), by, id).map((c) => (c.id === id ? { ...c, out: c.in + next } : c));
  return { ...project, clips };
}

// Take a piece out of the cut. Taking out a silence closes the gap it left.
export function removeFromCut(project: Project, id: string): Project {
  const clip = project.clips.find((c) => c.id === id);
  if (!clip) return project;
  let clips = project.clips.filter((c) => c.id !== id);
  if (clip.silence) clips = shiftAfter(clips, clipEnd(clip), -(clip.out - clip.in));
  clips = compactTracks(clips);
  return { ...project, clips, trackCount: Math.max(1, ...clips.map((c) => c.track + 1)) };
}
