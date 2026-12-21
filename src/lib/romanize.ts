import type { Tokenizer } from "kuromoji/build/kuromoji.js";

// Romanized lyrics, for songs in Korean, Japanese and Chinese, so dancers who don't read the script can still sing
// along. Korean uses the Revised Romanization (worked out here, with the common sound changes between syllables),
// Chinese uses pinyin with tone marks (pinyin-pro), and Japanese uses Hepburn romaji (wanakana). Kanji need a
// dictionary to be read (kuromoji's, about 12 MB), so it's only fetched when a Japanese song with kanji is shown;
// until then, or if it can't be fetched, kanji are left as they are and only the kana are romanized.

export type Script = "ko" | "ja" | "zh" | null;

const HANGUL = /[\uac00-\ud7a3\u3131-\u318e]/;
const KANA = /[\u3040-\u30ff]/;
const HAN = /[\u3400-\u9fff\uf900-\ufaff]/;

// What a song is sung in, from all its lines: kana anywhere means Japanese (Japanese lines can be all kanji).
export function songScript(lines: string[]): Script {
  const all = lines.join("\n");
  if (KANA.test(all)) return "ja";
  if (HANGUL.test(all)) return "ko";
  if (HAN.test(all)) return "zh";
  return null;
}

// What one line needs: a Korean line in a Japanese song is still Korean.
export function lineScript(text: string, song: Script): Script {
  if (HANGUL.test(text)) return "ko";
  if (KANA.test(text)) return "ja";
  if (HAN.test(text)) return song === "ja" ? "ja" : "zh";
  return null;
}

// ---------- Korean: Revised Romanization ----------
const INITIAL = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"];
const VOWEL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"];
// A final consonant at the end of a syllable (before another consonant or a pause).
const FINAL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"];
// Before a syllable starting with ㅇ (silent), the final carries over: [what stays, what carries].
const LINK: Record<number, [string, string]> = {
  1: ["", "g"], 2: ["", "kk"], 3: ["k", "s"], 4: ["", "n"], 5: ["n", "j"], 6: ["", "n"], 7: ["", "d"], 8: ["", "r"], 9: ["l", "g"],
  10: ["l", "m"], 11: ["l", "b"], 12: ["l", "s"], 13: ["l", "t"], 14: ["l", "p"], 15: ["", "r"], 16: ["", "m"], 17: ["", "b"],
  18: ["p", "s"], 19: ["", "s"], 20: ["", "ss"], 22: ["", "j"], 23: ["", "ch"], 24: ["", "k"], 25: ["", "t"], 26: ["", "p"], 27: ["", ""],
};
const SILENT = 11;
const NIEUN = 2;
const MIEUM = 6;
const RIEUL = 5;
const HIEUT = 18;

function syllable(ch: string | undefined) {
  if (!ch) return null;
  const code = ch.charCodeAt(0) - 0xac00;
  if (code < 0 || code > 11171) return null;
  return { initial: Math.floor(code / 588), vowel: Math.floor((code % 588) / 28), final: code % 28 };
}

export function romanizeKorean(text: string) {
  const chars = [...text];
  let out = "";
  let carried: string | null = null; // the next syllable's first sound, changed by the one before
  chars.forEach((ch, i) => {
    const s = syllable(ch);
    if (!s) {
      carried = null;
      out += ch;
      return;
    }
    const initial = carried ?? INITIAL[s.initial];
    carried = null;
    let final = FINAL[s.final];
    const next = syllable(chars[i + 1]);
    if (s.final && next) {
      if (next.initial === SILENT && next.vowel === 20 && (s.final === 7 || s.final === 25)) {
        // ㄷ/ㅌ before 이 sound as ㅈ/ㅊ (같이: gachi)
        final = "";
        carried = s.final === 7 ? "j" : "ch";
      } else if (next.initial === SILENT && LINK[s.final]) {
        [final, carried] = LINK[s.final];
      } else if (next.initial === HIEUT && ["k", "t", "p"].includes(final)) {
        // ㄱ/ㄷ/ㅂ + ㅎ sound as ㅋ/ㅌ/ㅍ
        carried = { k: "k", t: "t", p: "p" }[final as "k" | "t" | "p"];
        final = "";
      } else if (next.initial === NIEUN || next.initial === MIEUM) {
        final = { k: "ng", t: "n", p: "m" }[final] ?? (final === "l" && next.initial === NIEUN ? "l" : final);
        if (final === "l" && next.initial === NIEUN) carried = "l";
      } else if (next.initial === RIEUL) {
        if (final === "l" || final === "n") { final = "l"; carried = "l"; }
        else { final = { k: "ng", p: "m" }[final] ?? final; carried = "n"; }
      }
    }
    out += initial + VOWEL[s.vowel] + final;
  });
  return out;
}

