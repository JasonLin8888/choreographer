// Word timing for karaoke: when each part of a lyric line (a word, or a single character in Chinese, Japanese or
// Korean: the parts `karaokeParts` lights up) is sung. The lyrics are trusted; speech recognition (Whisper, run in the
// browser) only says when things were sung. Its words are lined up with the known words character by character
// (an edit-distance alignment, the way forced-alignment tools match a transcript to a script), so a misheard word or an
// extra "oh" doesn't throw the rest off. Parts the recognizer missed get times in between their matched neighbours.
// Pure functions, no browser APIs, so they can be tested with node.

// A word (or piece) the recognizer heard, in song seconds as heard.
export interface Heard {
  text: string;
  start: number;
  end: number;
}

// A lyric line to time: its parts in karaokeParts order, and when it starts and when the next line starts (song
// seconds as heard).
export interface LineToTime {
  parts: string[];
  start: number;
  end: number;
}

export interface TimedLine {
  times: [number, number][]; // per part: when it starts and stops being sung
  matched: number; // parts placed by recognition
  wordy: number; // parts with letters in them (the others are spaces or punctuation)
}

// Seconds a syllable takes when nothing better is known (the same guess the karaoke uses without word timing).
const SYLLABLE = 0.32;
const SYLLABIC = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff]/;
const weight = (p: string) => (/^\s*$/.test(p) ? 0.05 : SYLLABIC.test(p) ? Math.max(1, [...p].filter((c) => SYLLABIC.test(c)).length) : Math.max(0.5, p.replace(/[^\p{L}\p{N}]/gu, "").length / 3));

// The characters compared: letters and digits only, lower case, full-width forms folded, katakana as hiragana (a
// recognizer may write a sung word in either).
export function normChars(text: string): string[] {
  return [...text.normalize("NFKC").toLowerCase()]
    .map((c) => (c >= "\u30a1" && c <= "\u30f6" ? String.fromCharCode(c.charCodeAt(0) - 0x60) : c))
    .filter((c) => /[\p{L}\p{N}]/u.test(c));
}

interface Char {
  c: string;
  part: number; // known side: which part (across all lines) it belongs to
  start: number; // heard side: when it was sung
  end: number;
}

// Skipping a heard character (an ad-lib, a misheard extra syllable) costs less than missing a known one, so a short
// known word on one side of an "oh" still finds its match.
const SKIP_HEARD = 0.4;

// Line up two character sequences with the fewest edits. Gaps at either end of the heard side are free (it can hold
// words from the lines before and after). Returns, for each known character, the heard character it matched exactly
// (or -1).
function align(known: string[], heard: string[]): number[] {
  const n = known.length;
  const m = heard.length;
  const W = m + 1;
  const cost = new Float64Array((n + 1) * W);
  const move = new Uint8Array((n + 1) * W); // 0 diagonal, 1 skip a known char, 2 skip a heard char
  for (let i = 1; i <= n; i++) {
    cost[i * W] = i;
    move[i * W] = 1;
  }
  for (let j = 1; j <= m; j++) {
    cost[j] = 0; // free leading heard characters
    move[j] = 2;
  }
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const diag = cost[(i - 1) * W + j - 1] + (known[i - 1] === heard[j - 1] ? 0 : 1);
      const up = cost[(i - 1) * W + j] + 1;
      const left = cost[i * W + j - 1] + (i === n ? 0 : SKIP_HEARD); // free trailing heard characters
      let best = diag;
      let how = 0;
      if (up < best) { best = up; how = 1; }
      if (left < best) { best = left; how = 2; }
      cost[i * W + j] = best;
      move[i * W + j] = how;
    }
  }
  const match = new Array<number>(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 && j >= 0) {
    const how = j === 0 ? 1 : move[i * W + j];
    if (how === 0) {
      if (known[i - 1] === heard[j - 1]) match[i - 1] = j - 1;
      i--;
      j--;
    } else if (how === 1) i--;
    else j--;
  }
  return match;
}

