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

// Put a clip (new or moved) on a row at about `start`, making room for it (moving `start` is where it was dragged to,
// after closing its old gap). It goes after the clips on that row whose
// middles are before `start` (never overlapping the one just before it), and if it runs into the next clip, that clip
// and every clip after it on the row move later by the same amount, so the gaps between them are kept.
export function placeClip(clips: Clip[], clip: Clip, track: number, start: number): Clip[] {
  // A clip moved along its own row first closes the gap it leaves, so the clips after it keep their spacing.
  const old = clips.find((c) => c.id === clip.id);
  if (old && old.track === track) clips = shiftAfter(clips.filter((c) => c.id !== old.id), clipEnd(old), -(old.out - old.in)).filter((c) => c.track === track).concat(clips.filter((c) => c.track !== track));
  const others = clips.filter((c) => c.id !== clip.id && c.track === track).sort((a, b) => a.start - b.start);
  const rest = clips.filter((c) => c.id !== clip.id && c.track !== track);
  const length = clip.out - clip.in;
  let i = others.findIndex((c) => c.start + (c.out - c.in) / 2 > start);
  if (i < 0) i = others.length;
  const prevEnd = i > 0 ? clipEnd(others[i - 1]) : 0;
  const at = Math.max(0, start, prevEnd);
  const push = i < others.length ? Math.max(0, at + length - others[i].start) : 0;
  const after = others.map((c, j) => (j >= i && push > 0 ? { ...c, start: c.start + push } : c));
  return compactTracks([...rest, ...after, { ...clip, track, start: at }]);
}

// Where placeClip would put a clip, for showing it while dragging.
export function placedStart(clips: Clip[], clip: Clip, track: number, start: number) {
  return placeClip(clips, clip, track, start).find((c) => c.id === clip.id)!.start;
}

// The first row's clips back to back, with `gap` seconds between them.
export function lineUp(project: Project, gap = 0): Project {
  let at = 0;
  const row = project.clips.filter((c) => c.track === 0).sort((a, b) => a.start - b.start);
  const moved = new Map<string, number>();
  row.forEach((c, i) => {
    moved.set(c.id, at);
    at += c.out - c.in + (i < row.length - 1 ? gap : 0);
  });
  return { ...project, clips: project.clips.map((c) => (moved.has(c.id) ? { ...c, start: moved.get(c.id)! } : c)) };
}

// Every song fades in and out over `seconds`, in the same shape.
export function fadeEverySong(project: Project, seconds = 3, shape: Clip["fadeInShape"] = "smooth"): Project {
  return {
    ...project,
    clips: project.clips.map((c) => {
      if (c.silence) return c;
      const fade = Math.min(seconds, (c.out - c.in) / 2);
      return { ...c, fadeIn: fade, fadeOut: fade, fadeInShape: shape, fadeOutShape: shape, fadeInFrom: 0, fadeOutTo: 0 };
    }),
  };
}
