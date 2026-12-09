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