// Time a run of lines (heard together in one stretch of audio) from the words recognized in it.
export function timeLines(lines: LineToTime[], heard: Heard[]): TimedLine[] {
  // Known characters, each tagged with its part; parts numbered across all the lines.
  const known: Char[] = [];
  const partLine: number[] = [];
  const partText: string[] = [];
  lines.forEach((line, li) => {
    for (const text of line.parts) {
      const part = partText.length;
      partText.push(text);
      partLine.push(li);
      for (const c of normChars(text)) known.push({ c, part, start: 0, end: 0 });
    }
  });
  // Heard characters, each word's time shared out among its characters.
  const said: Char[] = [];
  for (const w of [...heard].sort((a, b) => a.start - b.start)) {
    const chars = normChars(w.text);
    const span = Math.max(0, w.end - w.start);
    chars.forEach((c, k) => said.push({ c, part: -1, start: w.start + (span * k) / chars.length, end: w.start + (span * (k + 1)) / chars.length }));
  }
  const match = known.length && said.length ? align(known.map((k) => k.c), said.map((s) => s.c)) : [];

  // A part counts as heard when at least half its characters matched; it starts when its first matched one does.
  const found: ([number, number] | null)[] = partText.map(() => null);
  const charsOf = partText.map((t) => normChars(t).length);
  const hits = partText.map(() => [] as Char[]);
  match.forEach((j, i) => j >= 0 && hits[known[i].part].push(said[j]));
  hits.forEach((h, p) => {
    if (!h.length || h.length < charsOf[p] / 2) return;
    found[p] = [h[0].start, h[h.length - 1].end];
  });

  return lines.map((line, li) => {
    const parts = partText.map((_, p) => p).filter((p) => partLine[p] === li);
    const anchors = parts.map((p) => found[p]);
    // Keep only anchors inside the line, in order (a mismatch can pull a part far away).
    let last = line.start - 0.75;
    for (let k = 0; k < anchors.length; k++) {
      const a = anchors[k];
      if (!a) continue;
      if (a[0] < last || a[0] < line.start - 0.75 || a[0] >= line.end) anchors[k] = null;
      else last = a[0];
    }
    const times = fillGaps(line, parts.map((p) => partText[p]), anchors);
    const wordy = parts.filter((p) => charsOf[p] > 0).length;
    const matched = parts.filter((p, k) => charsOf[p] > 0 && anchors[k]).length;
    return { times, matched, wordy };
  });
}

// Times for every part: heard parts keep theirs; the parts between two heard ones share the time between them by how
// long each takes to sing; parts before the first heard one or after the last get about a syllable's time each. All
// inside the line, in order, without overlaps.
function fillGaps(line: LineToTime, texts: string[], anchors: ([number, number] | null)[]): [number, number][] {
  const n = texts.length;
  const out: [number, number][] = anchors.map((a) => (a ? [Math.max(line.start, a[0]), Math.min(line.end, a[1])] : [NaN, NaN]));
  const w = texts.map(weight);
  let k = 0;
  while (k < n) {
    if (anchors[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e < n && !anchors[e]) e++;
    const runWeight = w.slice(k, e).reduce((s, x) => s + x, 0);
    const guess = runWeight * SYLLABLE;
    const before = k > 0 ? out[k - 1] : null;
    const after = e < n ? out[e] : null;
    let from: number;
    let to: number;
    if (before && after) {
      from = before[1];
      to = after[0];
      // No room left between them (the recognizer ran the words together): share the earlier part's time.
      if (to - from < guess * 0.4) {
        const total = w[k - 1] + runWeight;
        from = before[0] + ((to - before[0]) * w[k - 1]) / total;
        before[1] = from;
      }
    } else if (after) {
      to = after[0];
      from = Math.max(line.start, Math.min(to - guess, line.start + Math.max(0, to - line.start - guess * 1.5)));
    } else {
      from = before ? before[1] : line.start;
      to = Math.min(line.end, from + guess);
      if (before && to - from < guess * 0.4) {
        const total = w[k - 1] + runWeight;
        from = before[0] + ((Math.min(line.end, before[0] + guess + (before[1] - before[0])) - before[0]) * w[k - 1]) / total;
        to = Math.min(line.end, from + guess);
        before[1] = from;
      }
    }
    to = Math.max(from, to);
    let at = from;
    for (let x = k; x < e; x++) {
      const len = runWeight ? ((to - from) * w[x]) / runWeight : 0;
      out[x] = [at, at + len];
      at += len;
    }
    k = e;
  }
  // In order, no overlaps, inside the line.
  for (let x = 0; x < n; x++) {
    const prev = x > 0 ? out[x - 1][0] : line.start;
    out[x][0] = Math.min(line.end, Math.max(prev, out[x][0]));
    if (x > 0) out[x - 1][1] = Math.min(out[x - 1][1], out[x][0]);
  }
  for (let x = 0; x < n; x++) {
    out[x][1] = Math.min(line.end, Math.max(out[x][0], out[x][1]));
    out[x] = [round(out[x][0]), round(out[x][1])];
  }
  return out;
}

const round = (t: number) => Math.round(t * 1000) / 1000;

// Times from taps: `starts` has a start for every part (parts that weren't tapped themselves, like a lone space or
// comma, share the start of a tapped one). A part lasts until a later part starts; the last until `end`.
export function timesFromTaps(starts: number[], end: number): [number, number][] {
  return starts.map((start, i) => {
    const next = starts.slice(i + 1).find((s) => s > start) ?? Math.max(start, end);
    return [round(start), round(next)];
  });
}

// How far each part is filled (0 to 1) at a moment, from its times.
export function partFill(times: [number, number][], at: number): number[] {
  return times.map(([s, e]) => (at <= s ? 0 : at >= e ? 1 : (at - s) / Math.max(0.001, e - s)));
}
