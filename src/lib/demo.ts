import type { Box, Demo, DemoItem, DemoLayout, GapFill, LayoutPreset, Project, Take, VideoClip } from "./types";
import { uid } from "./util";

// A demo: video tracks laid over the music cut. Where pieces of video overlap, the picture is split between them. All
// the rules for what's on screen at a moment live here, as plain functions of the demo and the time, so the preview
// and the export draw exactly the same picture. The rules (layouts, transitions, gaps) are kept small and in one place
// so they're easy to change after trying them.

export const TRANSITION = 0.5; // seconds a layout change takes to animate
export const FRAME_SIZES = { "16:9": [1280, 720], "9:16": [720, 1280], "1:1": [1080, 1080] } as const;
export const frameAspect = (demo: Demo) => FRAME_SIZES[demo.aspect][0] / FRAME_SIZES[demo.aspect][1];

export function newDemo(name: string): Demo {
  return { id: uid("d_"), name, musicAt: 0, items: [], trackCount: 1, layouts: [], sound: "music", musicVolume: 0.35, aspect: "16:9", createdAt: Date.now() };
}

// ---- where things are in time ----

// Where an item starts in the demo: where it was danced to the music (synced), or where it was dragged.
export function itemAt(item: DemoItem, demo: Demo, takes: Take[]) {
  if (!item.synced) return item.at;
  const take = takes.find((t) => t.id === item.takeId);
  return demo.musicAt + (take?.start ?? 0) + item.in;
}
export const itemEnd = (item: DemoItem, demo: Demo, takes: Take[]) => itemAt(item, demo, takes) + (item.out - item.in);
// Where it would sit if synced to the music.
export const musicSpot = (item: Pick<DemoItem, "takeId" | "in">, demo: Demo, takes: Take[]) => demo.musicAt + (takes.find((t) => t.id === item.takeId)?.start ?? 0) + item.in;

export function demoLength(demo: Demo, takes: Take[], cutLength: number) {
  let end = cutLength > 0 ? demo.musicAt + cutLength : 0;
  for (const item of demo.items) end = Math.max(end, itemEnd(item, demo, takes));
  return end;
}

// A piece of video for the demo, from a clip or a whole take, synced to the music and on the first track it fits on.
// A new piece goes on the first track that's free at that time. With layers: a free track of the take's layer, else a
// empty track with no layer yet (which becomes that layer's), else a new track for that layer. Pieces in no layer go
// on tracks in no layer.
export function makeItem(demo: Demo, takes: Take[], from: { takeId: string; in: number; out: number; clipId?: string }): { item: DemoItem; trackCount: number; trackLayers?: (string | null)[] } {
  const base = { id: uid("i_"), takeId: from.takeId, clipId: from.clipId, in: from.in, out: from.out, at: 0, synced: true, volume: 1 };
  const start = musicSpot(base, demo, takes);
  const end = start + (from.out - from.in);
  const layer = takes.find((t) => t.id === from.takeId)?.layerId ?? null;
  const free = (track: number) => !demo.items.some((i) => i.track === track && itemAt(i, demo, takes) < end - 1e-3 && itemEnd(i, demo, takes) > start + 1e-3);
  const layerOf = (r: number) => demo.trackLayers?.[r] ?? null;
  const tracks = Array.from({ length: demo.trackCount }, (_, r) => r);
  const empty = (r: number) => !demo.items.some((i) => i.track === r);
  let track = layer
    ? tracks.find((r) => layerOf(r) === layer && free(r)) ?? tracks.find((r) => layerOf(r) === null && empty(r)) ?? -1
    : tracks.find((r) => layerOf(r) === null && free(r)) ?? -1;
  if (track < 0) track = demo.trackCount;
  const trackCount = Math.max(demo.trackCount, track + 1);
  if (!layer && !demo.trackLayers) return { item: { ...base, track, at: start }, trackCount };
  const trackLayers = Array.from({ length: trackCount }, (_, r) => demo.trackLayers?.[r] ?? null);
  if (layer && trackLayers[track] === null) trackLayers[track] = layer;
  return { item: { ...base, track, at: start }, trackCount, trackLayers };
}

