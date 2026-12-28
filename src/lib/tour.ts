import { create } from "zustand";

// The tutorial: short tours of pop-ups, one tour per page, each pop-up pointing at the thing it explains. A page's
// tour starts by itself the first time the page is opened (unless the tutorial was closed with the ×), and the ? button
// in the header plays it again or restarts the whole tutorial. Remembered in this browser, not with the dance.

export type TourId = "home" | "music" | "cut" | "notes" | "record" | "demo" | "blocking" | "rehearsal" | "final";

export interface TourStep {
  // What the pop-up points at: a CSS selector, usually [data-tour="…"]. A step whose target isn't on screen is skipped,
  // so a tour can mention things that only show up sometimes (a selected clip, a lyric line).
  target: string;
  title: string;
  body: string;
  // Which side of the target the pop-up goes on; it flips if there isn't room. Default: below.
  side?: "top" | "bottom" | "left" | "right";
  // Run before the step is shown, e.g. to open the panel the step points into. Return nothing.
  before?: () => void;
}

interface TourState {
  seen: Partial<Record<TourId, true>>;
  off: boolean; // closed with the ×: no tour starts by itself until the tutorial is restarted
  active: { id: TourId; steps: TourStep[]; index: number } | null;
  start: (id: TourId, steps: TourStep[]) => void;
  go: (index: number) => void;
  finish: () => void; // the last step's "Got it": this page's tour is done
  close: () => void; // the ×: ends the whole tutorial
  restart: () => void; // everything unseen again, the tutorial on
}

const KEY = "groovy-tour";
const saved = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as { seen?: TourState["seen"]; off?: boolean };
  } catch {
    return {};
  }
})();
const persist = (s: Pick<TourState, "seen" | "off">) => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ seen: s.seen, off: s.off }));
  } catch {
    /* private mode: the tutorial just shows again next time */
  }
};

export const useTour = create<TourState>((set, get) => ({
  seen: saved.seen ?? {},
  off: saved.off ?? false,
  active: null,
  start: (id, steps) => set({ active: { id, steps, index: 0 } }),
  go: (index) => {
    const a = get().active;
    if (a) set({ active: { ...a, index } });
  },
  finish: () => {
    const a = get().active;
    const seen = a ? { ...get().seen, [a.id]: true as const } : get().seen;
    set({ active: null, seen });
    persist({ seen, off: get().off });
  },
  close: () => {
    const a = get().active;
    const seen = a ? { ...get().seen, [a.id]: true as const } : get().seen;
    set({ active: null, seen, off: true });
    persist({ seen, off: true });
  },
  restart: () => {
    set({ seen: {}, off: false, active: null });
    persist({ seen: {}, off: false });
  },
}));

// Where a pop-up goes next to its target, and where its arrow points (px from the pop-up's left or top edge).
export function placeBubble(target: DOMRect, size: { width: number; height: number }, side: NonNullable<TourStep["side"]>, gap = 12) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const fits = {
    bottom: target.bottom + gap + size.height <= vh - margin,
    top: target.top - gap - size.height >= margin,
    right: target.right + gap + size.width <= vw - margin,
    left: target.left - gap - size.width >= margin,
  };
  const opposite = { bottom: "top", top: "bottom", left: "right", right: "left" } as const;
  const order = [side, opposite[side], ...(["bottom", "top", "right", "left"] as const).filter((s) => s !== side && s !== opposite[side])];
  const chosen = order.find((s) => fits[s]) ?? side;
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;
  let left: number;
  let top: number;
  if (chosen === "bottom" || chosen === "top") {
    left = clamp(cx - size.width / 2, margin, vw - margin - size.width);
    top = chosen === "bottom" ? target.bottom + gap : target.top - gap - size.height;
    top = clamp(top, margin, vh - margin - size.height);
    return { left, top, side: chosen, arrow: clamp(cx - left, 16, size.width - 16) };
  }
  top = clamp(cy - size.height / 2, margin, vh - margin - size.height);
  left = chosen === "right" ? target.right + gap : target.left - gap - size.width;
  left = clamp(left, margin, vw - margin - size.width);
  return { left, top, side: chosen, arrow: clamp(cy - top, 16, size.height - 16) };
}
