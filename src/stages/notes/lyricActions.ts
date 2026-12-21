import { engine } from "../../lib/audio/engine";
import { activeClipAt, beatLength, nearestBeatIndex, beatTime, toSongTime } from "../../lib/counts";
import { lineTime, setLineStart } from "../../lib/lyrics";
import { scriptLines, type ScriptLine } from "../../lib/script";
import { useProject } from "../../lib/store";
import type { Lyrics, Project } from "../../lib/types";

// Changes to a song's lyrics from the Notes page, each one undo step. Notes pinned to a lyric point at the moment the
// line starts, so when a line (or all the lyrics) moves, the notes on it move along and stay on the same words.

const NEAR = 0.06;

export function changeLyrics(sourceId: string, fn: (lyrics: Lyrics) => Lyrics) {
  useProject.getState().commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === sourceId && s.lyrics ? { ...s, lyrics: fn(s.lyrics) } : s)) }));
}

// Move all of a song's lyrics earlier (negative) or later.
export function shiftLyrics(sourceId: string, delta: number) {
  if (!delta) return;
  useProject.getState().commit((p) => ({
    ...p,
    sources: p.sources.map((s) => (s.id === sourceId && s.lyrics ? { ...s, lyrics: { ...s.lyrics, offset: Math.round((s.lyrics.offset + delta) * 1000) / 1000 } } : s)),
    notes: p.notes.map((n) => (n.sourceId === sourceId && n.on === "lyric" ? { ...n, songTime: n.songTime + delta } : n)),
  }));
}

// Move one line's start to a song time (as heard). Returns the line's new place in the lyrics (lines stay in time order).
export function moveLine(sourceId: string, index: number, songTime: number, text?: string) {
  let place = index;
  useProject.getState().commit((p) => {
    const source = p.sources.find((s) => s.id === sourceId);
    const lyrics = source?.lyrics;
    if (!lyrics?.lines[index]) return p;
    const was = lineTime(lyrics, lyrics.lines[index]);
    const withText = text === undefined ? lyrics : { ...lyrics, lines: lyrics.lines.map((l, i) => (i === index ? { ...l, text } : l)) };
    const moved = setLineStart(withText, index, songTime);
    place = moved.index;
    const now = lineTime(moved.lyrics, moved.lyrics.lines[moved.index]);
    return {
      ...p,
      sources: p.sources.map((s) => (s.id === sourceId ? { ...s, lyrics: moved.lyrics } : s)),
      notes: p.notes.map((n) => (n.sourceId === sourceId && n.on === "lyric" && Math.abs(n.songTime - was) < NEAR ? { ...n, songTime: now } : n)),
    };
  });
  return place;
}

// The song time a number of counts from a moment (in the song's own beat grid), landing on a count.
export function countsFrom(project: Project, sourceId: string, songTime: number, counts: number) {
  const source = project.sources.find((s) => s.id === sourceId);
  if (!source) return songTime;
  const index = nearestBeatIndex(source, songTime);
  const onBeat = Math.abs(beatTime(source, index) - songTime) < beatLength(source) * 0.15;
  // Off the beat, the first step lands on the nearest count in that direction.
  const from = onBeat ? index : counts > 0 ? Math.floor((songTime - source.count1) / beatLength(source)) : Math.ceil((songTime - source.count1) / beatLength(source));
  return beatTime(source, from + counts);
}

// The next count 1 after a moment in the song.
export function nextCountOne(project: Project, sourceId: string, songTime: number) {
  const source = project.sources.find((s) => s.id === sourceId);
  if (!source) return songTime;
  const n = project.countsPerPhrase;
  const step = beatLength(source) * n;
  return source.count1 + Math.floor((songTime - source.count1) / step + 1 + 1e-6) * step;
}

// Make the beat nearest a moment in a song a count 1, keeping the tempo: every 8-count (or 6 or 4) of the song moves to
// start there. Snaps to the song's beat, since a line's time is often a little off the beat it's sung on. count1 is
// walked back by whole phrases to near the song's start, like the detected one (any count 1 gives the same counts).
export function startPhraseAt(sourceId: string, songTime: number) {
  useProject.getState().commit((p) => {
    const source = p.sources.find((s) => s.id === sourceId);
    if (!source) return p;
    const phrase = beatLength(source) * p.countsPerPhrase;
    let count1 = beatTime(source, nearestBeatIndex(source, songTime));
    while (count1 - phrase >= 0) count1 -= phrase;
    count1 = Math.round(count1 * 1000) / 1000;
    if (Math.abs(count1 - source.count1) < 1e-3) return p;
    return { ...p, sources: p.sources.map((s) => (s.id === sourceId ? { ...s, count1 } : s)) };
  });
}

// The moment heard right now in a song, if the cut is playing that song (allowing for the speakers' delay).
export function heardSongTime(project: Project, sourceId: string) {
  const at = engine.position() - (engine.playing ? engine.latency() : 0);
  const clip = activeClipAt(project, at);
  if (!clip || clip.sourceId !== sourceId) return null;
  return toSongTime(clip, at);
}

// The song's lines heard in the cut, in order.
export const linesInCut = (project: Project, sourceId: string): ScriptLine[] => scriptLines(project).filter((l) => l.sourceId === sourceId && l.text);

// Play a song's part of the cut from a little before a line, to check the lyrics light up on time.
export function playFrom(project: Project, line: ScriptLine | undefined, lead = 2) {
  if (!line) return;
  engine.play(project, Math.max(0, line.time - lead));
}