// What the preview and export show: everything (null), one layer's tracks ("l:<id>") or one track ("t:<n>", a single
// angle). A layer's tracks show as a split screen of their own.
export type DemoView = string | null;
export function viewTracks(demo: Demo, view: DemoView): Set<number> | null {
  if (!view) return null;
  if (view.startsWith("t:")) return new Set([Number(view.slice(2))]);
  const id = view.slice(2);
  return new Set(Array.from({ length: demo.trackCount }, (_, r) => r).filter((r) => demo.trackLayers?.[r] === id));
}

export const clipItem = (clip: VideoClip) => ({ takeId: clip.takeId, in: clip.in, out: clip.out, clipId: clip.id });

// ---- stretches: spans of the demo where the same pieces show with the same layout ----

export interface Stretch {
  from: number;
  to: number;
  items: DemoItem[]; // showing, top track first
  layout: DemoLayout | null; // chosen for it (null: automatic)
}

export function stretches(demo: Demo, takes: Take[], length: number): Stretch[] {
  const cuts = new Set<number>([0, length]);
  for (const item of demo.items) {
    cuts.add(round(itemAt(item, demo, takes)));
    cuts.add(round(itemEnd(item, demo, takes)));
  }
  for (const l of demo.layouts) {
    cuts.add(round(l.from));
    cuts.add(round(l.to));
  }
  const times = [...cuts].filter((t) => t >= 0 && t <= length).sort((a, b) => a - b);
  const out: Stretch[] = [];
  for (let i = 0; i + 1 < times.length; i++) {
    const from = times[i];
    const to = times[i + 1];
    if (to - from < 1e-3) continue;
    const mid = (from + to) / 2;
    const items = demo.items.filter((it) => itemAt(it, demo, takes) <= mid && itemEnd(it, demo, takes) > mid).sort((a, b) => a.track - b.track);
    const layout = demo.layouts.find((l) => l.from <= mid && l.to > mid) ?? null;
    const last = out[out.length - 1];
    // Neighbors showing the same pieces with the same layout are one stretch.
    if (last && last.layout === layout && sameItems(last.items, items)) last.to = to;
    else out.push({ from, to, items, layout });
  }
  return out;
}

const round = (t: number) => Math.round(t * 1000) / 1000;
const sameItems = (a: DemoItem[], b: DemoItem[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id);
export const stretchAt = (list: Stretch[], t: number) => list.find((s) => t >= s.from && t < s.to) ?? (t >= (list[list.length - 1]?.to ?? 0) ? list[list.length - 1] : undefined);

// Gaps: stretches with no video, and how each is filled (held on the last picture, or black).
export const gapKey = (s: Stretch) => String(Math.round(s.from * 1000));
export const gapFill = (demo: Demo, s: Stretch): GapFill => demo.gapFills?.[gapKey(s)] ?? demo.gapFill ?? "hold";
export const gaps = (list: Stretch[]) => list.filter((s) => !s.items.length);

// ---- layouts ----

// The automatic layout: one piece fills the frame; more share it in a grid, picking the number of columns that shows
// the videos biggest (phone videos are tall, so they go side by side; wide ones stack). On a tie, more columns:
// dancers travel side to side more than up and down. An unfinished last row is centered.
export function autoBoxes(aspects: number[], frame: number): Box[] {
  const n = aspects.length;
  if (n <= 1) return n ? [{ x: 0, y: 0, w: 1, h: 1 }] : [];
  let best = { cols: n, score: -1 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const cell = (frame * rows) / cols; // a cell's width / height, in pixels
    const score = aspects.reduce((sum, a) => sum + (a > cell ? cell / a : a / cell), 0) / (cols * rows);
    if (score > best.score * 1.02 || (score >= best.score * 0.98 && cols > best.cols)) best = { cols, score: Math.max(score, best.score) };
  }
  const { cols } = best;
  const rows = Math.ceil(n / cols);
  const boxes: Box[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols);
    const inRow = row === rows - 1 ? n - row * cols : cols;
    const col = i - row * cols;
    const offset = (cols - inRow) / cols / 2;
    boxes.push({ x: offset + col / cols, y: row / rows, w: 1 / cols, h: 1 / rows });
  }
  return boxes;
}

