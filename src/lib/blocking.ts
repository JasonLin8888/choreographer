import { activeClipAt, beatLength } from "./counts";
import { legAt, type Plan } from "./paths";
import { occurrences } from "./script";
import type { Dancer, Formation, Project, Spot } from "./types";
import { clamp } from "./util";

// Blocking: dancers on a stage, set in formations at moments in the music, moving between them over a number of
// counts.

// The stage, in stage units (one unit per grid square). x runs from -HALF_WIDTH (the audience's left) to +HALF_WIDTH,
// with 0 at center; y runs from 0 at the front edge to DEPTH at the back. The audience is in front (drawn at the
// bottom), like a choreographer's floor diagram.
// These are the default stage (16 squares wide, 10 deep); the choreographer can set the stage's size per dance
// (Project.stageSize), so use stageSizeOf() for the stage being drawn.
export const HALF_WIDTH = 8;
export const DEPTH = 10;
export const WING = HALF_WIDTH + 1.4; // where dancers walk on from and off to
export const WING_WIDTH = 3; // how far the offstage area (the wings) reaches beyond each side of the stage
export const DANCER_RADIUS = 0.42;

export interface StageSize {
  halfWidth: number;
  depth: number;
  wing: number; // where dancers walk on from and off to
}

export const STAGE_LIMITS = { width: [4, 60], depth: [3, 40] } as const;

export function stageSizeOf(size?: { width: number; depth: number } | null): StageSize {
  const width = size ? clamp(Math.round(size.width), STAGE_LIMITS.width[0], STAGE_LIMITS.width[1]) : 2 * HALF_WIDTH;
  const depth = size ? clamp(Math.round(size.depth), STAGE_LIMITS.depth[0], STAGE_LIMITS.depth[1]) : DEPTH;
  return { halfWidth: width / 2, depth, wing: width / 2 + (WING - HALF_WIDTH) };
}

export const DEFAULT_SIZE = stageSizeOf();

// A spot beyond either side of the stage is in the wings: the dancer is offstage, but where they wait is kept.
export const isOnstage = (spot: { x: number }, size: StageSize = DEFAULT_SIZE) => Math.abs(spot.x) <= size.halfWidth + 0.01;
export const onstageCount = (spots: Record<string, Spot>, size: StageSize = DEFAULT_SIZE) => Object.values(spots).filter((s) => isOnstage(s, size)).length;

export const PALETTE = ["#f2b84b", "#7ab8ff", "#ff8a8a", "#5fd39a", "#c48cff", "#ff9f5a", "#4fd1d9", "#f78fc8", "#b5d45a", "#a3a3ff", "#e8e1cf", "#ff6b9a"];

export const nextColor = (dancers: Dancer[]) => PALETTE[dancers.length % PALETTE.length];

// Initials for each dancer, like arrangeus: first and last initial, with an extra letter when two dancers would share
// a label ("JLi" and "JLu").
export function dancerLabels(dancers: Dancer[]) {
  const parts = dancers.map((d) => {
    const words = d.name.trim().split(/\s+/).filter(Boolean);
    const first = words[0] ?? "?";
    const last = words.length > 1 ? words[words.length - 1] : "";
    return { id: d.id, first, last };
  });
  const tries = [
    (p: (typeof parts)[number]) => (p.first[0] + (p.last[0] ?? "")).toUpperCase(),
    (p: (typeof parts)[number]) => p.first[0].toUpperCase() + (p.last ? p.last[0].toUpperCase() + (p.last[1] ?? "") : p.first.slice(1, 2)),
    (p: (typeof parts)[number]) => p.first[0].toUpperCase() + p.first.slice(1, 2) + (p.last[0] ?? "").toUpperCase() + (p.last[1] ?? ""),
  ];
  const labels = new Map<string, string>();
  for (const p of parts) labels.set(p.id, tries[0](p));
  for (let level = 1; level < tries.length; level++) {
    const counts = new Map<string, number>();
    labels.forEach((l) => counts.set(l, (counts.get(l) ?? 0) + 1));
    for (const p of parts) if (counts.get(labels.get(p.id)!)! > 1) labels.set(p.id, tries[level](p));
  }
  // Still the same (e.g. two people with the same name): number them.
  const seen = new Map<string, number>();
  for (const p of parts) {
    const l = labels.get(p.id)!;
    const n = (seen.get(l) ?? 0) + 1;
    seen.set(l, n);
    if (n > 1) labels.set(p.id, `${l}${n}`);
  }
  return labels;
}

