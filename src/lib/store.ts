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
    const { project } = get();
    if (!project) return;
    set({ project: { ...fn(project), updatedAt: Date.now() } });
    scheduleSave();
  }

  return {
    project: null,
    past: [],
    future: [],
    saving: false,
    open: (project) => set({ project, past: [], future: [] }),
    close: () => set({ project: null, past: [], future: [] }),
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
