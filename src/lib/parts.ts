import { beatLength, countNumber } from "./counts";
import { blockAt, inPlan, occurrences, type Block } from "./script";
import type { Dancer, Group, Note, Part, Project, Ripple } from "./types";

// Parts: several pieces of choreography in the same 8-count. A note can be for everyone (no part), a group, or chosen
// dancers; Notes shows the notes of an 8-count in lanes by part, Blocking colors the dancers by the part they're doing,
// and Record shows each dancer their own part. Ripples (canons) pass one move down a line of dancers.

type Cast = Pick<Project, "dancers" | "groups">;

// Colors for groups, apart from the dancers' own colors as much as possible.
const GROUP_COLORS = ["#4fd1d9", "#c48cff", "#ff9f5a", "#5fd39a", "#f78fc8", "#7ab8ff", "#b5d45a", "#ff6b9a"];
export const EVERYONE_COLOR = "#f2b84b";
export const RIPPLE_COLOR = "#ff8a8a";

export const groupColor = (cast: Cast, groupId: string) => {
  const i = (cast.groups ?? []).findIndex((g) => g.id === groupId);
  return GROUP_COLORS[(i < 0 ? 0 : i) % GROUP_COLORS.length];
};

// A note's part with dancers and groups that no longer exist left out; null means everyone.
export function partOf(note: Pick<Note, "part">, cast: Cast): Part | null {
  const part = note.part;
  if (!part) return null;
  const groupIds = part.groupIds.filter((id) => (cast.groups ?? []).some((g) => g.id === id));
  const dancerIds = part.dancerIds.filter((id) => cast.dancers.some((d) => d.id === id));
  return groupIds.length || dancerIds.length ? { groupIds, dancerIds } : null;
}

export const partKey = (part: Part | null) => (part ? [...part.groupIds].sort().join(",") + "|" + [...part.dancerIds].sort().join(",") : "");

const names = (list: string[]) => (list.length <= 2 ? list.join(" & ") : `${list.slice(0, -1).join(", ")} & ${list[list.length - 1]}`);

// "Everyone", "Front line", "Ana & Cal", "Front line + Ana".
export function partLabel(part: Part | null, cast: Cast) {
  if (!part) return "Everyone";
  const groups = part.groupIds.map((id) => cast.groups?.find((g) => g.id === id)?.name.trim() || "Group");
  const dancers = part.dancerIds.map((id) => cast.dancers.find((d) => d.id === id)?.name.trim() || "?");
  return [groups.join(" + "), names(dancers)].filter(Boolean).join(" + ");
}

