import type { LyricLine, Lyrics, Source } from "./types";

// Lyrics come from LRCLIB (lrclib.net), a free library of time-synced lyrics, or are pasted in. Synced lyrics are in
// LRC format: "[01:23.45] a line", one timestamp (or several) per line.

const TIMESTAMP = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g;

export function parseLrc(text: string): { lines: LyricLine[]; synced: boolean } {
  const offsetMatch = text.match(/\[offset:\s*([+-]?\d+)\s*\]/i);
  const offset = offsetMatch ? Number(offsetMatch[1]) / 1000 : 0;
  const timed: LyricLine[] = [];
  const plain: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TIMESTAMP)];
    const words = raw.replace(TIMESTAMP, "").trim();
    if (stamps.length) {
      for (const s of stamps) timed.push({ time: Math.max(0, Number(s[1]) * 60 + Number(s[2].replace(":", ".")) - offset), text: words });
    } else if (words && !/^\[[a-z]+:.*\]$/i.test(words)) {
      plain.push({ time: -1, text: words });
    }
  }
  if (timed.length >= 2) return { lines: timed.sort((a, b) => a.time - b.time), synced: true };
  return { lines: plain, synced: false };
}

export interface LrclibResult {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export async function searchLrclib(query: string, signal?: AbortSignal): Promise<LrclibResult[]> {
  const response = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, { signal });
  if (!response.ok) throw new Error(`LRCLIB answered ${response.status}`);
  const results = (await response.json()) as LrclibResult[];
  return Array.isArray(results) ? results : [];
}

// The likeliest match for a song: synced lyrics whose track length is within a few seconds of the file's.
export function bestMatch(results: LrclibResult[], duration: number) {
  const close = results.filter((r) => Math.abs(r.duration - duration) <= 4);
  return close.find((r) => r.syncedLyrics) ?? close.find((r) => r.instrumental) ?? null;
}

export function lyricsFromResult(result: LrclibResult): Lyrics {
  if (result.instrumental) return { lines: [], synced: true, origin: "lrclib", instrumental: true, title: result.trackName, artist: result.artistName, offset: 0 };
  const parsed = parseLrc(result.syncedLyrics || result.plainLyrics || "");
  return { ...parsed, origin: "lrclib", title: result.trackName, artist: result.artistName, offset: 0 };
}