// The one-tap layouts. The first piece (the selected one, or the top track) gets the big spot.
export const PRESETS: { id: LayoutPreset; label: string; hint: string }[] = [
  { id: "auto", label: "Auto split", hint: "Shares the frame evenly, as big as the videos allow" },
  { id: "pip", label: "Big + small", hint: "One big, the others small in the corners (picture in picture): an alternative move in a free corner" },
  { id: "two-thirds", label: "⅔ + stacked", hint: "One on the left two thirds, the others stacked on the right" },
  { id: "quad-center", label: "Quadrants + center", hint: "Four quadrants, a fifth floating in the center" },
];

export function presetBoxes(preset: LayoutPreset, n: number, aspects: number[], frame: number): Box[] {
  if (preset === "pip" && n > 1) {
    const w = 0.3;
    const h = Math.min(0.42, (w * frame) / (aspects[1] || 1));
    const corners: Box[] = [{ x: 1 - w - 0.03, y: 1 - h - 0.04, w, h }, { x: 0.03, y: 1 - h - 0.04, w, h }, { x: 1 - w - 0.03, y: 0.04, w, h }, { x: 0.03, y: 0.04, w, h }];
    return [{ x: 0, y: 0, w: 1, h: 1 }, ...Array.from({ length: n - 1 }, (_, i) => corners[i % 4])];
  }
  if (preset === "two-thirds" && n > 1) {
    const rest = n - 1;
    return [{ x: 0, y: 0, w: 2 / 3, h: 1 }, ...Array.from({ length: rest }, (_, i) => ({ x: 2 / 3, y: i / rest, w: 1 / 3, h: 1 / rest }))];
  }
  if (preset === "quad-center" && n > 1) {
    const quads: Box[] = [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }, { x: 0, y: 0.5, w: 0.5, h: 0.5 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
    const center: Box = { x: 0.32, y: 0.3, w: 0.36, h: 0.4 };
    if (n < 5) return quads.slice(0, n);
    return [center, ...quads, ...Array.from({ length: n - 5 }, () => center)]; // the first piece floats in the center
  }
  return autoBoxes(aspects, frame);
}

// Each piece's box in a stretch, and the drawing order (back first). Bigger boxes go behind smaller ones unless the
// choreographer brought one to the front.
export function stretchBoxes(s: Stretch, aspects: (item: DemoItem) => number, frame: number): { id: string; box: Box }[] {
  const layout = s.layout;
  const lead = layout?.lead ? s.items.find((i) => i.id === layout.lead) : undefined;
  const slots = lead ? [lead, ...s.items.filter((i) => i !== lead)] : s.items;
  const auto = presetBoxes(layout && layout.preset !== "custom" ? layout.preset : "auto", slots.length, slots.map(aspects), frame);
  const placed = slots.map((item, i) => ({ id: item.id, box: layout?.boxes?.[item.id] ?? auto[i] }));
  if (layout?.order?.length) {
    const rank = (id: string) => {
      const i = layout.order!.indexOf(id);
      return i < 0 ? 1e3 : i;
    };
    return placed.sort((a, b) => rank(b.id) - rank(a.id)); // back first
  }
  return placed.sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h);
}

// ---- the picture at a moment ----

export interface Shown {
  item: DemoItem;
  box: Box;
  alpha: number;
  videoTime: number; // the take's own seconds to show
}

