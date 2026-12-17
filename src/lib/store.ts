import { create } from "zustand";
import { saveProject } from "./storage";
import type { Project } from "./types";

// The open project, with undo/redo. Every change is saved to the browser shortly after it's made.
//
// - update(fn): change the project without an undo step (for drags in progress, which call checkpoint() first).
// - commit(fn): change it as one undo step.

interface State {
  project: Project | null;
  past: Project[];
  future: Project[];
  saving: boolean;
  open: (project: Project) => void;
  close: () => void;
  checkpoint: () => void;
  update: (fn: (project: Project) => Project) => void;
  commit: (fn: (project: Project) => Project) => void;
  undo: () => void;
  redo: () => void;
  // In a shared dance someone who can't edit everything gets a guard: it keeps only the changes they may make (say,
  // their comments) from each change.
  guard: ((before: Project, after: Project) => Project) | null;
}

const HISTORY = 100;
let saveTimer: number | undefined;

export const useProject = create<State>((set, get) => {
  function scheduleSave() {
    set({ saving: true });
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(async () => {
      const { project } = get();
      if (project) await saveProject(project);
      set({ saving: false });
    }, 400);
  }

  function apply(fn: (project: Project) => Project) {
    const { project, guard } = get();
    if (!project) return;
    const next = fn(project);
    const kept = guard ? guard(project, next) : next;
    if (kept === project) return;
    set({ project: { ...kept, updatedAt: Date.now() } });
    scheduleSave();
  }

  return {
    project: null,
    past: [],
    future: [],
    saving: false,
    guard: null,
    open: (project) => set({ project, past: [], future: [] }),
    close: () => set({ project: null, past: [], future: [], guard: null }),
    checkpoint: () => {
      const { project, past } = get();
      if (project) set({ past: [...past.slice(-HISTORY + 1), project], future: [] });
    },
    update: apply,
    commit: (fn) => {
      get().checkpoint();
      apply(fn);
    },
    undo: () => {
      const { project, past, future } = get();
      const previous = past[past.length - 1];
      if (!project || !previous) return;
      set({ project: { ...previous, stage: project.stage }, past: past.slice(0, -1), future: [project, ...future] });
      scheduleSave();
    },
    redo: () => {
      const { project, past, future } = get();
      const next = future[0];
      if (!project || !next) return;
      set({ project: { ...next, stage: project.stage }, past: [...past, project], future: future.slice(1) });
      scheduleSave();
    },
  };
});
