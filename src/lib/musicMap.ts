import { fadeInLevel, fadeOutLevel } from "./audio/fades";
import { normalizeGainDb } from "./audio/analysis";
import { toSongTime } from "./counts";
import { buildScript, scriptLines, type Block } from "./script";
import type { Clip, Project, Source } from "./types";
import { formatTime } from "./util";

// Reading the music and lyrics, on this computer, for free: one entry per 8-count of the cut with how loud and how busy
// it is, how it changes from the 8-count before, whether anyone is singing, and the words in it worth dancing. From
// that come a few plain ideas ("a ripple can grow with this build", "quiet with no singing: change formation") shown in
// Notes and Blocking, and a compact table the AI assistant reads (summarizeForAI).
//
// How it listens: each song is cut into 10 ms frames. Loudness is the frames' RMS (with the clip's gain and fades, so
// it's what you hear in the cut). Busyness is how many sharp attacks (drums, plucks, consonants) there are a second,
// found in the song's high end, so it doesn't just follow loudness. Brightness is how much of the sound is high
// frequencies. All three are compared within the cut: 1 is this cut's loudest / busiest 8-count, not an absolute scale.

export type MusicTag = "build" | "drop" | "peak" | "quiet" | "no-lyrics" | "steady" | "slows-down" | "speeds-up" | "song-change" | "intro" | "ending";
export type IdeaKind = "ripple" | "formation-change" | "fast-moves" | "slow-moves" | "contrast" | "levels" | "pause" | "lyric-image";
// How this 8-count compares with the one before. drop: the music suddenly arrives at full energy (a beat drop);
// falls: it suddenly gets softer; shift: a clear change that is neither.
export type MusicChange = "start" | "build" | "drop" | "falls" | "steady" | "shift";

export interface MusicIdea {
  kind: IdeaKind;
  label: string; // the chip: "ripple?", "formation change?", "lyric: water"
  why: string; // one or two plain sentences
  strength: number; // 0..1, strongest moments first
  image?: LyricImage; // for lyric-image ideas
}

export interface LyricImage {
  word: string; // as found in the lyric ("spinning", "꽃")
  image: string; // "turn", "flower", …
  idea: string; // a family of movement ideas, a pointer only (the cited moves come from the library / assistant)
}

export interface EightInfo {
  key: string; // the Block key in buildScript, to find the row in Notes
  number: number; // 8-count number through the cut, as in Notes
  start: number; // timeline seconds
  end: number;
  sourceId: string;
  songStart: number; // in the song's own seconds
  songEnd: number;
  loudnessDb: number; // RMS as heard, with the clip's gain (dBFS)
  energy: number; // 0..1 within the cut
  busy: number; // 0..1 within the cut: attacks a second
  brightness: number; // 0..1 within the cut
  onsetsPerSecond: number;
  change: MusicChange;
  lyrics: string; // the lines that start in this 8-count, " / " between them
  vocals: boolean; // someone is singing (from the lyric lines)
  lyricsKnown: boolean; // the song's lyrics are in Groovy (so no vocals means an instrumental stretch)
  images: LyricImage[];
  tags: MusicTag[];
  ideas: MusicIdea[];
}

// ---------------------------------------------------------------------------------------------------------------
// Features of a song, frame by frame.

export const FRAME_RATE = 100; // frames a second

export interface SongFeatures {
  rms: Float32Array; // loudness of each frame (amplitude)
  high: Float32Array; // loudness of the high end (the signal's first difference, a simple high-pass)
}

// Mono channels as arrays (AudioBuffer.getChannelData), so this runs anywhere, also in a test.
export function analyzeChannels(channels: Float32Array[], sampleRate: number): SongFeatures {
  const length = channels[0]?.length ?? 0;
  const frames = Math.floor((length / sampleRate) * FRAME_RATE);
  const rms = new Float32Array(frames);
  const high = new Float32Array(frames);
  const k = 1 / channels.length;
  for (let f = 0; f < frames; f++) {
    const a = Math.max(1, Math.round((f * sampleRate) / FRAME_RATE));
    const b = Math.min(length, Math.round(((f + 1) * sampleRate) / FRAME_RATE));
    let e = 0;
    let h = 0;
    let n = 0;
    for (let i = a; i < b; i += 2) {
      let x = 0;
      let p = 0;
      for (const data of channels) {
        x += data[i];
        p += data[i - 1];
      }
      x *= k;
      p *= k;
      e += x * x;
      h += (x - p) * (x - p);
      n++;
    }
    rms[f] = n ? Math.sqrt(e / n) : 0;
    high[f] = n ? Math.sqrt(h / n) : 0;
  }
  return { rms, high };
}

