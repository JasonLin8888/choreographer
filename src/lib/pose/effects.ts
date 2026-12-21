import type { Effect } from "../types";
import { isPresent, pointAt, posesAt, type PoseTrack } from "./track";

// Effects drawn from the dancers' poses, the same way for the preview (a canvas over the video) and the export (frames
// encoded and blended onto the video with "screen", which only ever brightens: light on top of the dancers). Drawing
// depends only on the moment, never on frames drawn before, so the export matches the preview exactly.

export const EFFECTS: { kind: Effect["kind"]; label: string; about: string }[] = [
  { kind: "glow", label: "Glow skeleton", about: "Neon lines along each dancer's arms, legs and body." },
  { kind: "trails", label: "Trails", about: "Fading streaks behind the hands and feet." },
  { kind: "sparkles", label: "Sparkles", about: "Sparks fly off hands and feet when they move fast." },
  { kind: "connect", label: "Connect", about: "Glowing threads between the dancers' nearest hands." },
];

export const COLORS: { id: string; label: string }[] = [
  { id: "#f2b84b", label: "Gold" },
  { id: "#ffffff", label: "White" },
  { id: "#ff5fa2", label: "Pink" },
  { id: "#4fd8ff", label: "Cyan" },
  { id: "#a983ff", label: "Violet" },
  { id: "dancer", label: "A color per dancer" },
];
const PER_DANCER = ["#f2b84b", "#4fd8ff", "#ff5fa2", "#7cf29a", "#a983ff", "#ff8a4f"];

export const DEFAULT_EFFECT: Effect = { kind: "glow", strength: 0.6, color: "#f2b84b" };

const BONES: [number, number][] = [
  [11, 12], [11, 23], [12, 24], [23, 24], // body
  [11, 13], [13, 15], [15, 19], [12, 14], [14, 16], [16, 20], // arms
  [23, 25], [25, 27], [27, 31], [24, 26], [26, 28], [28, 32], // legs
];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];
const ENDS = [15, 16, 27, 28]; // wrists and ankles
const HANDS = [15, 16];
const SEEN = 0.5;

// Where the video is drawn on the canvas.
export interface Box { x: number; y: number; w: number; h: number }

// Fit a video of this shape inside a box, like object-fit: contain.
export function contain(vw: number, vh: number, cw: number, ch: number): Box {
  if (!vw || !vh) return { x: 0, y: 0, w: cw, h: ch };
  const s = Math.min(cw / vw, ch / vh);
  return { x: (cw - vw * s) / 2, y: (ch - vh * s) / 2, w: vw * s, h: vh * s };
}

// How much of the effect shows at a moment of the video: it fades in and out over a third of a second at the ends
// of its time range.
export function effectAmount(effect: Effect, t: number, duration: number) {
  const from = effect.from ?? 0;
  const to = effect.to ?? duration;
  if (t < from || t > to) return 0;
  const fade = 0.33;
  const a = effect.from === undefined ? 1 : Math.min(1, (t - from) / fade);
  const b = effect.to === undefined ? 1 : Math.min(1, (to - t) / fade);
  return Math.max(0, Math.min(a, b));
}