export function partColor(part: Part | null, cast: Cast) {
  if (!part) return EVERYONE_COLOR;
  if (part.groupIds.length) return groupColor(cast, part.groupIds[0]);
  if (part.dancerIds.length === 1) return cast.dancers.find((d) => d.id === part.dancerIds[0])?.color ?? EVERYONE_COLOR;
  let hash = 0;
  for (const ch of partKey(part)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return GROUP_COLORS[hash % GROUP_COLORS.length];
}

// The dancers a part reaches (groups opened up). Everyone for no part.
export function partDancers(part: Part | null, cast: Cast): string[] {
  if (!part) return cast.dancers.map((d) => d.id);
  const ids = new Set(part.dancerIds);
  for (const g of cast.groups ?? []) if (part.groupIds.includes(g.id)) g.dancerIds.forEach((id) => ids.add(id));
  return cast.dancers.filter((d) => ids.has(d.id)).map((d) => d.id);
}

export const partHas = (part: Part | null, dancerId: string, cast: Cast) => !part || partDancers(part, cast).includes(dancerId);

// Lanes for the notes of one 8-count: everyone first, then groups in the cast's order, then sets of dancers.
export interface Lane<T> {
  key: string;
  part: Part | null;
  label: string;
  color: string;
  items: T[];
}

export function lanes<T>(items: T[], noteOf: (item: T) => Note, cast: Cast): Lane<T>[] {
  const map = new Map<string, Lane<T>>();
  for (const item of items) {
    const part = partOf(noteOf(item), cast);
    const key = partKey(part);
    if (!map.has(key)) map.set(key, { key, part, label: partLabel(part, cast), color: partColor(part, cast), items: [] });
    map.get(key)!.items.push(item);
  }
  const rank = (lane: Lane<T>) => {
    if (!lane.part) return -1;
    const g = (cast.groups ?? []).findIndex((x) => lane.part!.groupIds.includes(x.id));
    if (g >= 0) return g;
    const d = cast.dancers.findIndex((x) => lane.part!.dancerIds.includes(x.id));
    return 1000 + d;
  };
  return [...map.values()].sort((a, b) => rank(a) - rank(b));
}

// ---- ripples ----

export const GAPS: { beats: number; label: string }[] = [
  { beats: 0.5, label: "½ count (&)" },
  { beats: 1, label: "1 count" },
  { beats: 2, label: "2 counts" },
];

// When each dancer in a ripple starts, in the song's own seconds.
export function rippleStarts(ripple: Ripple, project: Pick<Project, "sources" | "dancers">) {
  const source = project.sources.find((s) => s.id === ripple.sourceId);
  const beat = source ? beatLength(source) : 0.5;
  const ids = ripple.dancerIds.filter((id) => project.dancers.some((d) => d.id === id));
  return ids.map((dancerId, i) => ({ dancerId, songTime: ripple.songTime + i * ripple.gapBeats * beat }));
}

// "1", "1&", "5": the count a song moment falls on (rounded to the nearest half count).
export function countLabel(project: Pick<Project, "sources" | "countsPerPhrase">, sourceId: string, songTime: number) {
  const source = project.sources.find((s) => s.id === sourceId);
  if (!source) return "";
  const halves = Math.round(((songTime - source.count1) / beatLength(source)) * 2);
  const index = Math.floor(halves / 2);
  return `${countNumber(index, project.countsPerPhrase)}${halves % 2 ? "&" : ""}`;
}

// Who goes on which count: [{ dancer, count: "1" }, …].
export function rippleCounts(ripple: Ripple, project: Pick<Project, "sources" | "dancers" | "countsPerPhrase">) {
  return rippleStarts(ripple, project).map((s) => ({ dancer: project.dancers.find((d) => d.id === s.dancerId)!, count: countLabel(project, ripple.sourceId, s.songTime) }));
}

// "Ana 1, Cal 2, Eve 3"
export const rippleSummary = (ripple: Ripple, project: Pick<Project, "sources" | "dancers" | "countsPerPhrase">) =>
  rippleCounts(ripple, project).map((c) => `${c.dancer.name.trim() || "?"} ${c.count}`).join(", ");

export interface PlacedRipple {
  ripple: Ripple;
  time: number;
  blockKey: string;
  repeat: boolean;
}

// Where each ripple shows in Notes (like placeNotes); ripples on music no longer in the cut are kept aside.
export function placeRipples(project: Project, blocks: Block[]) {
  const placed: PlacedRipple[] = [];
  const outside: Ripple[] = [];
  for (const ripple of project.ripples ?? []) {
    const times = occurrences(project, ripple.sourceId, ripple.songTime);
    if (!times.length) outside.push(ripple);
    times.forEach((time, i) => {
      const block = blockAt(blocks, time);
      if (block) placed.push({ ripple, time, blockKey: block.key, repeat: i > 0 });
    });
  }
  placed.sort((a, b) => a.time - b.time);
  return { placed, outside };
}

// ---- ordering dancers for a ripple ----

export type RippleOrder = "left" | "right" | "front" | "back" | "center" | "group";

export const ORDERS: { id: RippleOrder; label: string }[] = [
  { id: "left", label: "Left to right" },
  { id: "right", label: "Right to left" },
  { id: "front", label: "Front to back" },
  { id: "back", label: "Back to front" },
  { id: "center", label: "Center out" },
  { id: "group", label: "By group" },
];

// The dancers in an order, from where they stand (x from center, the audience's left negative; y from the front).
// Left and right are the audience's. Dancers offstage go last.
export function orderDancers(order: RippleOrder, ids: string[], at: Map<string, { x: number; y: number; onstage: boolean }>, cast: Cast & { dancers: Dancer[] }, groups: Group[] = cast.groups ?? []) {
  const pos = (id: string) => at.get(id) ?? { x: 0, y: 0, onstage: false };
  const castIndex = (id: string) => cast.dancers.findIndex((d) => d.id === id);
  const key = (id: string): number[] => {
    const p = pos(id);
    switch (order) {
      case "left": return [p.x, p.y];
      case "right": return [-p.x, p.y];
      case "front": return [p.y, p.x];
      case "back": return [-p.y, p.x];
      case "center": return [Math.round(Math.abs(p.x) * 4) / 4, p.y, p.x];
      case "group": {
        const g = groups.findIndex((x) => x.dancerIds.includes(id));
        return [g < 0 ? groups.length : g, p.x];
      }
    }
  };
  return [...ids].sort((a, b) => {
    const off = Number(!pos(a).onstage) - Number(!pos(b).onstage);
    if (off) return off;
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (Math.abs(ka[i] - kb[i]) > 1e-6) return ka[i] - kb[i];
    return castIndex(a) - castIndex(b);
  });
}

// ---- on the stage (Blocking) ----

// A part note in play: from its moment to the end of its 8-count (or the part's next note, if that comes sooner).
export interface PartSpan {
  start: number;
  end: number;
  dancerIds: string[];
  color: string;
  label: string;
  text: string;
}

export function partSpans(project: Project, blocks: Block[]): PartSpan[] {
  const spans: (PartSpan & { key: string })[] = [];
  for (const note of project.notes) {
    if (note.on !== "count" || !inPlan(note)) continue;
    const part = partOf(note, project);
    if (!part) continue;
    for (const time of occurrences(project, note.sourceId, note.songTime)) {
      const block = blockAt(blocks, time);
      if (!block) continue;
      spans.push({ key: partKey(part), start: time, end: block.end, dancerIds: partDancers(part, project), color: partColor(part, project), label: partLabel(part, project), text: note.text });
    }
  }
  spans.sort((a, b) => a.start - b.start);
  spans.forEach((s, i) => {
    const next = spans.slice(i + 1).find((x) => x.key === s.key);
    if (next && next.start < s.end) s.end = next.start;
  });
  return spans;
}

// Each dancer's start in every ripple, in timeline seconds, with the beat length there (for the pulse).
export interface RippleHit {
  dancerId: string;
  time: number;
  beat: number;
}

export function rippleHits(project: Project): RippleHit[] {
  const hits: RippleHit[] = [];
  for (const ripple of project.ripples ?? []) {
    const source = project.sources.find((s) => s.id === ripple.sourceId);
    const beat = source ? beatLength(source) : 0.5;
    for (const time of occurrences(project, ripple.sourceId, ripple.songTime))
      rippleStarts(ripple, project).forEach((s, i) => hits.push({ dancerId: s.dancerId, time: time + i * ripple.gapBeats * beat, beat }));
  }
  return hits;
}

// The part color of each dancer at a moment (the latest part note in play that has them).
export function tintsAt(spans: PartSpan[], time: number) {
  const tints = new Map<string, string>();
  for (const s of spans) if (time >= s.start - 0.03 && time < s.end) s.dancerIds.forEach((id) => tints.set(id, s.color));
  return tints;
}

// How far through their ripple pulse each dancer is (0 just started, to 1 gone), for dancers starting about now.
export function pulsesAt(hits: RippleHit[], time: number) {
  const pulses = new Map<string, number>();
  for (const h of hits) {
    const p = (time - h.time + 0.03) / (h.beat * 1.5);
    if (p >= 0 && p <= 1) pulses.set(h.dancerId, Math.min(pulses.get(h.dancerId) ?? 1, p));
  }
  return pulses;
}
