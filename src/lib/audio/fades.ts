import type { FadeShape } from "../types";

// Fade shapes. change(x) is how much of the fade has happened at x (0 to 1 through it): a fade-in's volume is
// change(x), a fade-out's is 1 - change(x).

export const FADE_SHAPES: { id: FadeShape; label: string; hint: string }[] = [
  { id: "even", label: "Even", hint: "The volume changes at a steady rate." },
  { id: "smooth", label: "Smooth", hint: "Gentle at both ends. The most natural sounding." },
  { id: "quick", label: "Quick", hint: "Most of the change happens right away." },
  { id: "late", label: "Late", hint: "Most of the change happens at the end." },
];

export function change(shape: FadeShape | undefined, x: number) {
  const t = Math.min(1, Math.max(0, x));
  switch (shape) {
    case "smooth":
      return (1 - Math.cos(Math.PI * t)) / 2;
    case "quick":
      return 1 - (1 - t) ** 3;
    case "late":
      return t ** 3;
    default:
      return t;
  }
}

// A fade-in rises from `from` (0 to 1) to full volume; a fade-out falls from full volume to `to`.
export const fadeInLevel = (shape: FadeShape | undefined, x: number, from = 0) => from + (1 - from) * change(shape, x);
export const fadeOutLevel = (shape: FadeShape | undefined, x: number, to = 0) => 1 - (1 - to) * change(shape, x);

// A small drawing of the curve, as SVG points in a w × h box (volume up is up).
export function curvePoints(shape: FadeShape, out: boolean, w: number, h: number, steps = 24, level = 0) {
  const points: string[] = [];
  for (let i = 0; i <= steps; i++) {
    const x = i / steps;
    const v = out ? fadeOutLevel(shape, x, level) : fadeInLevel(shape, x, level);
    points.push(`${(x * w).toFixed(1)},${((1 - v) * h).toFixed(1)}`);
  }
  return points.join(" ");
}
