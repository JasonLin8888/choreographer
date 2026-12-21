import { useCallback, useState } from "react";
import { engine } from "../../lib/audio/engine";
import { beatAt } from "../../lib/blocking";
import { momentLabel, type Block } from "../../lib/script";
import { getMedia } from "../../lib/media";
import { useProject } from "../../lib/store";
import type { Take } from "../../lib/types";
import { formatTime } from "../../lib/util";
import { decodeVideoAudio, findOffset, trusted } from "../../lib/video";

// Lining a video up with the music cut, shared by Record and Rehearsal: by its sound (automatically after an upload),
// or by hand a count or a tenth of a second at a time.

export function useLineUp(setNotice: (notice: string | null) => void) {
  const [syncing, setSyncing] = useState<string | null>(null);
  const lineUp = useCallback(async (target: Take, blob?: Blob) => {
    const { commit } = useProject.getState();
    setSyncing(target.id);
    setNotice(null);
    try {
      const file = blob ?? (await getMedia(target));
      if (!file) throw new Error("missing");
      const project = useProject.getState().project!;
      const [video, cut] = await Promise.all([decodeVideoAudio(file, engine.context()), engine.render(project)]);
      const result = findOffset(video, cut);
      const { start } = result;
      if (!trusted(result)) {
        setNotice(`Couldn't find a clear match between ${target.name}'s sound and the music cut. Line it up by hand with the buttons.`);
      } else {
        commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === target.id ? { ...t, start, synced: "auto" } : t)) }));
        setNotice(`Lined up ${target.name} by its sound. Check a count 1 while watching; if it's a count off, use −1 count or +1 count.`);
      }
    } catch {
      setNotice(`Couldn't read ${target.name}'s sound to line it up. Line it up by hand with the buttons.`);
    } finally {
      setSyncing(null);
    }
  }, [setNotice]);
  return { syncing, lineUp };
}

const SYNCED = { recorded: "recorded with the music", auto: "lined up by sound", manual: "lined up by hand", unsynced: "not lined up yet" };

export function LineUpControls({ take, blocks, syncing, onLineUp }: { take: Take; blocks: Block[]; syncing: boolean; onLineUp?: () => void }) {
  const project = useProject((s) => s.project)!;
  const nudge = (delta: number) =>
    useProject.getState().commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, start: Math.round((t.start + delta) * 100) / 100, synced: "manual" } : t)) }));
  const beat = beatAt(project, Math.max(0, take.start));
  return (
    <>
      <p className="small">
        Starts at <strong>{momentLabel(blocks, project.countsPerPhrase, Math.max(0, take.start)) || formatTime(take.start)}</strong>
        <span className="muted"> ({syncing ? "lining up…" : SYNCED[take.synced]})</span>
      </p>
      <div className="row">
        <span className="muted small grow">Line up</span>
        <div className="nudge-pair" role="group" aria-label="Move by a count">
          <button className="btn btn-sm" onClick={() => nudge(-beat)} title="Move the video one count earlier against the music">−1 count</button>
          <button className="btn btn-sm" onClick={() => nudge(beat)} title="Move the video one count later against the music">+1 count</button>
        </div>
        <div className="nudge-pair" role="group" aria-label="Move by a tenth of a second">
          <button className="btn btn-sm" onClick={() => nudge(-0.1)} title="Move the video a tenth of a second earlier against the music">−0.1 s</button>
          <button className="btn btn-sm" onClick={() => nudge(0.1)} title="Move the video a tenth of a second later against the music">+0.1 s</button>
        </div>
      </div>
      {take.origin === "uploaded" && onLineUp && <button className="btn btn-sm" disabled={syncing} onClick={onLineUp}>Line up by sound again</button>}
    </>
  );
}
