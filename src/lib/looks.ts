import type { Look } from "./types";

// Color looks for the final video. A look is four numbers (brightness, contrast, saturation, warmth, each -1 to 1),
// turned into the same color math twice: an SVG color matrix for the preview in the browser, and ffmpeg filters for
// the exported MP4, so the export looks like the preview.

export const NO_LOOK: Look = { preset: "none", brightness: 0, contrast: 0, saturation: 0, warmth: 0 };

export const LOOKS: { id: string; label: string; look: Omit<Look, "preset"> }[] = [
  { id: "none", label: "None", look: { brightness: 0, contrast: 0, saturation: 0, warmth: 0 } },
  { id: "bright", label: "Bright", look: { brightness: 0.16, contrast: 0.1, saturation: 0.1, warmth: 0.05 } },
  { id: "warm", label: "Warm stage", look: { brightness: 0.06, contrast: 0.12, saturation: 0.15, warmth: 0.55 } },
  { id: "cool", label: "Cool", look: { brightness: 0, contrast: 0.08, saturation: -0.05, warmth: -0.5 } },
  { id: "vivid", label: "Vivid", look: { brightness: 0.04, contrast: 0.2, saturation: 0.45, warmth: 0 } },
  { id: "moody", label: "Moody", look: { brightness: -0.14, contrast: 0.35, saturation: -0.3, warmth: -0.1 } },
  { id: "soft", label: "Soft", look: { brightness: 0.1, contrast: -0.25, saturation: -0.1, warmth: 0.2 } },
  { id: "bw", label: "Black & white", look: { brightness: 0.02, contrast: 0.2, saturation: -1, warmth: 0 } },
];

export const isPlain = (look: Look) => !look.brightness && !look.contrast && !look.saturation && !look.warmth;

// The math, per pixel with colors from 0 to 1: mix the channels for saturation (rows sum to 1, so grays stay gray),
// then each channel times a gain (brightness, contrast, warmth), then plus an offset (contrast pivots around middle gray).
function parts(look: Look) {
  const s = 1 + look.saturation; // 0 (gray) to 2
  const lr = 0.2126, lg = 0.7152, lb = 0.0722;
  const mix = [
    [lr + (1 - lr) * s, lg - lg * s, lb - lb * s],
    [lr - lr * s, lg + (1 - lg) * s, lb - lb * s],
    [lr - lr * s, lg - lg * s, lb + (1 - lb) * s],
  ];
  const k = 1 + look.contrast * 0.6;
  const b = 1 + look.brightness * 0.5;
  const w = look.warmth * 0.12;
  const gains = [k * b * (1 + w), k * b * (1 + w * 0.15), k * b * (1 - w)];
  const offset = 0.5 * (1 - k);
  return { mix, gains, offset };
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;

// For <feColorMatrix type="matrix">: four rows of five numbers.
export function svgMatrix(look: Look) {
  const { mix, gains, offset } = parts(look);
  const rows = mix.map((row, c) => [...row.map((v) => r4(v * gains[c])), 0, r4(offset)]);
  return [...rows, [0, 0, 0, 1, 0]].map((row) => row.join(" ")).join("  ");
}

// The same look as an ffmpeg filter chain (empty when there's nothing to do).
export function ffmpegLook(look: Look) {
  if (isPlain(look)) return "";
  const { mix, gains, offset } = parts(look);
  const filters: string[] = [];
  if (look.saturation) {
    const names = ["r", "g", "b"];
    filters.push("colorchannelmixer=" + mix.flatMap((row, i) => row.map((v, j) => `${names[i]}${names[j]}=${r4(v)}`)).join(":"));
  }
  const add = r4(offset * 255);
  const channel = (g: number) => `'clip(val*${r4(g)}${add >= 0 ? "+" : ""}${add},0,255)'`;
  filters.push(`lutrgb=r=${channel(gains[0])}:g=${channel(gains[1])}:b=${channel(gains[2])}`);
  return filters.join(",");
}
