import type { Clip, CountsPerPhrase, Project, Source } from "./types";

// Counts. Each song has its own beat grid (Source.bpm and Source.count1, in the song's time). A clip shows the part of
// the grid it covers, and the timeline's count ruler is stitched together from whichever clip is "in charge" at each
// moment: the one that started most recently.

export const beatLength = (source: Source) => 60 / source.bpm;

// Which beat (any whole number, negative before count 1) is nearest a time in the song.
export function nearestBeatIndex(source: Source, songTime: number) {
  return Math.round((songTime - source.count1) / beatLength(source));
}

export const beatTime = (source: Source, index: number) => source.count1 + index * beatLength(source);

// 1..N for a beat index.
export function countNumber(index: number, n: CountsPerPhrase) {
  return (((index % n) + n) % n) + 1;
}

// The song time of the nearest beat, or the nearest count 1 when `phrase` is true.
export function snapSongTime(source: Source, songTime: number, n: CountsPerPhrase, phrase: boolean) {
  const step = phrase ? n : 1;
  const index = Math.round((songTime - source.count1) / (beatLength(source) * step)) * step;
  return beatTime(source, index);
}

// Where a song time falls in the counts, e.g. { eight: 3, count: 5, offBeat: 0.02 } = the 5 of the third 8-count
// (eights are counted from the song's count 1, starting at 1). offBeat is how far from the beat, in beats.
export function countAt(source: Source, songTime: number, n: CountsPerPhrase) {
  const exact = (songTime - source.count1) / beatLength(source);
  const index = Math.round(exact);
  return { eight: Math.floor(index / n) + 1, count: countNumber(index, n), offBeat: exact - index, index };
}

export function describeCount(source: Source, songTime: number, n: CountsPerPhrase) {
  const { eight, count, offBeat } = countAt(source, songTime, n);
  const off = Math.abs(offBeat) < 0.08 ? "" : offBeat > 0 ? " (a little after)" : " (a little before)";
  const half = Math.abs(Math.abs(offBeat) - 0.5) < 0.1;
  if (half) return `${eight > 0 ? `${n}-count ${eight}, ` : ""}the “&” ${offBeat > 0 ? "after" : "before"} ${count}`;
  return `${eight > 0 ? `${n}-count ${eight}, ` : "Before count 1, "}count ${count}${off}`;
}

export const clipEnd = (clip: Clip) => clip.start + (clip.out - clip.in);
export const clipDuration = (clip: Clip) => clip.out - clip.in;
export const toSongTime = (clip: Clip, timelineTime: number) => clip.in + (timelineTime - clip.start);
export const toTimelineTime = (clip: Clip, songTime: number) => clip.start + (songTime - clip.in);

export function timelineDuration(project: Project) {
  return project.clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
}

// The clip in charge of the counts at a moment: of the clips playing then, the one that started last.
export function activeClipAt(project: Project, time: number) {
  let best: Clip | null = null;
  for (const clip of project.clips) {
    if (clip.silence) continue;
    if (time >= clip.start && time < clipEnd(clip) && (!best || clip.start > best.start)) best = clip;
  }
  return best;
}

export interface Tick {
  time: number; // timeline seconds
  count: number; // 1..N
  eight: number; // in the song's own counts (0 or less before its count 1)
  clipId: string;
  number?: number; // the 8-count's number in the whole cut, counted straight through as in Notes (see numberTicks)
}

// Number the 8-counts straight through the cut, the way Notes does: every count 1 starts the next one.
export function numberTicks(ticks: Tick[]) {
  let number = 0;
  for (const tick of ticks) {
    if (tick.count === 1) number++;
    tick.number = Math.max(1, number);
  }
  return ticks;
}

// Every beat on the timeline between two times, from the clip in charge at each beat.
export function timelineTicks(project: Project, from: number, to: number): Tick[] {
  const ticks: Tick[] = [];
  const n = project.countsPerPhrase;
  for (const clip of project.clips) {
    const source = project.sources.find((s) => s.id === clip.sourceId);
    if (!source) continue;
    const start = Math.max(from, clip.start);
    const end = Math.min(to, clipEnd(clip));
    if (end <= start) continue;
    const first = Math.ceil((toSongTime(clip, start) - source.count1) / beatLength(source) - 1e-6);
    for (let i = first; ; i++) {
      const time = toTimelineTime(clip, beatTime(source, i));
      if (time >= end) break;
      if (activeClipAt(project, time)?.id !== clip.id) continue;
      ticks.push({ time, count: countNumber(i, n), eight: Math.floor(i / n) + 1, clipId: clip.id });
    }
  }
  return ticks.sort((a, b) => a.time - b.time);
}
