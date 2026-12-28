import { activeClipAt, clipEnd, timelineDuration, timelineTicks, toSongTime, toTimelineTime } from "./counts";
import { timedLines } from "./lyrics";
import type { Clip, Note, Project } from "./types";

// The notes stage's "script": the music cut laid out as a column of 8-counts (or 6s or 4s), each with the lyrics sung
// in it. Blocks are numbered straight through the cut (1, 2, 3, …), the way a choreographer counts a piece, even when
// the songs underneath change.

export interface ScriptBeat {
  time: number; // timeline seconds
  count: number; // 1..N
}

export interface ScriptLine {
  key: string;
  time: number; // timeline seconds when the line starts (or when the clip starts, for a line already under way)
  end: number;
  songTime: number; // the line's start in its song
  sourceId: string;
  text: string;
  carried: boolean; // started before this clip did
  index: number; // the line's place in its song's lyrics.lines
}

export interface Block {
  key: string;
  number: number | null; // null for a pickup: beats before the first count 1 of a clip
  start: number;
  end: number;
  clip: Clip;
  beats: ScriptBeat[];
  lines: ScriptLine[];
}

// A moment in an original song, found in the cut. A moment can appear more than once if part of a song is used twice.
export function occurrences(project: Project, sourceId: string, songTime: number) {
  const times: number[] = [];
  for (const clip of project.clips) {
    if (clip.sourceId !== sourceId || songTime < clip.in - 1e-3 || songTime >= clip.out) continue;
    const time = toTimelineTime(clip, songTime);
    if (activeClipAt(project, time + 1e-4)?.id === clip.id) times.push(time);
  }
  return times.sort((a, b) => a - b);
}

export function buildScript(project: Project): Block[] {
  const duration = timelineDuration(project);
  const ticks = timelineTicks(project, 0, duration);
  const blocks: Block[] = [];
  let number = 0;
  for (const tick of ticks) {
    const last = blocks[blocks.length - 1];
    if (!last || tick.count === 1 || tick.clipId !== last.clip.id) {
      const clip = project.clips.find((c) => c.id === tick.clipId)!;
      if (last) last.end = tick.time;
      blocks.push({ key: `${clip.id}:${tick.time.toFixed(3)}`, number: tick.count === 1 ? ++number : null, start: tick.time, end: duration, clip, beats: [], lines: [] });
    }
    blocks[blocks.length - 1].beats.push({ time: tick.time, count: tick.count });
  }
  // The first block starts at 0:00, even if the first beat comes a moment later.
  if (blocks.length) blocks[0].start = 0;

  // A line that comes in a beat early (a pickup, sung on the 8 or the "and" before count 1) belongs to the 8-count it
  // leads into, the way a choreographer hears it.
  for (const line of scriptLines(project)) {
    let block = blockAt(blocks, line.time);
    if (!block) continue;
    const next = blocks[blocks.indexOf(block) + 1];
    const source = project.sources.find((s) => s.id === line.sourceId);
    if (next && next.number !== null && next.clip.id === block.clip.id && source && next.start - line.time <= (60 / source.bpm) * 1.05 + 0.05) block = next;
    block.lines.push(line);
  }
  return blocks;
}

// The block that holds a lyric moment: usually the one it falls in, or the next one if a line there starts as a pickup
// at that moment (see buildScript).
export function lyricBlockAt(blocks: Block[], time: number) {
  const block = blockAt(blocks, time);
  if (!block) return block;
  const next = blocks[blocks.indexOf(block) + 1];
  return next?.lines.some((l) => l.time < next.start - 0.05 && l.time <= time + 0.05 && time < l.end) ? next : block;
}

