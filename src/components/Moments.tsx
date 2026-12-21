import { useEffect, useState } from "react";
import { create } from "zustand";
import { mapMusic, type EightInfo, type MusicIdea } from "../lib/musicMap";
import type { Project } from "../lib/types";
import "./moments.css";

// "Ideas from the music": small, quiet chips on the 8-counts where the music suggests something (a build for a
// ripple, a quiet stretch for a formation change, a word worth dancing). Found on this computer, no AI; see
// lib/musicMap.ts. Shown in Notes and on the formation bar in Blocking; one switch for both, remembered in this browser.

const KEY = "groovy-music-ideas";
export const useMusicIdeas = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: localStorage.getItem(KEY) !== "off",
  set: (on) => {
    localStorage.setItem(KEY, on ? "on" : "off");
    set({ on });
  },
}));

// The music map of the cut, worked out when the switch is on (null until it's ready).
export function useMusicMap(project: Project, on = true) {
  const [infos, setInfos] = useState<EightInfo[] | null>(null);
  useEffect(() => {
    if (!on) return;
    let live = true;
    mapMusic(project).then((r) => live && setInfos(r), () => live && setInfos(null));
    return () => {
      live = false;
    };
  }, [on, project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  return on ? infos : null;
}

export const MOMENTS_INFO = "Groovy listens to your cut on this computer (no AI): how loud and how busy each 8-count is, where the music builds, drops or goes quiet, where nobody is singing, and words in the lyrics worth dancing (water, a flower, spinning). It's comparing this cut with itself, so a quiet song still has its own peaks. These are only starting points: click a chip to read why.";

// The chips for one 8-count. Clicking one shows why, under the counts.
export function MomentChips({ info }: { info: EightInfo }) {
  const [open, setOpen] = useState<MusicIdea | null>(null);
  if (!info.ideas.length) return null;
  return (
    <div className="moments">
      <div className="moment-chips">
        {info.ideas.map((idea) => (
          <button key={idea.label} type="button" className={`moment-chip kind-${idea.kind}`} aria-expanded={open === idea} title={idea.why} onClick={() => setOpen(open === idea ? null : idea)}>
            {idea.label}
          </button>
        ))}
      </div>
      {open && <p className="moment-why">{open.why}</p>}
    </div>
  );
}
