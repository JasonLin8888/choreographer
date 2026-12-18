import type { Project } from "./types";
import { uid } from "./util";

// What changed between two versions of a dance, in plain words ("moved Amy Chen and Ben Ortiz in ‘V’"), for the
// history of a shared dance. Each change also names the things it touched (by id), so a formation or note can show who
// last edited it. Comments aren't included: they carry their author already.

export interface Change {
  text: string;
  ids: string[];
}

type Part = Partial<Project>;

const quote = (text: string, max = 40) => `“${text.length > max ? `${text.slice(0, max - 1)}…` : text}”`;
const list = (names: string[]) => (names.length <= 2 ? names.join(" and ") : `${names.slice(0, 2).join(", ")} and ${names.length - 2} more`);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// Items that were added, removed, or changed, matched by id.
function compare<T extends { id: string }>(before: T[] = [], after: T[] = []) {
  const old = new Map(before.map((x) => [x.id, x]));
  const now = new Map(after.map((x) => [x.id, x]));
  return {
    added: after.filter((x) => !old.has(x.id)),
    removed: before.filter((x) => !now.has(x.id)),
    changed: after.filter((x) => old.has(x.id) && !same(old.get(x.id), x)).map((x) => [old.get(x.id)!, x] as const),
  };
}

export function describeChanges(before: Part, after: Part): Change[] {
  const out: Change[] = [];
  const add = (text: string, ids: string[] = []) => out.push({ text, ids });
  const dancerName = (id: string) => after.dancers?.find((d) => d.id === id)?.name ?? before.dancers?.find((d) => d.id === id)?.name ?? "a dancer";

  if (after.name !== undefined && before.name !== undefined && after.name !== before.name) add(`renamed the dance to ${quote(after.name)}`);

  // Music
  const songs = compare(before.sources, after.sources);
  for (const s of songs.added) add(`added the song ${quote(s.name)}`, [s.id]);
  for (const s of songs.removed) add(`removed the song ${quote(s.name)}`, [s.id]);
  for (const [a, b] of songs.changed) {
    if (a.bpm !== b.bpm || a.count1 !== b.count1) add(`changed the counts of ${quote(b.name)}`, [b.id]);
    else if (!same(a.lyrics, b.lyrics)) add(`changed the lyrics of ${quote(b.name)}`, [b.id]);
    else if (a.name !== b.name) add(`renamed the song ${quote(a.name)} to ${quote(b.name)}`, [b.id]);
  }
  const clips = compare(before.clips, after.clips);
  if (clips.added.length || clips.removed.length || clips.changed.length) {
    const ids = [...clips.added, ...clips.removed, ...clips.changed.map(([, b]) => b)].map((c) => c.id);
    const parts = [clips.added.length && `added ${clips.added.length}`, clips.removed.length && `removed ${clips.removed.length}`, clips.changed.length && `moved or trimmed ${clips.changed.length}`].filter(Boolean);
    add(`edited the music cut (${parts.join(", ")} part${ids.length > 1 ? "s" : ""})`, ids);
  }
  if (before.countsPerPhrase !== undefined && after.countsPerPhrase !== before.countsPerPhrase) add(`switched to ${after.countsPerPhrase}-counts`);
  if ((before.eq && !same(before.eq, after.eq)) || (before.masterGainDb !== undefined && before.masterGainDb !== after.masterGainDb)) add("changed the sound (EQ and volume)");

  // Notes
  const notes = compare(before.notes, after.notes);
  for (const n of notes.added) add(`added the note ${quote(n.text)}`, [n.id]);
  for (const n of notes.removed) add(`deleted the note ${quote(n.text)}`, [n.id]);
  for (const [a, b] of notes.changed) add(a.text !== b.text ? `edited the note ${quote(b.text)}` : `moved the note ${quote(b.text)}`, [b.id]);

  // Blocking
  const dancers = compare(before.dancers, after.dancers);
  if (dancers.added.length) add(`added ${list(dancers.added.map((d) => d.name || "a dancer"))} to the cast`, dancers.added.map((d) => d.id));
  if (dancers.removed.length) add(`removed ${list(dancers.removed.map((d) => d.name || "a dancer"))} from the cast`, dancers.removed.map((d) => d.id));
  for (const [a, b] of dancers.changed) add(a.name !== b.name ? `renamed ${a.name || "a dancer"} to ${b.name}` : `changed ${b.name}'s color`, [b.id]);
  const groups = compare(before.groups ?? [], after.groups ?? []);
  if (groups.added.length) add(`made the group${groups.added.length > 1 ? "s" : ""} ${list(groups.added.map((g) => quote(g.name)))}`, groups.added.map((g) => g.id));
  if (groups.removed.length) add(`deleted the group${groups.removed.length > 1 ? "s" : ""} ${list(groups.removed.map((g) => quote(g.name)))}`, groups.removed.map((g) => g.id));
  for (const [a, b] of groups.changed) add(a.name !== b.name ? `renamed the group ${quote(a.name)} to ${quote(b.name)}` : `changed who's in ${quote(b.name)}`, [b.id]);
  const formations = compare(before.formations, after.formations);
  for (const f of formations.added) add(`added the formation ${quote(f.name)}`, [f.id]);
  for (const f of formations.removed) add(`deleted the formation ${quote(f.name)}`, [f.id]);
  for (const [a, b] of formations.changed) {
    const moved = Object.keys({ ...a.spots, ...b.spots }).filter((id) => !same(a.spots[id], b.spots[id]));
    if (moved.length) add(`moved ${list(moved.map(dancerName))} in ${quote(b.name)}`, [b.id]);
    if (a.name !== b.name) add(`renamed the formation ${quote(a.name)} to ${quote(b.name)}`, [b.id]);
    if (a.songTime !== b.songTime || a.sourceId !== b.sourceId) add(`moved ${quote(b.name)} to a different count`, [b.id]);
    if (a.transition !== b.transition) add(`changed the transition into ${quote(b.name)}`, [b.id]);
  }

  // Videos
  const takes = compare(before.takes, after.takes);
  for (const t of takes.added) add(`added the video ${quote(t.name)}`, [t.id]);
  for (const t of takes.removed) add(`removed the video ${quote(t.name)}`, [t.id]);
  for (const [a, b] of takes.changed) {
    if (a.start !== b.start || a.synced !== b.synced) add(`lined up ${quote(b.name)} with the music`, [b.id]);
    else if (a.name !== b.name) add(`renamed the video ${quote(a.name)} to ${quote(b.name)}`, [b.id]);
    else if (a.driveId !== b.driveId && b.driveId) add(`saved ${quote(b.name)} to Drive`, [b.id]);
  }

  // Final edit
  if (before.edit !== undefined && after.edit !== undefined && !same(before.edit, after.edit)) {
    if (!before.edit) add("started the final edit");
    else if (!after.edit) add("cleared the final edit");
    else if (!same(before.edit.look, after.edit.look)) add("changed the final video's look");
    else if (before.edit.sound !== after.edit.sound) add(`switched the final video to ${after.edit.sound === "music" ? "the clean music" : "the video's own sound"}`);
    else add("trimmed the final video");
  }

  if (before.drive !== undefined && after.drive?.folderId !== before.drive?.folderId) add(after.drive ? `linked the Drive folder ${quote(after.drive.folderName)}` : "unlinked the Drive folder");
  return out;
}