// Formations in the order they happen in the cut. A formation on music that's been cut out is kept aside.
export interface TimedFormation {
  formation: Formation;
  time: number; // timeline seconds when dancers are set
}

export function timeFormations(project: Project) {
  const timed: TimedFormation[] = [];
  const outside: Formation[] = [];
  for (const formation of project.formations) {
    const [time] = occurrences(project, formation.sourceId, formation.songTime);
    if (time === undefined) outside.push(formation);
    else timed.push({ formation, time });
  }
  timed.sort((a, b) => a.time - b.time);
  return { timed, outside };
}

// The length of a beat at a point in the cut.
export function beatAt(project: Project, time: number) {
  const clip = activeClipAt(project, Math.max(0, time));
  const source = clip && project.sources.find((s) => s.id === clip.sourceId);
  return source ? beatLength(source) : 0.5;
}

// When the move into formation i starts. An untimed transition takes the whole gap since the last formation.
export function moveStart(project: Project, timed: TimedFormation[], i: number) {
  if (i === 0) return timed[0].time;
  const { formation, time } = timed[i];
  const previous = timed[i - 1].time;
  if (formation.transition === null) return previous;
  return Math.max(previous, time - formation.transition * beatAt(project, time - 1e-3));
}

// Whether a transition has more counts than there's time for since the last formation.
export function transitionTooLong(project: Project, timed: TimedFormation[], i: number) {
  if (i === 0) return false;
  const { formation, time } = timed[i];
  return formation.transition !== null && time - formation.transition * beatAt(project, time - 1e-3) < timed[i - 1].time - 1e-3;
}

export type Phase = { kind: "none" } | { kind: "hold"; index: number } | { kind: "move"; from: number; to: number; progress: number };

export function phaseAt(project: Project, timed: TimedFormation[], time: number): Phase {
  if (!timed.length) return { kind: "none" };
  let i = 0;
  while (i < timed.length && timed[i].time <= time + 1e-3) i++;
  // i: the first formation still to come
  if (i === 0) return { kind: "hold", index: 0 };
  if (i === timed.length) return { kind: "hold", index: i - 1 };
  const start = moveStart(project, timed, i);
  if (time < start) return { kind: "hold", index: i - 1 };
  const length = timed[i].time - start;
  return { kind: "move", from: i - 1, to: i, progress: length > 0 ? clamp((time - start) / length, 0, 1) : 1 };
}

export interface Shown {
  x: number;
  y: number;
  color: string;
  onstage: boolean; // false while waiting in the wings
}

// Where a dancer without a spot waits (i: their place in the cast): in a column in the wings, the left wing first.
// Dancers walking on or off go from or to this place, so they don't jump.
export function parkedAt(i: number, count: number, size: StageSize) {
  const perColumn = Math.max(1, Math.floor((size.depth - 0.3) / 0.95));
  const column = Math.floor(i / perColumn);
  const side = column % 2 === 0 || count <= perColumn ? -1 : 1;
  const out = Math.min(WING_WIDTH - 0.5, 1 + Math.floor(column / 2));
  return { x: side * (size.halfWidth + out), y: size.depth - 0.8 - (i % perColumn) * 0.95 };
}

// How many counts a transition takes (an untimed one takes the whole gap since the last formation).
export function transitionCounts(project: Project, timed: TimedFormation[], i: number) {
  if (i === 0) return 0;
  return (timed[i].time - moveStart(project, timed, i)) / beatAt(project, timed[i].time - 1e-3);
}

