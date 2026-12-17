import { createStore, del, get, set } from "idb-keyval";
import { create } from "zustand";
import { getAuthor } from "./author";
import { describeChanges, formationsBefore, nextEntry, type HistoryEntry } from "./changes";
import { useSync } from "./cloud";
import { useProject } from "./store";
import type { Project } from "./types";

// The history of a dance that isn't shared, kept in this browser apart from the dance itself (so undo doesn't take it
// back). It has the same entries as a shared dance's history, so earlier versions of a formation can be brought back
// either way. Once a dance is shared, its shared history takes over.

const histories = createStore("choreographer-history", "history");
const KEEP = 300;
const WAIT = 1000; // edits are noted a moment after they stop, like a shared dance's

export const useLocalHistory = create<{ id: string | null; entries: HistoryEntry[] }>(() => ({ id: null, entries: [] }));

// What the history compares: the dance without what changes on its own (the stage open, save times, comments).
function content(p: Project): Partial<Project> {
  const { stage: _stage, updatedAt: _updatedAt, share: _share, comments: _comments, ...rest } = p;
  return rest;
}

let stop: (() => void) | null = null;
let generation = 0;

export async function startLocalHistory(id: string) {
  stopLocalHistory();
  const mine = ++generation;
  const entries = ((await get<HistoryEntry[]>(id, histories)) ?? []).slice(0, KEEP);
  if (mine !== generation) return; // stopped (or another dance opened) meanwhile
  useLocalHistory.setState({ id, entries });
  let base = useProject.getState().project;
  let timer: number | undefined;

  const note = () => {
    const p = useProject.getState().project;
    if (!p || p.id !== id || !base || p === base) return;
    const before = base;
    base = p;
    if (p.share) return; // a shared dance has its own history
    const changes = describeChanges(content(before), content(p));
    if (!changes.length) return;
    const list = useLocalHistory.getState().entries;
    const last = list[0] ?? null;
    const entry = nextEntry(last, { email: "", name: getAuthor().trim() || "You" }, changes, formationsBefore(before, p), p.formations);
    const next = [entry, ...(last && entry.id === last.id ? list.slice(1) : list)].slice(0, KEEP);
    useLocalHistory.setState({ entries: next });
    void set(id, next, histories);
  };
  const unsubscribe = useProject.subscribe((s, prev) => {
    if (s.project === prev.project) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(note, WAIT);
  });
  stop = () => {
    window.clearTimeout(timer);
    note();
    unsubscribe();
    useLocalHistory.setState({ id: null, entries: [] });
  };
}

export function stopLocalHistory() {
  generation++;
  stop?.();
  stop = null;
}

export const deleteLocalHistory = (id: string) => del(id, histories);

// The history to show for the open dance: the shared one if it's shared, else this browser's.
export function useHistory(): HistoryEntry[] {
  const project = useProject((s) => s.project);
  const shared = useSync((s) => s.history);
  const local = useLocalHistory((s) => (s.id === project?.id ? s.entries : null));
  return project?.share ? shared : (local ?? []);
}