// Every lyric line heard in the cut, in timeline order. Lyrics are in the song's own time, so a song trimmed to start
// later (clip.in > 0) or moved along the cut shows the same lines at the same moments of the music. Lines without a
// time (tapping stopped part way) are left out until they're timed.
export function scriptLines(project: Project): ScriptLine[] {
  const lines: ScriptLine[] = [];
  for (const clip of project.clips) {
    if (clip.silence) continue;
    const source = project.sources.find((s) => s.id === clip.sourceId);
    const lyrics = source?.lyrics;
    if (!lyrics || lyrics.instrumental || !lyrics.lines.length) continue;
    const timed = timedLines(lyrics);
    timed.forEach((line, i) => {
      const next = timed[i + 1]?.songTime ?? source!.duration;
      if (next <= clip.in + 0.25 || line.songTime >= clip.out) return;
      const carried = line.songTime < clip.in;
      if (carried && !line.line.text) return;
      const time = toTimelineTime(clip, Math.max(line.songTime, clip.in));
      if (activeClipAt(project, time + 1e-4)?.id !== clip.id) return;
      lines.push({ key: `${clip.id}:${line.index}`, time, end: toTimelineTime(clip, Math.min(next, clip.out)), songTime: line.songTime, sourceId: clip.sourceId, text: line.line.text, carried, index: line.index });
    });
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function blockAt(blocks: Block[], time: number) {
  // A moment a hair before a count 1 (within 50 ms) counts as on it.
  let found: Block | undefined = blocks[0];
  for (const block of blocks) {
    if (block.start <= time + 0.05) found = block;
    else break;
  }
  return found;
}

export function lineAt(lines: ScriptLine[], time: number) {
  return lines.find((line) => time >= line.time - 1e-3 && time < line.end);
}

// Where each note shows up: under a block, at a time (and to a time, for a note that covers a stretch). Notes whose
// moment isn't in the cut anymore are kept aside.
export interface PlacedNote {
  note: Note;
  time: number;
  end?: number; // a range note: where it ends on the timeline
  blockKey: string;
  lineKey?: string;
  repeat: boolean; // a second (or later) appearance of the same moment
}

// Which take notes (notes on a take that aren't pinned to the plan yet) to place: none (the plan only), every take's,
// or one take's (watching it).
export type TakeNotes = "none" | "all" | { takeId: string };

export const inPlan = (note: Note) => !note.takeOnly && note.takeTime === undefined;
export function showsNote(note: Note, takeNotes: TakeNotes) {
  if (note.takeTime !== undefined) return false; // after the music: no count to place it on
  if (!note.takeOnly) return true;
  return takeNotes === "all" || (typeof takeNotes === "object" && note.takeId === takeNotes.takeId);
}

export function placeNotes(project: Project, blocks: Block[], takeNotes: TakeNotes = "none") {
  const placed: PlacedNote[] = [];
  const outside: Note[] = [];
  for (const note of project.notes) {
    if (!showsNote(note, takeNotes)) continue;
    const times = occurrences(project, note.sourceId, note.songTime);
    if (!times.length) outside.push(note);
    const ends = note.endSongTime !== undefined ? occurrences(project, note.sourceId, note.endSongTime) : [];
    times.forEach((time, i) => {
      const block = note.on === "lyric" ? lyricBlockAt(blocks, time) : blockAt(blocks, time);
      if (!block) return;
      const line = note.on === "lyric" ? block.lines.filter((l) => l.time <= time + 0.05).pop() : undefined;
      const end = ends.find((e) => e > time);
      placed.push({ note, time, end, blockKey: block.key, lineKey: line?.key, repeat: i > 0 });
    });
  }
  placed.sort((a, b) => a.time - b.time || a.note.createdAt - b.note.createdAt);
  return { placed, outside };
}

// The song moment at a point on the timeline (for pinning a new note there).
export function songMomentAt(project: Project, time: number) {
  const clip = activeClipAt(project, time) ?? project.clips.find((c) => Math.abs(clipEnd(c) - time) < 0.05);
  if (!clip) return null;
  return { sourceId: clip.sourceId, songTime: toSongTime(clip, Math.min(time, clipEnd(clip) - 1e-3)) };
}

export function blockLabel(block: Block, n: number) {
  return block.number === null ? "Pickup" : `${n}-count ${block.number}`;
}

// "8-count 12 · count 3": where a moment falls in the cut's counts.
export function momentLabel(blocks: Block[], n: number, time: number) {
  const block = blockAt(blocks, time);
  if (!block || !block.beats.length) return "";
  const beat = block.beats.reduce((best, b) => (Math.abs(b.time - time) < Math.abs(best.time - time) ? b : best));
  return `${blockLabel(block, n)} · count ${beat.count}`;
}

// The nearest count 1 (or, with phrase false, the nearest count) to a moment in the cut.
export function snapToCount(blocks: Block[], time: number, phrase: boolean) {
  let best: number | null = null;
  for (const block of blocks)
    for (const beat of block.beats) {
      if (phrase && beat.count !== 1) continue;
      if (best === null || Math.abs(beat.time - time) < Math.abs(best - time)) best = beat.time;
    }
  return best ?? time;
}
