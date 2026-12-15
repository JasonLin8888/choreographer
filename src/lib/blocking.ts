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
export const HALF_WIDTH = 8;
export const DEPTH = 10;
export const WING = HALF_WIDTH + 1.4; // where dancers wait offstage
export const DANCER_RADIUS = 0.42;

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

const wingFor = (spot: Spot) => ({ x: spot.x < 0 ? -WING : WING, y: spot.y });

// How many counts a transition takes (an untimed one takes the whole gap since the last formation).
export function transitionCounts(project: Project, timed: TimedFormation[], i: number) {
  if (i === 0) return 0;
  return (timed[i].time - moveStart(project, timed, i)) / beatAt(project, timed[i].time - 1e-3);
}

// Where every dancer is at a phase: standing in a formation, or partway along their path between two (a planned path
// from paths.ts if there is one, otherwise a straight line). A dancer entering or leaving walks from or to the nearer
// wing.
export function shownAt(dancers: Dancer[], timed: TimedFormation[], phase: Phase, plans?: Map<number, Plan>): Map<string, Shown> {
  const shown = new Map<string, Shown>();
  const offstageY = (i: number) => DEPTH - 0.8 - (i % 10) * 0.95;
  dancers.forEach((dancer, i) => {
    const parked = { x: i < 10 || dancers.length <= 10 ? -WING : WING, y: offstageY(i < 10 ? i : i - 10), color: dancer.color, onstage: false };
    if (phase.kind === "none") return shown.set(dancer.id, parked);
    if (phase.kind === "hold") {
      const spot = timed[phase.index].formation.spots[dancer.id];
      return shown.set(dancer.id, spot ? { x: spot.x, y: spot.y, color: spot.color ?? dancer.color, onstage: true } : parked);
    }
    const a = timed[phase.from].formation.spots[dancer.id];
    const b = timed[phase.to].formation.spots[dancer.id];
    if (!a && !b) return shown.set(dancer.id, parked);
    const leg = plans?.get(phase.to)?.legs.get(dancer.id) ?? { from: a ?? wingFor(b!), to: b ?? wingFor(a!), bow: 0, delay: 0, enters: !a, exits: !b };
    const at = legAt(leg, phase.progress);
    const half = phase.progress < 0.5;
    shown.set(dancer.id, { x: at.x, y: at.y, color: (half ? a?.color : b?.color) ?? b?.color ?? a?.color ?? dancer.color, onstage: true });
  });
  return shown;
}

// Starting spots for dancers placed for the first time: centered rows, front to back.
export function arrangeRows(ids: string[], taken: Spot[] = []): Record<string, Spot> {
  const spots: Record<string, Spot> = {};
  const free: Spot[] = [];
  for (let y = 2; y <= DEPTH - 1; y += 2)
    for (let k = 0; k <= HALF_WIDTH - 1; k += 2) for (const x of k === 0 ? [0] : [-k, k]) free.push({ x, y });
  free.sort((p, q) => p.y - q.y || Math.abs(p.x) - Math.abs(q.x));
  const isTaken = (s: Spot) => taken.some((t) => Math.hypot(t.x - s.x, t.y - s.y) < 1);
  let k = 0;
  for (const id of ids) {
    while (k < free.length && isTaken(free[k])) k++;
    spots[id] = free[k] ? { ...free[k] } : { x: 0, y: DEPTH / 2 };
    k++;
  }
  return spots;
}

export const snap = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v * 100) / 100);

export function clampToStage(spot: Spot): Spot {
  return { ...spot, x: clamp(spot.x, -HALF_WIDTH, HALF_WIDTH), y: clamp(spot.y, 0, DEPTH) };
}