// A pseudo-random number from 0 to 1 that's always the same for the same inputs.
function rand(...n: number[]) {
  let h = 2166136261;
  for (const x of n) h = Math.imul(h ^ (x | 0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function drawEffect(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, track: PoseTrack, effect: Effect, t: number, box: Box) {
  const amount = effectAmount(effect, t, track.duration);
  if (amount <= 0) return;
  const unit = box.h / 720; // sizes are for a 720-pixel-high video
  const strength = 0.25 + effect.strength * 0.75;
  const colorOf = (slot: number) => (effect.color === "dancer" ? PER_DANCER[slot % PER_DANCER.length] : effect.color);
  const X = (x: number) => box.x + x * box.w;
  const Y = (y: number) => box.y + y * box.h;
  g.save();
  g.beginPath();
  g.rect(box.x, box.y, box.w, box.h);
  g.clip();
  g.globalAlpha = amount;
  g.lineCap = "round";
  g.lineJoin = "round";

  if (effect.kind === "glow") {
    for (const { slot, p } of posesAt(track, t)) {
      const color = colorOf(slot);
      const seen = (j: number) => p[j * 3 + 2] >= SEEN;
      const bones = () => {
        g.beginPath();
        for (const [a, b] of BONES) {
          if (!seen(a) || !seen(b)) continue;
          g.moveTo(X(p[a * 3]), Y(p[a * 3 + 1]));
          g.lineTo(X(p[b * 3]), Y(p[b * 3 + 1]));
        }
      };
      // A wide soft glow, then the colored line, then a bright core.
      g.shadowColor = color;
      g.shadowBlur = 22 * unit * strength;
      g.strokeStyle = color;
      g.lineWidth = (3 + 5 * strength) * unit;
      bones();
      g.stroke();
      g.shadowBlur = 8 * unit * strength;
      g.strokeStyle = "rgba(255,255,255,0.85)";
      g.lineWidth = (1 + 1.5 * strength) * unit;
      bones();
      g.stroke();
      g.shadowBlur = 14 * unit * strength;
      g.fillStyle = "#fff";
      for (const j of JOINTS) {
        if (!seen(j)) continue;
        g.beginPath();
        g.arc(X(p[j * 3]), Y(p[j * 3 + 1]), (j === 0 ? 5 : 3 + 2 * strength) * unit, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  if (effect.kind === "trails") {
    const length = 0.25 + 0.6 * effect.strength; // seconds of trail
    const steps = Math.max(4, Math.round(length * 30));
    for (const { slot } of posesAt(track, t)) {
      const color = colorOf(slot);
      g.shadowColor = color;
      g.shadowBlur = 12 * unit * strength;
      g.strokeStyle = color;
      for (const j of ENDS) {
        let prev: [number, number] | null = null;
        for (let k = 0; k <= steps; k++) {
          const time = t - (k / steps) * length;
          const here = jointAt(track, time, slot, j);
          if (here && prev) {
            const fade = 1 - k / steps;
            g.globalAlpha = amount * fade;
            g.lineWidth = (3 + 13 * strength * fade) * unit;
            g.beginPath();
            g.moveTo(X(prev[0]), Y(prev[1]));
            g.lineTo(X(here[0]), Y(here[1]));
            g.stroke();
          }
          prev = here;
        }
      }
    }
  }

  if (effect.kind === "sparkles") {
    const life = 0.8;
    const aspect = track.width / (track.height || 1);
    const first = Math.ceil((t - life) * track.fps);
    const last = Math.floor(t * track.fps);
    for (let i = Math.max(1, first); i <= last; i++) {
      const age = t - i / track.fps;
      for (let slot = 0; slot < 6; slot++) {
        if (!isPresent(track, i, slot)) continue;
        for (const j of ENDS) {
          const a = pointAt(track, i - 1, slot, j, SEEN);
          const b = pointAt(track, i, slot, j, SEEN);
          if (!a || !b) continue;
          const speed = Math.hypot((b[0] - a[0]) * aspect, b[1] - a[1]) * track.fps; // video heights a second
          const fast = (speed - 0.35) / 0.6;
          if (fast <= 0) continue;
          const n = Math.round(Math.min(fast, 2) * (1 + 3 * effect.strength));
          for (let s = 0; s < n; s++) {
            const r = (m: number) => rand(i, slot, j, s, m);
            const span = life * (0.5 + 0.5 * r(1));
            if (age > span) continue;
            const angle = r(2) * Math.PI * 2;
            const v = (0.05 + 0.15 * r(3)) * (1 + 0.5 * effect.strength);
            const x = b[0] + (Math.cos(angle) * v * age) / aspect;
            const y = b[1] + Math.sin(angle) * v * age + 0.12 * age * age; // a little gravity
            const fade = 1 - age / span;
            const size = (5 + 9 * r(4) * strength) * unit * (0.4 + 0.6 * fade);
            const color = effect.color === "dancer" ? colorOf(slot) : r(5) < 0.35 ? "#ffffff" : effect.color;
            g.globalAlpha = amount * fade;
            g.shadowColor = color;
            g.shadowBlur = 10 * unit;
            g.fillStyle = color;
            star(g, X(x), Y(y), size, r(6) * Math.PI);
          }
        }
      }
    }
  }

  if (effect.kind === "connect") {
    const dancers = posesAt(track, t);
    const hands = dancers.map(({ slot, p }) => ({ slot, pts: HANDS.filter((j) => p[j * 3 + 2] >= SEEN).map((j) => [p[j * 3], p[j * 3 + 1]] as [number, number]) })).filter((d) => d.pts.length);
    const links: { a: [number, number]; b: [number, number]; color: string; key: number }[] = [];
    // Each dancer reaches to the dancer next to them (nearest hands), so a line of dancers becomes a chain.
    const done = new Set<string>();
    for (const d of hands) {
      let best: { dist: number; a: [number, number]; b: [number, number]; other: number } | null = null;
      for (const o of hands) {
        if (o === d) continue;
        for (const a of d.pts) for (const b of o.pts) {
          const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (!best || dist < best.dist) best = { dist, a, b, other: o.slot };
        }
      }
      if (!best) continue;
      const key = [d.slot, best.other].sort().join("-");
      if (done.has(key)) continue;
      done.add(key);
      links.push({ a: best.a, b: best.b, color: colorOf(Math.min(d.slot, best.other)), key: d.slot * 7 + best.other });
    }
    // One dancer alone: a thread between their own hands.
    if (hands.length === 1 && hands[0].pts.length === 2) links.push({ a: hands[0].pts[0], b: hands[0].pts[1], color: colorOf(hands[0].slot), key: 0 });
    for (const { a, b, color, key } of links) {
      const ax = X(a[0]), ay = Y(a[1]), bx = X(b[0]), by = Y(b[1]);
      const sag = Math.hypot(bx - ax, by - ay) * 0.15;
      const cx = (ax + bx) / 2, cy = (ay + by) / 2 + sag;
      g.globalAlpha = amount;
      g.shadowColor = color;
      g.shadowBlur = 18 * unit * strength;
      g.strokeStyle = color;
      g.lineWidth = (2 + 4 * strength) * unit;
      g.beginPath();
      g.moveTo(ax, ay);
      g.quadraticCurveTo(cx, cy, bx, by);
      g.stroke();
      // Little lights travel along the thread.
      g.fillStyle = "#fff";
      const lights = 2 + Math.round(3 * effect.strength);
      for (let s = 0; s < lights; s++) {
        const u = (t * 0.6 + s / lights + rand(key) ) % 1;
        const x = (1 - u) * (1 - u) * ax + 2 * (1 - u) * u * cx + u * u * bx;
        const y = (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * cy + u * u * by;
        g.beginPath();
        g.arc(x, y, (2 + 2 * strength) * unit, 0, Math.PI * 2);
        g.fill();
      }
      for (const [x, y] of [[ax, ay], [bx, by]]) {
        g.beginPath();
        g.arc(x, y, (4 + 3 * strength) * unit, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  g.restore();
}

// A joint at any moment (in between samples), when it's seen at both samples around it.
function jointAt(track: PoseTrack, t: number, slot: number, j: number): [number, number] | null {
  const f = t * track.fps;
  const i = Math.floor(f);
  const a = pointAt(track, i, slot, j, SEEN);
  const b = pointAt(track, i + 1, slot, j, SEEN);
  if (!a || !b) return a ?? b;
  const k = f - i;
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
}

function star(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, x: number, y: number, r: number, turn: number) {
  g.beginPath();
  for (let k = 0; k < 8; k++) {
    const angle = turn + (k * Math.PI) / 4;
    const d = k % 2 === 0 ? r : r * 0.3;
    g.lineTo(x + Math.cos(angle) * d, y + Math.sin(angle) * d);
  }
  g.closePath();
  g.fill();
}