// Formations as they were before an edit (by id, as JSON), for the ones it changed or deleted, so an earlier version
// can be brought back from the history.
export function formationsBefore(before: Part, after: Part): Record<string, string> {
  const out: Record<string, string> = {};
  const { removed, changed } = compare(before.formations, after.formations);
  for (const f of removed) out[f.id] = JSON.stringify(f);
  for (const [a] of changed) out[a.id] = JSON.stringify(a);
  return out;
}

// Merge new changes into an entry's list: the same sentence again (dragging a dancer twice) isn't repeated.
export function mergeChanges(into: Change[], more: Change[]): Change[] {
  const out = [...into];
  for (const c of more) {
    const i = out.findIndex((x) => x.text === c.text);
    if (i >= 0) out[i] = { text: c.text, ids: [...new Set([...out[i].ids, ...c.ids])] };
    else out.push(c);
  }
  return out.slice(-40);
}

// One entry of a dance's history: who made some edits, when, and what they did.
export interface HistoryEntry {
  id: string;
  by: { email: string; name: string };
  at: number;
  changes: Change[];
  // Formations as they were before this entry's first change to each (id → JSON), to bring an earlier version back.
  before?: Record<string, string>;
}

const sorted = (value: unknown) =>
  JSON.stringify(value, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));

// Add edits to the history: they join the latest entry if it's the same person's from the last two minutes, else
// start a new one. `formations` is how they are now.
export function nextEntry(last: HistoryEntry | null, by: HistoryEntry["by"], changes: Change[], before: Record<string, string>, formations: Project["formations"] = []): HistoryEntry {
  const now = Date.now();
  // A formation put back as this entry saved it (restored, or dragged back) starts a new entry, so the version it
  // left is kept too.
  const saved = last?.before ?? {};
  const reverted = formations.some((f) => saved[f.id] && f.id in before && sorted(JSON.parse(saved[f.id])) === sorted(f));
  // A formation edited again in the same entry keeps its first "before": the entry's version is the one before it all.
  if (last && last.by.email === by.email && now - last.at < 2 * 60_000 && !reverted)
    return { ...last, at: now, changes: mergeChanges(last.changes, changes), before: { ...before, ...last.before } };
  return { id: uid("h_"), by, at: now, changes: mergeChanges([], changes), before };
}