// Where every dancer is at a phase: standing in a formation, or partway along their path between two (a planned path
// from paths.ts if there is one, otherwise a straight line). A dancer entering or leaving walks from or to the nearer
// wing.
export function shownAt(dancers: Dancer[], timed: TimedFormation[], phase: Phase, plans?: Map<number, Plan>, size: StageSize = DEFAULT_SIZE): Map<string, Shown> {
  const shown = new Map<string, Shown>();
  dancers.forEach((dancer, i) => {
    const parked = { ...parkedAt(i, dancers.length, size), color: dancer.color, onstage: false };
    if (phase.kind === "none") return shown.set(dancer.id, parked);
    if (phase.kind === "hold") {
      const spot = timed[phase.index].formation.spots[dancer.id];
      return shown.set(dancer.id, spot ? { x: spot.x, y: spot.y, color: spot.color ?? dancer.color, onstage: isOnstage(spot, size) } : parked);
    }
    const a = timed[phase.from].formation.spots[dancer.id];
    const b = timed[phase.to].formation.spots[dancer.id];
    if (!a && !b) return shown.set(dancer.id, parked);
    const leg = plans?.get(phase.to)?.legs.get(dancer.id) ?? { from: a ?? parked, to: b ?? parked, bow: 0, delay: 0, enters: !a, exits: !b };
    const at = legAt(leg, phase.progress);
    const half = phase.progress < 0.5;
    shown.set(dancer.id, { x: at.x, y: at.y, color: (half ? a?.color : b?.color) ?? b?.color ?? a?.color ?? dancer.color, onstage: isOnstage(at, size) });
  });
  return shown;
}

// Starting spots for dancers placed for the first time: centered rows, front to back.
export function arrangeRows(ids: string[], taken: Spot[] = [], size: StageSize = DEFAULT_SIZE): Record<string, Spot> {
  const spots: Record<string, Spot> = {};
  const free: Spot[] = [];
  for (let y = 2; y <= size.depth - 1; y += 2)
    for (let k = 0; k <= size.halfWidth - 1; k += 2) for (const x of k === 0 ? [0] : [-k, k]) free.push({ x, y });
  free.sort((p, q) => p.y - q.y || Math.abs(p.x) - Math.abs(q.x));
  const isTaken = (s: Spot) => taken.some((t) => isOnstage(t, size) && Math.hypot(t.x - s.x, t.y - s.y) < 1);
  let k = 0;
  for (const id of ids) {
    while (k < free.length && isTaken(free[k])) k++;
    spots[id] = free[k] ? { ...free[k] } : { x: 0, y: size.depth / 2 };
    k++;
  }
  return spots;
}

export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v * 100) / 100);

export function clampToStage(spot: Spot, size: StageSize = DEFAULT_SIZE): Spot {
  return { ...spot, x: clamp(spot.x, -size.halfWidth, size.halfWidth), y: clamp(spot.y, 0, size.depth) };
}

// Keep a spot where it belongs: on the stage, or (if it's past either side) inside that wing.
export function clampSpot(spot: Spot, size: StageSize = DEFAULT_SIZE): Spot {
  if (isOnstage(spot, size)) return clampToStage(spot, size);
  const side = Math.sign(spot.x);
  const x = clamp(Math.abs(spot.x), size.halfWidth + 0.5, size.halfWidth + WING_WIDTH - 0.45);
  return { ...spot, x: side * Math.round(x * 100) / 100, y: clamp(spot.y, 0, size.depth) };
}

// Where a dancer dropped at (x, y) ends up: snapped to the grid (step 0: no grid), on the stage or, past the stage's
// side, in that wing, which has the same grid.
export function dropSpot(x: number, y: number, step: number, size: StageSize = DEFAULT_SIZE): Spot {
  const sy = clamp(snap(y, step), 0, size.depth);
  if (Math.abs(x) <= size.halfWidth + 0.4) return clampToStage({ x: snap(x, step), y: sy }, size);
  const side = Math.sign(x);
  const near = size.halfWidth + 0.5;
  const far = size.halfWidth + WING_WIDTH - 0.45;
  let ax = clamp(snap(Math.abs(x), step), near, far);
  if (step > 0) {
    // stay on a grid line inside the wing
    const first = (Math.floor(size.halfWidth / step + 1e-6) + 1) * step;
    const last = Math.floor(far / step + 1e-6) * step;
    if (last >= first) ax = clamp(snap(Math.abs(x), step), first, last);
  }
  return { x: side * ax, y: sy };
}

// Move a formation's moment by whole counts (beats of its own song).
export function shiftByCounts(project: Project, formation: Formation, counts: number): Formation {
  const source = project.sources.find((s) => s.id === formation.sourceId);
  if (!source) return formation;
  return { ...formation, songTime: Math.max(0, formation.songTime + counts * beatLength(source)) };
}
