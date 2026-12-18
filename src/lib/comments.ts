import type { Dancer, Group, Project } from "./types";

// Tagging dancers in rehearsal comments: "@Amy Chen arms higher". A tag is "@" plus a dancer's full name, so names
// with spaces work; longer names are matched first, so "@Amy Chen" isn't also read as "@Amy". Groups ("@Front line")
// and "@everyone" are tagged the same way: they're offered as tags alongside the dancers (see taggables).

export const EVERYONE = "everyone";
const GROUP_COLOR = "#9aa4b8";

// Everything that can be tagged, as dancer-like entries: the cast, then the groups, then "everyone".
export function taggables(project: Pick<Project, "dancers" | "groups">): Dancer[] {
  if (!project.dancers.length) return [];
  return [
    ...project.dancers,
    ...(project.groups ?? []).filter((g) => g.name.trim()).map((g) => ({ id: g.id, name: g.name, color: GROUP_COLOR })),
    { id: EVERYONE, name: "everyone", color: "#f2b84b" },
  ];
}

// Whether something tagged with these ids (dancers, groups, "everyone") is about this dancer.
export function isAbout(ids: string[], dancerId: string, groups: Group[] = []) {
  return ids.includes(dancerId) || ids.includes(EVERYONE) || groups.some((g) => ids.includes(g.id) && g.dancerIds.includes(dancerId));
}

// The dancers these tags reach (groups and "everyone" opened up).
export function reachedDancers(ids: string[], project: Pick<Project, "dancers" | "groups">): string[] {
  if (ids.includes(EVERYONE)) return project.dancers.map((d) => d.id);
  return project.dancers.filter((d) => isAbout(ids, d.id, project.groups)).map((d) => d.id);
}

export type Piece = { text: string; dancer?: Dancer };

const byLength = (dancers: Dancer[]) => [...dancers].filter((d) => d.name.trim()).sort((a, b) => b.name.length - a.name.length);

// The text cut into plain pieces and tags.
export function splitTags(text: string, dancers: Dancer[]): Piece[] {
  const sorted = byLength(dancers);
  const pieces: Piece[] = [];
  let plain = "";
  for (let i = 0; i < text.length; ) {
    if (text[i] === "@") {
      const rest = text.slice(i + 1).toLowerCase();
      const dancer = sorted.find((d) => {
        const name = d.name.trim().toLowerCase();
        return rest.startsWith(name) && !/[\p{L}\p{N}]/u.test(rest[name.length] ?? "");
      });
      if (dancer) {
        if (plain) pieces.push({ text: plain });
        plain = "";
        const length = dancer.name.trim().length + 1;
        pieces.push({ text: text.slice(i, i + length), dancer });
        i += length;
        continue;
      }
    }
    plain += text[i++];
  }
  if (plain) pieces.push({ text: plain });
  return pieces;
}

export function taggedIds(text: string, dancers: Dancer[]) {
  return [...new Set(splitTags(text, dancers).flatMap((p) => (p.dancer ? [p.dancer.id] : [])))];
}

// While typing: the "@…" just before the caret, if it could still become a dancer's name.
export function tagQuery(text: string, caret: number, dancers: Dancer[]) {
  const at = text.lastIndexOf("@", caret - 1);
  if (at < 0 || (at > 0 && /[\p{L}\p{N}]/u.test(text[at - 1]))) return null;
  const query = text.slice(at + 1, caret);
  if (query.includes("\n") || query.length > 40) return null;
  const q = query.toLowerCase();
  const matches = dancers.filter((d) => d.name.toLowerCase().startsWith(q) || d.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)));
  return matches.length ? { at, query, matches } : null;
}