// ---------- Chinese: pinyin ----------
let pinyinLib: Promise<typeof import("pinyin-pro")> | null = null;
async function romanizeChinese(text: string) {
  pinyinLib ||= import("pinyin-pro");
  const { pinyin } = await pinyinLib;
  return pinyin(text, { toneType: "symbol", nonZh: "consecutive" }).replace(/\s+/g, " ").trim();
}

// ---------- Japanese: romaji ----------
let wanakanaLib: Promise<typeof import("wanakana")> | null = null;
const wanakana = () => (wanakanaLib ||= import("wanakana"));

const DICT = "https://cdn.jsdelivr.net/npm/kuromoji@0.1.2/dict/";
let tokenizer: Promise<Tokenizer | null> | null = null;

// kuromoji joins its dictionary path like a file path, which breaks a web address, so it's given a made-up local path
// and its requests are sent on to the CDN.
function loadTokenizer() {
  tokenizer ||= (async () => {
    try {
      const kuromoji = (await import("kuromoji/build/kuromoji.js")).default;
      const open = XMLHttpRequest.prototype.open;
      XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
        const href = String(url);
        const fixed = href.startsWith("/__kuromoji/") ? DICT + href.slice("/__kuromoji/".length) : href;
        return (open as (...args: unknown[]) => void).call(this, method, fixed, ...rest);
      } as typeof open;
      try {
        return await new Promise<Tokenizer>((resolve, reject) => kuromoji.builder({ dicPath: "/__kuromoji/" }).build((err, t) => (err ? reject(err) : resolve(t))));
      } finally {
        XMLHttpRequest.prototype.open = open;
      }
    } catch {
      return null;
    }
  })();
  return tokenizer;
}

const JOIN = new Set(["助動詞"]);
async function romanizeJapanese(text: string, withDictionary: boolean) {
  const { toRomaji } = await wanakana();
  const t = withDictionary && HAN.test(text) ? await loadTokenizer() : null;
  if (!t) return toRomaji(text);
  let out = "";
  for (const token of t.tokenize(text)) {
    const surface = token.surface_form;
    let romaji: string;
    if (token.pos === "助詞" && surface === "は") romaji = "wa";
    else if (token.pos === "助詞" && surface === "へ") romaji = "e";
    else if (token.pos === "助詞" && surface === "を") romaji = "o";
    else if (token.reading && token.reading !== "*") romaji = toRomaji(token.reading);
    else romaji = toRomaji(surface);
    if (token.pos === "記号" || /^\s+$/.test(surface)) out += /^\s+$/.test(surface) ? " " : romaji;
    else if (out && !out.endsWith(" ") && !JOIN.has(token.pos) && token.pos_detail_1 !== "接尾" && token.pos_detail_1 !== "接続助詞") out += ` ${romaji}`;
    else out += romaji;
  }
  return out.replace(/\s+/g, " ").trim();
}

// ---------- everything ----------
const cache = new Map<string, string>();

// The romanized form of each line (null where a line needs none). `kanji` false skips the dictionary download.
export async function romanizeLines(lines: string[], kanji = true): Promise<(string | null)[]> {
  const song = songScript(lines);
  return Promise.all(
    lines.map(async (text) => {
      const script = lineScript(text, song);
      if (!script || !text.trim()) return null;
      const key = `${script}${kanji ? "+" : ""}:${text}`;
      const have = cache.get(key);
      if (have !== undefined) return have;
      const done = script === "ko" ? romanizeKorean(text) : script === "zh" ? await romanizeChinese(text) : await romanizeJapanese(text, kanji);
      cache.set(key, done);
      return done;
    }),
  );
}

export const needsDictionary = (lines: string[]) => songScript(lines) === "ja" && lines.some((l) => HAN.test(l));