const featureCache = new WeakMap<object, SongFeatures>();
function featuresOf(buffer: AudioBuffer) {
  let found = featureCache.get(buffer);
  if (!found) {
    found = analyzeChannels(Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i)), buffer.sampleRate);
    featureCache.set(buffer, found);
  }
  return found;
}

export interface Measure {
  db: number; // as heard: RMS in dBFS with the clip's gain and fades (-90 for silence)
  onsets: number; // attacks a second
  bright: number; // high end / overall
}

// One stretch of a song, as heard through a clip.
export function measure(features: SongFeatures, clip: Pick<Clip, "in" | "out" | "fadeIn" | "fadeOut" | "fadeInShape" | "fadeOutShape" | "fadeInFrom" | "fadeOutTo">, songFrom: number, songTo: number, gainDb = 0): Measure {
  const { rms, high } = features;
  const a = Math.max(0, Math.floor(songFrom * FRAME_RATE));
  const b = Math.min(rms.length, Math.ceil(songTo * FRAME_RATE));
  if (b - a < 2) return { db: -90, onsets: 0, bright: 0 };
  let e = 0;
  let h = 0;
  let r = 0;
  let loudest = 0;
  for (let f = a; f < b; f++) {
    const t = f / FRAME_RATE;
    let level = 1;
    if (clip.fadeIn > 0 && t < clip.in + clip.fadeIn) level *= fadeInLevel(clip.fadeInShape, Math.max(0, (t - clip.in) / clip.fadeIn), clip.fadeInFrom ?? 0);
    if (clip.fadeOut > 0 && t > clip.out - clip.fadeOut) level *= fadeOutLevel(clip.fadeOutShape, Math.min(1, (t - (clip.out - clip.fadeOut)) / clip.fadeOut), clip.fadeOutTo ?? 0);
    const v = rms[f] * level;
    e += v * v;
    h += high[f] * high[f];
    r += rms[f] * rms[f];
    if (high[f] > loudest) loudest = high[f];
  }
  const n = b - a;
  const mean = Math.sqrt(e / n);
  // Attacks: the high end jumps by more than a third over the quietest of the last 30 ms, and is not near silence.
  // A frame-to-frame jump that size doesn't happen in a steady sound (a held pad, noise), only when something hits.
  // At least 70 ms apart, so one hit isn't counted twice.
  let onsets = 0;
  let last = -Infinity;
  const floor = loudest * 0.06;
  for (let f = Math.max(a, 3); f < b; f++) {
    const before = Math.min(high[f - 1], high[f - 2], high[f - 3]);
    if (high[f] > floor && high[f] > before * 1.35 && high[f] >= (high[f + 1] ?? 0) && f - last >= 7) {
      onsets++;
      last = f;
    }
  }
  return {
    db: mean > 1e-5 ? 20 * Math.log10(mean) + gainDb : -90,
    onsets: onsets / (n / FRAME_RATE),
    bright: r > 0 ? Math.sqrt(h / r) : 0,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// From measurements to tags and ideas.

// What tagging needs to know about one 8-count, besides the music.
export interface EightInput {
  key: string;
  number: number;
  start: number;
  end: number;
  sourceId: string;
  songStart: number;
  songEnd: number;
  measure: Measure;
  lyrics: string;
  vocals: boolean;
  lyricsKnown: boolean;
  silence?: boolean;
}

const IDEA_LABEL: Record<IdeaKind, string> = {
  ripple: "ripple?",
  "formation-change": "formation change?",
  "fast-moves": "fast",
  "slow-moves": "slower",
  contrast: "contrast",
  levels: "levels?",
  pause: "pause?",
  "lyric-image": "lyric",
};

// Below these spreads across the cut, the music is too even to call anything loud, quiet or busy (a click track).
const MIN_DB_SPREAD = 4;
const MIN_ONSET_SPREAD = 1.2; // attacks a second

export function tagEights(inputs: EightInput[]): EightInfo[] {
  const heard = inputs.filter((i) => !i.silence && i.measure.db > -80);
  const dbs = heard.map((i) => i.measure.db);
  const lo = Math.min(...dbs, 0);
  const hi = Math.max(...dbs, -90);
  const spread = heard.length ? hi - lo : 0;
  const dynamic = spread >= MIN_DB_SPREAD;
  const onsets = heard.map((i) => i.measure.onsets);
  const oLo = Math.min(...onsets, Infinity);
  const oHi = Math.max(...onsets, -Infinity);
  const busyRange = heard.length && oHi - oLo >= MIN_ONSET_SPREAD;
  const brights = heard.map((i) => i.measure.bright);
  const bLo = Math.min(...brights, Infinity);
  const bHi = Math.max(...brights, -Infinity);

  const scale = (v: number, a: number, b: number, min: number) => (b - a > 1e-9 ? Math.max(0, Math.min(1, (v - a) / Math.max(b - a, min))) : 0.5);
  // The loudest 15% of 8-counts (at least one) can be a "peak".
  // Within 1.5 dB of the loudest counts as a peak too, so a long loud chorus isn't split into peaks and non-peaks.
  const peakDb = dynamic ? Math.min([...dbs].sort((x, y) => y - x)[Math.max(0, Math.ceil(dbs.length * 0.15) - 1)], hi - 1.5) : Infinity;

  const infos: EightInfo[] = inputs.map((input) => ({
    key: input.key,
    number: input.number,
    start: input.start,
    end: input.end,
    sourceId: input.sourceId,
    songStart: input.songStart,
    songEnd: input.songEnd,
    loudnessDb: Math.round(input.measure.db * 10) / 10,
    energy: input.silence ? 0 : round2(scale(input.measure.db, lo, hi, 6)),
    busy: input.silence ? 0 : round2(busyRange ? scale(input.measure.onsets, oLo, oHi, 2) : 0.5),
    brightness: input.silence ? 0 : round2(scale(input.measure.bright, bLo, bHi, 0)),
    onsetsPerSecond: Math.round(input.measure.onsets * 10) / 10,
    change: "steady" as MusicChange,
    lyrics: input.lyrics,
    vocals: input.vocals,
    lyricsKnown: input.lyricsKnown,
    images: lyricImages(input.lyrics),
    tags: [] as MusicTag[],
    ideas: [] as MusicIdea[],
  }));

  const db = (i: number) => (inputs[i].silence ? -90 : inputs[i].measure.db);
  const on = (i: number) => inputs[i].measure.onsets;
  infos.forEach((info, i) => {
    const tags = info.tags;
    const input = inputs[i];
    if (i === 0) tags.push("intro");
    if (i === infos.length - 1 && i > 0) tags.push("ending");
    if (i > 0 && inputs[i - 1].sourceId !== input.sourceId) tags.push("song-change");
    if (input.silence || (dynamic && db(i) <= lo + spread * 0.3)) tags.push("quiet");
    if (dynamic && db(i) >= peakDb && db(i) >= hi - spread * 0.25) tags.push("peak");
    if (input.lyricsKnown && !input.vocals && !input.silence) tags.push("no-lyrics");
    if (i === 0) {
      info.change = "start";
      return;
    }
    const dStep = db(i) - db(i - 1);
    const dTwo = i > 1 ? db(i) - db(i - 2) : dStep;
    const oStep = on(i) - on(i - 1);
    const oTwo = i > 1 ? on(i) - on(i - 2) : oStep;
    const sameSong = inputs[i - 1].sourceId === input.sourceId;
    const jump = Math.max(4, spread * 0.25);
    if (dynamic && dStep >= jump && db(i) >= hi - spread * 0.35) info.change = "drop";
    else if (dynamic && dStep <= -Math.max(4, spread * 0.35)) info.change = "falls";
    // A build rises over two 8-counts, step by step; one sudden jump is a "shift" (or a drop), not a build.
    else if (sameSong && i > 1 && dStep < jump && ((dynamic && dTwo >= 2.5 && dStep > 0.3 && db(i - 1) - db(i - 2) > -0.3) || (busyRange && oTwo >= 1.5 && oStep > 0.2 && dStep > -1))) info.change = "build";
    else if (Math.abs(dStep) < 1.5 && (!busyRange || Math.abs(oStep) < 0.8)) info.change = "steady";
    else info.change = "shift";
    if (info.change === "build" || info.change === "drop") tags.push(info.change);
    if (info.change === "steady") tags.push("steady");
    if (sameSong && (info.change === "falls" || (busyRange && oStep <= -Math.max(1.5, (oHi - oLo) * 0.3)))) tags.push("slows-down");
    if (sameSong && busyRange && oStep >= Math.max(1.5, (oHi - oLo) * 0.3)) tags.push("speeds-up");
  });
  pickIdeas(infos);
  return infos;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

interface Candidate {
  at: number; // index into infos
  idea: MusicIdea;
}

// A few ideas across the piece, strongest moments first: at most one from the music and one from the lyrics on an
// 8-count, the same kind of idea never on two 8-counts in a row, and about one idea from the music every four 8-counts.
function pickIdeas(infos: EightInfo[]) {
  const music: Candidate[] = [];
  const add = (at: number, kind: IdeaKind, strength: number, why: string) => music.push({ at, idea: { kind, label: IDEA_LABEL[kind], why, strength } });
  const has = (i: number, tag: MusicTag) => infos[i]?.tags.includes(tag) ?? false;

  infos.forEach((info, i) => {
    // A build: on its second rising 8-count (so the ripple has the whole rise), or the first if it's one 8-count long.
    if (has(i, "build") && !has(i + 1, "build")) {
      const long = has(i - 1, "build");
      add(long ? i - 1 : i, "ripple", 0.85, long ? "The music builds over these two 8-counts: a ripple can grow with it, a few dancers at a time joining in." : "The music builds here: a ripple can grow with it, a few dancers at a time joining in.");
    }
    if (has(i, "drop")) {
      add(i, "contrast", 0.95, "The music suddenly arrives at full energy here: hit it big and all together, right on the 1.");
      if (i > 0 && !has(i - 1, "drop")) add(i - 1, "pause", 0.7, "Right before the music hits: a freeze, a pause or a low crouch makes the next 8-count land harder.");
    } else if (has(i, "peak") && !has(i - 1, "peak")) add(i, "fast-moves", 0.6 + 0.2 * info.energy, "One of the most energetic 8-counts of the piece: quick, sharp moves, big and full out.");
    const opens = !(has(i - 1, "quiet") && has(i - 1, "no-lyrics"));
    if (has(i, "intro")) {
      // The opening formation is set anyway; no idea here.
    } else if (has(i, "quiet") && has(i, "no-lyrics")) {
      if (opens) add(i, "formation-change", 0.8, "Quiet, with no singing: a good moment to change formation without anyone missing a word.");
    } else if (has(i, "no-lyrics") && !has(i - 1, "no-lyrics")) add(i, "formation-change", 0.55, "The singing stops here: an instrumental stretch is a natural time to travel into a new formation.");
    else if (has(i, "quiet") && !has(i, "intro")) add(i, "levels", 0.5, "Softer here: try a change of level (kneeling, floorwork) or a slower, smaller texture.");
    if (has(i, "song-change")) add(i, "formation-change", 0.75, "A new song starts: a new formation (or new dancers coming on) marks the change for the audience.");
    if (has(i, "slows-down") && !has(i, "drop")) add(i, "slow-moves", 0.55, "The music eases off here: slower, bigger moves, or a held shape, after the busier part.");
    if (has(i, "speeds-up") && !has(i, "drop") && !has(i, "build")) add(i, "fast-moves", 0.5, "The rhythm gets busier here: smaller, quicker moves (footwork, hands, hits on the 'and').");
    if (has(i, "ending") && infos.length > 4) add(i, "pause", 0.45, "The last 8-count: plan an ending pose that lands on the final sound.");
  });
  // A long steady stretch with nothing else going on: four or more 8-counts that sound alike.
  for (let i = 0; i < infos.length; ) {
    let j = i;
    while (j + 1 < infos.length && has(j + 1, "steady") && infos[j + 1].sourceId === infos[i].sourceId) j++;
    if (j - i + 1 >= 4) add(i + 2, "ripple", 0.4, `The music stays about the same for ${j - i + 1} 8-counts: a ripple, a canon or a change of level keeps it from looking flat.`);
    i = j + 1;
  }

  const budget = Math.max(2, Math.min(12, Math.round(infos.length / 3)));
  let used = 0;
  for (const c of music.sort((a, b) => b.idea.strength - a.idea.strength || a.at - b.at)) {
    if (used >= budget) break;
    const info = infos[c.at];
    if (!info || info.ideas.length) continue;
    if (infos[c.at - 1]?.ideas.some((x) => x.kind === c.idea.kind) || infos[c.at + 1]?.ideas.some((x) => x.kind === c.idea.kind)) continue;
    info.ideas.push(c.idea);
    used++;
  }

  // Lyric images: the first time each image is sung, four at most, a quieter suggestion than the music's.
  const seen = new Set<string>();
  for (const info of infos) {
    if (seen.size >= 4) break;
    const image = info.images.find((img) => !seen.has(img.image));
    if (!image) continue;
    seen.add(image.image);
    info.ideas.push({ kind: "lyric-image", label: `lyric: ${image.image}`, why: `“${image.word}” is sung here. Movement that shows it: ${image.idea}. Use it as an accent, not the whole phrase.`, strength: 0.4, image });
  }
}

// Where a formation change fits, for the formation bar in Blocking: quiet with no singing, an instrumental stretch
// starting, a new song, or the music arriving at full energy. Never on two 8-counts in a row.
export function formationSpots(infos: EightInfo[]) {
  const spots: { time: number; number: number; why: string; strength: number }[] = [];
  infos.forEach((info, i) => {
    const t = new Set(info.tags);
    const prev = new Set(infos[i - 1]?.tags ?? []);
    if (t.has("intro")) return;
    let why = "";
    let strength = 0;
    if (t.has("song-change")) [why, strength] = ["A new song starts here: a new formation marks the change.", 0.8];
    else if (t.has("drop")) [why, strength] = ["The music arrives at full energy: hitting a new formation right here makes it bigger.", 0.75];
    else if (t.has("quiet") && t.has("no-lyrics") && !(prev.has("quiet") && prev.has("no-lyrics"))) [why, strength] = ["Quiet, with no singing: dancers can travel without anyone missing a word.", 0.7];
    else if (t.has("no-lyrics") && !prev.has("no-lyrics")) [why, strength] = ["The singing stops here: an instrumental stretch is a natural time to move into a new formation.", 0.55];
    else if (t.has("slows-down")) [why, strength] = ["The music eases off: a calmer moment to walk into a new formation.", 0.4];
    if (why) spots.push({ time: info.start, number: info.number, why, strength });
  });
  const kept: typeof spots = [];
  for (const s of [...spots].sort((a, b) => b.strength - a.strength)) if (!kept.some((k) => Math.abs(k.number - s.number) < 2)) kept.push(s);
  return kept.sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------------------------------------------------------
// Lyric imagery: words worth dancing.

const IMAGES: Record<string, string> = {
  turn: "spins and turns, circling paths, a ripple of turns through the group",
  fly: "arms as wings, light jumps and lifts, reaching up and out",
  water: "smooth, flowing arms; waves through the body; a group swaying like a tide",
  rain: "fingers falling from high to low, soft and light",
  flower: "hands blooming open from the center (lotus hands), unfolding from small to big",
  heart: "hands to the chest, a heart shaped with the hands or arms, moves led from the chest",
  fire: "sharp, flickering hands; quick bursts and pops",
  rise: "rising from low to high, reaching up, a group standing up in a ripple",
  fall: "melting or dropping to the floor, floorwork, a ripple falling through the group",
  wind: "swaying, sweeping arms, the group leaning one way like grass in the wind",
  light: "opening hands, sparkling fingers, reaching up and out toward the light",
  sky: "looking and reaching up, tall shapes, wide open arms",
  hands: "hand choreography: close-up gestures, waves, tutting",
  run: "traveling steps, running across the stage, a fast pass between lines",
  dance: "a moment of freestyle or a nod to a social dance",
  moon: "slow, round shapes, arms framing a circle",
};

// English: whole words (with their -s/-ing/-ed forms).
const EN: [RegExp, string][] = [
  [/\b(spin(s|ning)?|spun|turn(s|ing|ed)?|twirl(s|ing|ed)?|around|round and round|circl(e|es|ing))\b/i, "turn"],
  [/\b(fly(ing)?|flies|flew|wings?|birds?|soar(s|ing)?|butterfl(y|ies)|float(s|ing)?)\b/i, "fly"],
  [/\b(water|ocean|sea|waves?|river|flow(s|ing)?|tides?|swim(ming)?)\b/i, "water"],
  [/\b(rain(s|ing|drops?)?|tears?)\b/i, "rain"],
  [/\b(flowers?|bloom(s|ing)?|blossom(s|ing)?|lotus|petals?|roses?)\b/i, "flower"],
  [/\b(heart(s|beat)?|love)\b/i, "heart"],
  [/\b(fire|burn(s|ing)?|flames?|blaze|spark(s)?)\b/i, "fire"],
  [/\b(rise|rising|rose up|up high|higher)\b/i, "rise"],
  [/\b(fall(s|ing)?|fell|down low|sink(s|ing)?)\b/i, "fall"],
  [/\b(wind|breeze|blow(s|ing)?)\b/i, "wind"],
  [/\b(light(s)?|stars?|shine|shining|glow(s|ing)?|sun(shine)?)\b/i, "light"],
  [/\b(sky|skies|heaven)\b/i, "sky"],
  [/\b(hands?|fingers?)\b/i, "hands"],
  [/\b(run(s|ning)?|ran|chase|chasing)\b/i, "run"],
  [/\b(danc(e|es|ing))\b/i, "dance"],
  [/\b(moon(light)?)\b/i, "moon"],
];

// Korean, Japanese and Chinese: a modest list of common words. Some single characters show up inside other words, so
// a few known look-alikes are skipped (이별 "farewell" is not 별 "star"; 小心 "careful" is not a heart).
const CJK: [string, string, string[]?][] = [
  ["꽃", "flower"], ["花", "flower"], ["蓮", "flower"], ["莲", "flower"],
  ["마음", "heart"], ["심장", "heart"], ["사랑", "heart"], ["心", "heart", ["小心", "心配"]], ["愛", "heart"], ["爱", "heart"],
  ["바람", "wind"], ["風", "wind"], ["风", "wind"],
  ["바다", "water"], ["물결", "water"], ["파도", "water"], ["水", "water"], ["海", "water"], ["波", "water"],
  ["비가", "rain"], ["빗", "rain"], ["눈물", "rain"], ["雨", "rain"], ["涙", "rain"], ["泪", "rain"],
  ["날개", "fly"], ["날아", "fly"], ["翼", "fly"], ["飛", "fly"], ["飞", "fly"], ["鳥", "fly"], ["鸟", "fly"],
  ["별", "light", ["이별"]], ["빛", "light"], ["星", "light"], ["光", "light"],
  ["불꽃", "fire"], ["불", "fire", ["불러", "부르", "불안", "불가"]], ["火", "fire"], ["炎", "fire"],
  ["돌아", "turn"], ["回", "turn"], ["廻", "turn"], ["转", "turn"], ["転", "turn"],
  ["하늘", "sky"], ["空", "sky"], ["天", "sky"],
  ["달빛", "moon"], ["月", "moon"],
  ["손", "hands", ["손님"]], ["手", "hands"],
  ["춤", "dance"], ["舞", "dance"], ["踊", "dance"],
  ["달려", "run"], ["走", "run"],
  ["落", "fall"], ["떨어", "fall"],
];

const CJK_TEST = /[\u1100-\u11ff\u3040-\u30ff\u3130-\u318f\u3400-\u9fff\uac00-\ud7af]/;

export function lyricImages(text: string, lang?: "en" | "ko" | "ja" | "zh"): LyricImage[] {
  if (!text.trim()) return [];
  const found: LyricImage[] = [];
  const add = (word: string, image: string) => !found.some((f) => f.image === image) && found.push({ word, image, idea: IMAGES[image] });
  if (lang !== "ko" && lang !== "ja" && lang !== "zh") {
    for (const [re, image] of EN) {
      const m = text.match(re);
      if (m) add(m[0], image);
    }
  }
  if (lang !== "en" && CJK_TEST.test(text)) {
    for (const [word, image, skip] of CJK) {
      let at = text.indexOf(word);
      while (at >= 0 && skip?.some((s) => text.slice(Math.max(0, at - s.length + 1), at + s.length).includes(s))) at = text.indexOf(word, at + 1);
      if (at >= 0) add(word, image);
    }
  }
  return found;
}

// ---------------------------------------------------------------------------------------------------------------
// The whole cut.

// A line is counted as sung from its start for up to 8 s (a line's "end" is when the next one starts, which can be
// far off after the last line before a long instrumental).
const SUNG_FOR = 8;

export function eightInputs(project: Project, featuresFor: (source: Source) => SongFeatures | null, blocks: Block[] = buildScript(project)): EightInput[] {
  const lines = scriptLines(project).filter((l) => l.text.trim());
  const inputs: EightInput[] = [];
  for (const block of blocks) {
    if (block.number === null) continue;
    const clip = block.clip;
    const source = project.sources.find((s) => s.id === clip.sourceId);
    const songStart = toSongTime(clip, block.start);
    const songEnd = toSongTime(clip, block.end);
    const features = source && !clip.silence ? featuresFor(source) : null;
    const gain = clip.gainDb + (clip.normalize && source ? normalizeGainDb(source.rmsDb, source.peakDb) : 0);
    const m = features ? measure(features, clip, songStart, songEnd, gain) : { db: -90, onsets: 0, bright: 0 };
    const lyricsKnown = Boolean(source?.lyrics && (source.lyrics.instrumental || source.lyrics.lines.some((l) => l.text.trim() && l.time >= 0)));
    const vocals = !source?.lyrics?.instrumental && lines.some((l) => l.sourceId === clip.sourceId && Math.min(l.end, l.time + SUNG_FOR, block.end) - Math.max(l.time, block.start) >= 0.5);
    inputs.push({
      key: block.key,
      number: block.number,
      start: block.start,
      end: block.end,
      sourceId: clip.sourceId,
      songStart,
      songEnd,
      measure: m,
      lyrics: block.lines.map((l) => l.text.trim()).filter(Boolean).join(" / "),
      vocals,
      lyricsKnown,
      silence: !features,
    });
  }
  return inputs;
}

// Cached on the cut (clips, songs and counts): the same cut gives back the same answer without listening again.
let last: { clips: unknown; sources: unknown; n: unknown; result: Promise<EightInfo[]> } | null = null;

export function mapMusic(project: Project): Promise<EightInfo[]> {
  if (last && last.clips === project.clips && last.sources === project.sources && last.n === project.countsPerPhrase) return last.result;
  const result = (async () => {
    const { engine } = await import("./audio/engine");
    const used = project.sources.filter((s) => project.clips.some((c) => c.sourceId === s.id && !c.silence));
    const buffers = new Map<string, AudioBuffer | null>();
    await Promise.all(used.map(async (s) => buffers.set(s.id, await engine.load(s))));
    // Give the page a moment to draw before the listening (tens of milliseconds a song, once).
    await new Promise((r) => setTimeout(r, 0));
    return tagEights(eightInputs(project, (s) => {
      const buffer = buffers.get(s.id);
      return buffer ? featuresOf(buffer) : null;
    }));
  })();
  last = { clips: project.clips, sources: project.sources, n: project.countsPerPhrase, result };
  result.catch(() => { if (last?.result === result) last = null; });
  return result;
}

// A compact table for a language model: one row per 8-count (or those in range, by 8-count number).
export function summarizeForAI(infos: EightInfo[], range?: { from: number; to: number }, project?: Project) {
  const rows = infos.filter((i) => !range || (i.number >= range.from && i.number <= range.to));
  const name = (id: string) => project?.sources.find((s) => s.id === id)?.name ?? id;
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const out = [
    "Music map of the cut, one row per 8-count. energy, busy (attacks a second) and bright are 0-1 within this cut (1 = this cut's most). change compares with the 8-count before (drop = suddenly full energy, falls = suddenly softer). sung: y = singing, n = no singing in a song with known lyrics, ? = lyrics unknown.",
    "8ct | time | song | energy | busy | bright | change | sung | tags | lyrics | ideas",
  ];
  let song = "";
  for (const i of rows) {
    const songName = name(i.sourceId);
    out.push([
      i.number,
      `${formatTime(i.start)}-${formatTime(i.end)}`,
      songName === song ? '"' : cut(songName, 24),
      i.energy.toFixed(2),
      i.busy.toFixed(2),
      i.brightness.toFixed(2),
      i.change,
      i.vocals ? "y" : i.lyricsKnown ? "n" : "?",
      i.tags.join(",") || "-",
      i.lyrics ? cut(i.lyrics, 70) : "-",
      i.ideas.map((x) => x.label).join(", ") || "-",
    ].join(" | "));
    song = songName;
  }
  return out.join("\n");
}
