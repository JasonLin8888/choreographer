import { HALF_WIDTH, WING } from "./blocking";
import type { Dancer, Formation, Spot } from "./types";

// Planning how dancers get from one formation to the next.
//
// 1. Who goes where: given the spots in the next formation, find the assignment of dancers to spots with the least
//    walking (the Hungarian algorithm on squared distances, which also keeps straight paths from crossing).
// 2. Paths: every dancer first gets a straight line. Then, longest moves first, each dancer tries a few variations,
//    a curve to one side or the other and/or starting a little later (and moving a little faster), and takes the
//    simplest one that keeps them clear of everyone already planned.
// 3. Checks: pairs who still come too close, and dancers who'd have to cover a lot of stage per count.
//
// This all runs in the browser in a few milliseconds; no download or server needed.

export interface Point {
  x: number;
  y: number;
}

// A dancer's path through one transition: a curve from `from` to `to`, bowed sideways by `bow` stage units, starting
// `delay` of the way into the transition.
export interface Leg {
  from: Point;
  to: Point;
  bow: number;
  delay: number;
  enters: boolean;
  exits: boolean;
}

export type Warning =
  | { kind: "close"; ids: [string, string]; distance: number; progress: number }
  | { kind: "fast"; id: string; distance: number; counts: number };

export interface Plan {
  legs: Map<string, Leg>;
  warnings: Warning[];
}

export const CLEAR = 0.95; // centers closer than this (stage units) count as a near miss while planning
export const TOO_CLOSE = 0.8; // and closer than this is flagged: the dancers would bump
export const FAST = 1.5; // stage units per count beyond which a move is flagged as rushed

const SAMPLES = 36;
const ease = (t: number) => t * t * (3 - 2 * t);
// halfWidth: the stage's half width (Blocking's stage size); dancers come in from and leave to the wing beside it.
const wingFor = (spot: Point, halfWidth = HALF_WIDTH) => {
  const wing = halfWidth + (WING - HALF_WIDTH);
  return { x: spot.x < 0 ? -wing : wing, y: spot.y };
};

export function legAt(leg: Leg, progress: number): Point {
  const u = leg.delay >= 1 ? 1 : Math.min(1, Math.max(0, (progress - leg.delay) / (1 - leg.delay)));
  const t = ease(u);
  const { from, to, bow } = leg;
  if (!bow) return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
  const c = control(leg);
  const s = 1 - t;
  return { x: s * s * from.x + 2 * s * t * c.x + t * t * to.x, y: s * s * from.y + 2 * s * t * c.y + t * t * to.y };
}

// The curve's control point: the midpoint, pushed sideways.
export function control(leg: Leg): Point {
  const dx = leg.to.x - leg.from.x;
  const dy = leg.to.y - leg.from.y;
  const length = Math.hypot(dx, dy) || 1;
  return { x: (leg.from.x + leg.to.x) / 2 - (dy / length) * leg.bow * 2, y: (leg.from.y + leg.to.y) / 2 + (dx / length) * leg.bow * 2 };
}

export function legLength(leg: Leg) {
  let total = 0;
  let prev = leg.from;
  for (let i = 1; i <= 16; i++) {
    const p = legAt({ ...leg, delay: 0 }, i / 16);
    total += Math.hypot(p.x - prev.x, p.y - prev.y);
    prev = p;
  }
  return total;
}

const onStage = (p: Point, halfWidth = HALF_WIDTH) => Math.abs(p.x) <= halfWidth + 0.3;

function samples(leg: Leg) {
  const points: Point[] = [];
  for (let i = 0; i <= SAMPLES; i++) points.push(legAt(leg, i / SAMPLES));
  return points;
}

// The closest two paths come (only counting moments when both dancers are on stage), and when.
function closestOnStage(a: Point[], b: Point[], halfWidth = HALF_WIDTH) {
  let best = Infinity;
  let at = 0;
  for (let i = 0; i <= SAMPLES; i++) {
    if (!onStage(a[i], halfWidth) || !onStage(b[i], halfWidth)) continue;
    const d = Math.hypot(a[i].x - b[i].x, a[i].y - b[i].y);
    if (d < best) [best, at] = [d, i / SAMPLES];
  }
  return { distance: best, progress: at };
}

const BOWS = [0, 0.6, -0.6, 1, -1, 1.5, -1.5, 2.2, -2.2];
const DELAYS = [0, 0.15, 0.3, 0.45];