// A search phrase from a file name: drop things like "(Official Video)", "[Lyrics]", "320kbps".
export function searchPhrase(source: Source) {
  return source.name
    .replace(/[([](official|lyrics?|audio|video|mv|hd|hq|visuali[sz]er|remaster(ed)?|\d+ ?kbps)[^)\]]*[)\]]/gi, "")
    .replace(/\b(official (music )?video|lyrics?|audio)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

// A line's time in the song, with the song's lyric offset applied.
export const lineTime = (lyrics: Lyrics, line: LyricLine) => line.time + lyrics.offset;

// Lines that have a time, in time order, with their place in lyrics.lines (a line tapped in part way can leave others
// at -1, untimed).
export function timedLines(lyrics: Lyrics) {
  return lyrics.lines
    .map((line, index) => ({ line, index, songTime: lineTime(lyrics, line) }))
    .filter((l) => l.line.time >= 0)
    .sort((a, b) => a.songTime - b.songTime || a.index - b.index);
}

export const untimedCount = (lyrics: Lyrics) => lyrics.lines.filter((l) => l.time < 0).length;

// Lines (and their translations, which are matched to the lines in order) sorted by time, untimed lines kept where
// they were relative to each other at the end. Returns the new place of the line that was at `follow`.
function sortLines(lyrics: Lyrics, follow: number) {
  if (lyrics.lines.some((l) => l.time < 0)) return { lyrics, index: follow };
  const order = lyrics.lines.map((_, i) => i).sort((a, b) => lyrics.lines[a].time - lyrics.lines[b].time || a - b);
  const translation = lyrics.translation ? order.map((i) => lyrics.translation![i] ?? "") : undefined;
  return { lyrics: { ...lyrics, lines: order.map((i) => lyrics.lines[i]), ...(translation ? { translation } : {}) }, index: order.indexOf(follow) };
}

export function setLineText(lyrics: Lyrics, index: number, text: string): Lyrics {
  return { ...lyrics, lines: lyrics.lines.map((l, i) => (i === index ? { ...l, text } : l)) };
}

// Move a line's start to a moment in the song (song seconds, as heard, so with the offset already in it).
export function setLineStart(lyrics: Lyrics, index: number, songTime: number) {
  const time = Math.max(0, Math.round((songTime - lyrics.offset) * 1000) / 1000);
  return sortLines({ ...lyrics, lines: lyrics.lines.map((l, i) => (i === index ? { ...l, time } : l)) }, index);
}

// Split a line in two at a character: the second part becomes its own line starting at `songTime` (song seconds, as
// heard). Returns the lyrics and the new line's place.
export function splitLine(lyrics: Lyrics, index: number, at: number, songTime: number) {
  const line = lyrics.lines[index];
  const first = line.text.slice(0, at).trim();
  const rest = line.text.slice(at).trim();
  const lines = [...lyrics.lines];
  lines.splice(index, 1, { ...line, text: first }, { time: Math.max(0, Math.round((songTime - lyrics.offset) * 1000) / 1000), text: rest });
  const translation = lyrics.translation ? [...lyrics.translation] : undefined;
  translation?.splice(index + 1, 0, "");
  return sortLines({ ...lyrics, lines, ...(translation ? { translation } : {}) }, index + 1);
}

export function removeLine(lyrics: Lyrics, index: number): Lyrics {
  return { ...lyrics, lines: lyrics.lines.filter((_, i) => i !== index), ...(lyrics.translation ? { translation: lyrics.translation.filter((_, i) => i !== index) } : {}) };
}

// The lyrics as LRC text, with the offset worked into the times, for editing them all in a text box.
export function toLrc(lyrics: Lyrics) {
  const stamp = (t: number) => {
    const m = Math.floor(t / 60);
    const s = t - m * 60;
    return `[${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}]`;
  };
  return lyrics.lines.map((l) => (l.time >= 0 ? `${stamp(Math.max(0, l.time + lyrics.offset))} ${l.text}` : l.text)).join("\n");
}

// When each part of a line lights up, karaoke style, without word timing: the line is split into words (or single
// characters in Chinese, Japanese and Korean, where each is about a syllable) and each part gets time by how long it
// takes to sing. Returns the parts with where each starts and ends, as fractions of the line's singing time.
// How long a part takes to sing, in syllables: a character in Chinese, Japanese or Korean, or about three letters.
const weight = (p: string) => (/^\s*$/.test(p) ? 0.05 : SYLLABIC.test(p) ? 1 : Math.max(0.5, p.replace(/[^\p{L}\p{N}]/gu, "").length / 3));
const SYLLABIC = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
export function karaokeParts(text: string) {
  const parts = text.match(new RegExp(`${SYLLABIC.source}[\\s,.!?、。！？]*|[^\\s${SYLLABIC.source.slice(1, -1)}]+\\s*|\\s+`, "g")) ?? [text];
  const total = parts.reduce((sum, p) => sum + weight(p), 0) || 1;
  let at = 0;
  return parts.map((p) => {
    const from = at / total;
    at += weight(p);
    return { text: p, from, to: at / total };
  });
}

const syllablesIn = (text: string) => karaokeParts(text).reduce((sum, p) => sum + weight(p.text), 0);

// How fast a song is sung, in seconds a syllable, learned from its own lyrics: for each line, the time until the next
// line divided by its syllables. Lines followed by a pause give too long a time, so a low percentile is taken (lines
// sung back to back). Kept per lyrics object, so it's worked out again only when the lyrics change.
const DEFAULT_SYLLABLE = 0.32;
const syllableCache = new WeakMap<Lyrics, number>();
export function syllableSeconds(lyrics: Lyrics | null | undefined) {
  if (!lyrics) return DEFAULT_SYLLABLE;
  const cached = syllableCache.get(lyrics);
  if (cached !== undefined) return cached;
  const timed = timedLines(lyrics);
  const rates: number[] = [];
  timed.forEach((l, i) => {
    const next = timed[i + 1];
    const syllables = syllablesIn(l.line.text);
    // Short lines (a "yeah", an "oh") say little about the pace.
    if (!next || syllables < 3) return;
    const gap = next.songTime - l.songTime;
    if (gap > 0.3) rates.push(gap / syllables);
  });
  rates.sort((a, b) => a - b);
  const value = rates.length >= 4 ? Math.min(0.5, Math.max(0.12, rates[Math.floor(rates.length * 0.3)])) : DEFAULT_SYLLABLE;
  syllableCache.set(lyrics, value);
  return value;
}

// About how long a line takes to sing (seconds), for lighting it up: its syllables at the song's pace (see
// syllableSeconds), never longer than the time until the next line.
export function singingTime(text: string, until: number, perSyllable = DEFAULT_SYLLABLE) {
  return Math.max(0.3, Math.min(until * 0.95, Math.max(0.6, syllablesIn(text) * perSyllable)));
}

// The lyrics edited as text (see toLrc): a line with a [m:ss.xx] time gets that time, a line without one is kept
// untimed (to be tapped in). Lines keep the order they're written in.
export function parseEdited(text: string): { lines: LyricLine[]; synced: boolean } {
  const lines: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TIMESTAMP)];
    const words = raw.replace(TIMESTAMP, "").trim();
    if (!stamps.length && (!words || /^\[[a-z]+:.*\]$/i.test(words))) continue;
    if (!stamps.length) lines.push({ time: -1, text: words });
    for (const s of stamps) lines.push({ time: Math.max(0, Number(s[1]) * 60 + Number(s[2].replace(":", "."))), text: words });
  }
  const synced = lines.length > 0 && lines.every((l) => l.time >= 0);
  if (synced) lines.sort((a, b) => a.time - b.time);
  return { lines, synced };
}