// What's on screen at time t, back to front: each piece's box (animating from the previous layout for TRANSITION
// seconds when the pieces or the layout change), how visible it is, and which moment of its video to show. A gap
// holds the last picture or goes black.
export function sceneAt(demo: Demo, takes: Take[], list: Stretch[], t: number, aspects: (item: DemoItem) => number, only: Set<number> | null = null): Shown[] {
  const frame = frameAspect(demo);
  const pick = (s: Stretch | undefined) => (s && only ? { ...s, items: s.items.filter((i) => only.has(i.track)), layout: null } : s);
  const index = list.findIndex((s) => t >= s.from && t < s.to);
  const at = pick(index >= 0 ? list[index] : list[list.length - 1]);
  if (!at) return [];
  const videoTime = (item: DemoItem, time: number) => clamp(item.in + (time - itemAt(item, demo, takes)), item.in, item.out - 1 / 30);
  const view = (s: Stretch, time: number): Shown[] => stretchBoxes(s, aspects, frame).map(({ id, box }) => {
    const item = s.items.find((i) => i.id === id)!;
    return { item, box, alpha: 1, videoTime: videoTime(item, time) };
  });
  // The last stretch with video before this one, for a held gap and for animating from.
  const before = (i: number) => {
    for (let k = i - 1; k >= 0; k--) {
      const s = pick(list[k])!;
      if (s.items.length) return s;
    }
    return undefined;
  };
  const i = index >= 0 ? index : list.length - 1;
  const heldView = (s: Stretch) => view(s, s.to); // a stretch's last picture
  let now: Shown[];
  if (!at.items.length) {
    const prev = before(i);
    now = prev && gapFill(demo, list[i]) === "hold" ? heldView(prev) : [];
  } else now = view(at, t);
  // Animating in from what was showing just before.
  const since = t - list[i].from;
  if (since >= TRANSITION || i === 0) return now;
  const prevStretch = pick(list[i - 1])!;
  let was: Shown[];
  if (prevStretch.items.length) was = view(prevStretch, Math.min(t, prevStretch.to));
  else {
    const held = before(i - 1);
    was = held && gapFill(demo, list[i - 1]) === "hold" ? heldView(held) : [];
  }
  if (!at.items.length && gapFill(demo, list[i]) === "hold") return now; // holding: no fade
  const p = ease(since / TRANSITION);
  const out: Shown[] = [];
  for (const s of was) if (!now.some((n) => n.item.id === s.item.id)) out.push({ ...s, alpha: 1 - p });
  for (const s of now) {
    const from = was.find((w) => w.item.id === s.item.id);
    if (from) out.push({ ...s, box: lerpBox(from.box, s.box, p) });
    else out.push({ ...s, alpha: p, box: grow(s.box, 0.92 + 0.08 * p) });
  }
  return out;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w - 1e-3 && b.x < a.x + a.w - 1e-3 && a.y < b.y + b.h - 1e-3 && b.y < a.y + a.h - 1e-3;
const ease = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);
const lerpBox = (a: Box, b: Box, p: number): Box => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p });
const grow = (b: Box, k: number): Box => ({ x: b.x + (b.w * (1 - k)) / 2, y: b.y + (b.h * (1 - k)) / 2, w: b.w * k, h: b.h * k });

// Drawing a scene on a canvas: each piece fitted inside its box (nothing cropped), on black.
export function drawScene(g: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number, scene: Shown[], frameOf: (item: DemoItem) => CanvasImageSource | null, sizeOf: (item: DemoItem) => [number, number]) {
  g.globalAlpha = 1;
  g.fillStyle = "#000";
  g.fillRect(0, 0, width, height);
  for (const s of scene) {
    const source = frameOf(s.item);
    const [vw, vh] = sizeOf(s.item);
    if (!source || !vw || !vh) continue;
    const bx = s.box.x * width;
    const by = s.box.y * height;
    const bw = s.box.w * width;
    const bh = s.box.h * height;
    const k = Math.min(bw / vw, bh / vh);
    const dw = vw * k;
    const dh = vh * k;
    const x = bx + (bw - dw) / 2;
    const y = by + (bh - dh) / 2;
    g.globalAlpha = s.alpha;
    // A piece in front of another gets a black backing (so the one behind doesn't show through) and a thin outline,
    // so a small picture-in-picture stands out from the video behind it.
    g.fillStyle = "#000";
    g.fillRect(x, y, dw, dh);
    g.drawImage(source, x, y, dw, dh);
    const onTop = scene.slice(0, scene.indexOf(s)).some((b) => overlaps(b.box, s.box));
    if (onTop) {
      g.strokeStyle = "rgba(255,255,255,0.85)";
      g.lineWidth = Math.max(2, Math.round(width / 480));
      g.strokeRect(x + g.lineWidth / 2, y + g.lineWidth / 2, dw - g.lineWidth, dh - g.lineWidth);
    }
  }
  g.globalAlpha = 1;
}

// The pieces' boxes in a stretch, for editing them (starting from what's showing now).
export function editableBoxes(s: Stretch, aspects: (item: DemoItem) => number, frame: number): Record<string, Box> {
  return Object.fromEntries(stretchBoxes(s, aspects, frame).map(({ id, box }) => [id, box]));
}

// The project's demos, with one made when there are none yet.
export const demosOf = (p: Project) => p.demos ?? [];