export function planTransition(dancers: Dancer[], a: Formation, b: Formation, counts: number, planned = true, halfWidth = HALF_WIDTH): Plan {
  const closest = (p: Point[], q: Point[]) => closestOnStage(p, q, halfWidth);
  const base: { id: string; leg: Leg }[] = [];
  for (const d of dancers) {
    const p = a.spots[d.id];
    const q = b.spots[d.id];
    if (!p && !q) continue;
    const from = p ? { x: p.x, y: p.y } : wingFor(q!, halfWidth);
    const to = q ? { x: q.x, y: q.y } : wingFor(p!, halfWidth);
    base.push({ id: d.id, leg: { from, to, bow: 0, delay: 0, enters: !p, exits: !q } });
  }
  // Dancers who stay put are planned first (they're obstacles), then the longest moves.
  base.sort((x, y) => Math.hypot(y.leg.to.x - y.leg.from.x, y.leg.to.y - y.leg.from.y) - Math.hypot(x.leg.to.x - x.leg.from.x, x.leg.to.y - x.leg.from.y));
  base.sort((x, y) => Number(Math.hypot(x.leg.to.x - x.leg.from.x, x.leg.to.y - x.leg.from.y) > 0.05) - Number(Math.hypot(y.leg.to.x - y.leg.from.x, y.leg.to.y - y.leg.from.y) > 0.05));

  const legs = new Map<string, Leg>();
  const done: { id: string; points: Point[] }[] = [];
  const moves = (leg: Leg) => Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y) > 0.05;

  // The simplest variation of a dancer's path that stays clear of the others' paths.
  const choose = (leg: Leg, others: Point[][]) => {
    let best = { leg, points: samples(leg), score: -Infinity };
    for (const delay of DELAYS)
      for (const bow of BOWS) {
        const candidate = { ...leg, bow, delay };
        const points = samples(candidate);
        let clearance = Infinity;
        for (const o of others) clearance = Math.min(clearance, closest(points, o).distance);
        const score = (clearance >= CLEAR ? 100 : clearance * 10) - Math.abs(bow) * 1.5 - delay * 4;
        if (score > best.score) best = { leg: candidate, points, score };
        if (clearance >= CLEAR && bow === 0 && delay === 0) return best;
      }
    return best;
  };

  for (const { id, leg } of base) {
    const pick = planned && moves(leg) ? choose(leg, done.map((d) => d.points)) : { leg, points: samples(leg) };
    legs.set(id, pick.leg);
    done.push({ id, points: pick.points });
  }

  // Repair: anyone still too close to someone gets re-planned against everyone else, a few rounds.
  for (let round = 0; planned && round < 4; round++) {
    let changed = false;
    for (let i = 0; i < done.length; i++) {
      const leg = { ...legs.get(done[i].id)!, bow: 0, delay: 0 };
      if (!moves(leg)) continue;
      const others = done.filter((_, j) => j !== i).map((d) => d.points);
      const clash = others.some((o) => closest(done[i].points, o).distance < CLEAR);
      if (!clash) continue;
      const pick = choose(leg, others);
      const before = Math.min(...others.map((o) => closest(done[i].points, o).distance));
      const after = Math.min(...others.map((o) => closest(pick.points, o).distance));
      if (after > before + 1e-3) {
        legs.set(done[i].id, pick.leg);
        done[i] = { id: done[i].id, points: pick.points };
        changed = true;
      }
    }
    if (!changed) break;
  }

  const warnings: Warning[] = [];
  for (let i = 0; i < done.length; i++)
    for (let j = i + 1; j < done.length; j++) {
      const { distance, progress } = closest(done[i].points, done[j].points);
      if (distance < TOO_CLOSE) warnings.push({ kind: "close", ids: [done[i].id, done[j].id], distance, progress });
    }
  for (const [id, leg] of legs) {
    if (leg.enters || leg.exits) continue;
    const distance = legLength(leg);
    const time = counts * (1 - leg.delay);
    if (counts > 0 && distance / time > FAST) warnings.push({ kind: "fast", id, distance, counts: time });
  }
  return { legs, warnings };
}

// Who should stand in which of a formation's spots for the least walking from the formation before. Only the given
// dancers swap spots; each keeps their own color in the formation.
export function leastWalking(ids: string[], before: Formation, after: Formation): Record<string, Spot> {
  const who = ids.filter((id) => before.spots[id] && after.spots[id]);
  const places = who.map((id) => after.spots[id]);
  const cost = who.map((id) => places.map((p) => (before.spots[id].x - p.x) ** 2 + (before.spots[id].y - p.y) ** 2));
  const assignment = hungarian(cost);
  const result: Record<string, Spot> = {};
  who.forEach((id, i) => {
    const p = places[assignment[i]];
    result[id] = { x: p.x, y: p.y, color: after.spots[id].color };
  });
  return result;
}

export function walking(ids: string[], before: Formation, spots: Record<string, Spot>) {
  return ids.reduce((sum, id) => (before.spots[id] && spots[id] ? sum + Math.hypot(before.spots[id].x - spots[id].x, before.spots[id].y - spots[id].y) : sum), 0);
}

// The Hungarian algorithm (Kuhn–Munkres) for a square cost matrix: row i is given column result[i], minimizing the
// total cost. O(n³), instant for a cast of 35.
export function hungarian(cost: number[][]): number[] {
  const n = cost.length;
  if (!n) return [];
  const INF = Infinity;
  const u = new Array(n + 1).fill(0);
  const v = new Array(n + 1).fill(0);
  const p = new Array(n + 1).fill(0); // p[j]: row matched to column j (1-based)
  const way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(INF);
    const used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) [minv[j], way[j]] = [cur, j0];
        if (minv[j] < delta) [delta, j1] = [minv[j], j];
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) [u[p[j]], v[j]] = [u[p[j]] + delta, v[j] - delta];
        else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const result = new Array(n).fill(0);
  for (let j = 1; j <= n; j++) result[p[j] - 1] = j - 1;
  return result;
}

// An SVG path for drawing a leg on the stage (y flipped: the stage is drawn with the front at the bottom).
export function legPath(leg: Leg, depth: number) {
  const f = (p: Point) => `${p.x.toFixed(3)} ${(depth - p.y).toFixed(3)}`;
  return leg.bow ? `M${f(leg.from)} Q${f(control(leg))} ${f(leg.to)}` : `M${f(leg.from)} L${f(leg.to)}`;
}
