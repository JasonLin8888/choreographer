import { engine } from "./audio/engine";
import { karaokeParts, timedLines } from "./lyrics";
import { songScript } from "./romanize";
import { scriptLines } from "./script";
import { timeLines, type Heard, type LineToTime } from "./wordTiming";
import type { LyricLine, Project, WordTimes } from "./types";

// Word timing by listening: the parts of a song that are in the cut and have lyrics are run (offline, faster than
// real time) through a filter that keeps the voice's range, turned into 16 kHz mono, and handed to Whisper in a
// worker, a stretch of up to ~28 seconds at a time. The words it hears give the times; the known lyrics give the words (wordTiming.ts).

export const MODEL_SIZE = "about 250 MB";

// The words of a line that are timed, if its timing still fits its text (an edited line drops back to the estimate).
export function lineWords(line: LyricLine): [number, number][] | null {
  const w = line.words;
  if (!w || w.text !== line.text) return null;
  return w.times.length === karaokeParts(line.text).length ? w.times : null;
}

export const partTexts = (text: string) => karaokeParts(text).map((p) => p.text);

// ---------- the worker ----------
type FromWorker =
  | { type: "progress"; loaded: number; total: number }
  | { type: "ready"; device: string }
  | { type: "heard"; id: number; words: Heard[]; text: string }
  | { type: "error"; id?: number; message: string };

let worker: Worker | null = null;
let ready: Promise<string> | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (w: Heard[]) => void; reject: (e: Error) => void }>();
let onDownload: ((loaded: number, total: number) => void) | null = null;

function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<FromWorker>) => {
    const m = e.data;
    if (m.type === "progress") onDownload?.(m.loaded, m.total);
    else if (m.type === "heard") {
      waiting.get(m.id)?.resolve(m.words);
      waiting.delete(m.id);
    } else if (m.type === "error" && m.id !== undefined) {
      waiting.get(m.id)?.reject(new Error(m.message));
      waiting.delete(m.id);
    }
  };
  return worker;
}

function loadRecognizer(progress: (loaded: number, total: number) => void) {
  onDownload = progress;
  if (ready) return ready;
  const w = getWorker();
  ready = new Promise<string>((resolve, reject) => {
    const listen = (e: MessageEvent<FromWorker>) => {
      if (e.data.type === "ready") resolve(e.data.device);
      else if (e.data.type === "error" && e.data.id === undefined) reject(new Error(e.data.message));
      else return;
      w.removeEventListener("message", listen);
    };
    w.addEventListener("message", listen);
    w.postMessage({ type: "load" });
  });
  ready.catch(() => { ready = null; });
  return ready;
}

function hear(audio: Float32Array, language: string | null) {
  const id = nextId++;
  return new Promise<Heard[]>((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    getWorker().postMessage({ type: "hear", id, audio, language }, [audio.buffer]);
  });
}

// ---------- the audio ----------
const RATE = 16000;

// A stretch of a song, filtered to the voice's range (about 150 Hz to 5 kHz: below is bass and kick drum, above is
// cymbals), as 16 kHz mono.
async function voiceAt(buffer: AudioBuffer, from: number, to: number) {
  const start = Math.max(0, from);
  const length = Math.max(1, Math.ceil((Math.min(buffer.duration, to) - start) * RATE));
  const ctx = new OfflineAudioContext(1, length, RATE);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const high = ctx.createBiquadFilter();
  high.type = "highpass";
  high.frequency.value = 150;
  const low = ctx.createBiquadFilter();
  low.type = "lowpass";
  low.frequency.value = 5000;
  src.connect(high).connect(low).connect(ctx.destination);
  src.start(0, start, length / RATE);
  const out = (await ctx.startRendering()).getChannelData(0);
  // Even the level out a little: Whisper hears quiet singing better at a normal speaking level.
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.001 && peak < 0.7) for (let i = 0; i < out.length; i++) out[i] *= 0.7 / peak;
  return { audio: new Float32Array(out), start };
}

// ---------- the job ----------
export interface HearProgress {
  phase: "download" | "listen";
  loaded?: number; // bytes, while downloading
  total?: number;
  done?: number; // stretches heard
  of?: number;
  secondsLeft?: number | null; // a guess, once there is something to go on
}

export interface HearResult {
  words: Map<number, WordTimes>; // by line (its place in lyrics.lines)
  tried: number[]; // lines listened for
  matched: number[]; // lines that got their words timed
  device: string;
}

const MAX_STRETCH = 28;

// The language to listen for, from the lyrics' writing (null: let Whisper tell).
function languageOf(texts: string[]) {
  const script = songScript(texts);
  if (script) return script;
  return texts.every((t) => /^[\x20-\x7e\u2018\u2019\u201c\u201d]*$/.test(t)) ? "en" : null;
}

export async function hearWords(project: Project, sourceId: string, onProgress: (p: HearProgress) => void, cancelled: () => boolean): Promise<HearResult | null> {
  const source = project.sources.find((s) => s.id === sourceId);
  const lyrics = source?.lyrics;
  if (!source || !lyrics?.lines.length) return null;
  const inCut = new Set(scriptLines(project).filter((l) => l.sourceId === sourceId && l.text.trim()).map((l) => l.index));
  const timed = timedLines(lyrics);
  // Each line from when it starts to when the next starts (at most 12 s: a long gap after a line is music).
  const lines = timed
    .map((t, k) => ({ index: t.index, text: t.line.text, start: t.songTime, end: Math.min(timed[k + 1]?.songTime ?? source.duration, t.songTime + 12, source.duration) }))
    .filter((l) => inCut.has(l.index) && l.text.trim() && l.end > l.start);
  if (!lines.length) return { words: new Map(), tried: [], matched: [], device: "" };

  // Stretches of lines heard together, each up to MAX_STRETCH seconds, with a little room on both sides.
  const stretches: (typeof lines)[] = [];
  for (const line of lines) {
    const last = stretches.at(-1);
    if (last && Math.abs(last.at(-1)!.end - line.start) < 0.05 && line.end + 0.3 - (last[0].start - 0.6) <= MAX_STRETCH) last.push(line);
    else stretches.push([line]);
  }

  onProgress({ phase: "download", loaded: 0, total: 0 });
  const [device, buffer] = await Promise.all([loadRecognizer((loaded, total) => onProgress({ phase: "download", loaded, total })), engine.load(source)]);
  if (!buffer) throw new Error("The song's file couldn't be opened.");
  const language = languageOf(lines.map((l) => l.text));

  const result: HearResult = { words: new Map(), tried: lines.map((l) => l.index), matched: [], device };
  const began = performance.now();
  let heardSeconds = 0;
  const totalSeconds = stretches.reduce((s, st) => s + Math.min(MAX_STRETCH, st.at(-1)!.end - st[0].start + 0.9), 0);
  for (let i = 0; i < stretches.length; i++) {
    if (cancelled()) return null;
    // Measured as it goes; before the first stretch, about 1.2 s a second of audio (Whisper small on a laptop).
    const perSecond = heardSeconds ? (performance.now() - began) / 1000 / heardSeconds : 1.2;
    const secondsLeft = perSecond * (totalSeconds - heardSeconds);
    onProgress({ phase: "listen", done: i, of: stretches.length, secondsLeft });
    const stretch = stretches[i];
    const from = stretch[0].start - 0.6;
    const to = Math.min(stretch.at(-1)!.end + 0.3, from + MAX_STRETCH + 1.5);
    const { audio, start } = await voiceAt(buffer, from, to);
    const length = audio.length / RATE;
    const heard = (await hear(audio, language)).map((w) => ({ text: w.text, start: w.start + start, end: w.end + start }));
    heardSeconds += length;
    const toTime: LineToTime[] = stretch.map((l) => ({ parts: partTexts(l.text), start: l.start, end: l.end }));
    timeLines(toTime, heard).forEach((t, k) => {
      const line = stretch[k];
      if (!t.wordy || t.matched < t.wordy / 2) return;
      result.matched.push(line.index);
      // Stored in the lyrics' own time, like LyricLine.time, so moving all the lyrics moves the words too.
      result.words.set(line.index, { text: line.text, times: t.times.map(([a, b]) => [round(a - lyrics.offset), round(b - lyrics.offset)]), by: "heard" });
    });
  }
  onProgress({ phase: "listen", done: stretches.length, of: stretches.length, secondsLeft: 0 });
  return result;
}

const round = (t: number) => Math.round(t * 1000) / 1000;

// A line's word times as heard (the offset worked in), for the karaoke.
export function heardWordTimes(lyrics: { offset: number }, line: LyricLine): [number, number][] | null {
  const times = lineWords(line);
  return times ? times.map(([a, b]) => [a + lyrics.offset, b + lyrics.offset]) : null;
}
