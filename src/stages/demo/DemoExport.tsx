import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { canExportDemo, renderDemo } from "../../lib/demoExport";
import { saveFolderName, saveToDrive } from "../../lib/driveSync";
import { useGoogle } from "../../lib/google/auth";
import type { Demo, DemoItem, Project } from "../../lib/types";
import { viewTracks, type DemoView } from "../../lib/demo";

// Export the demo as an MP4: as laid out (the split screen), or one track only (a single-angle version), to download
// or save to the dance's Drive folder. Several versions of one demo can be exported this way.

type State =
  | { kind: "idle" }
  | { kind: "working"; stage: string; fraction: number }
  | { kind: "done"; blob: Blob; url: string; name: string }
  | { kind: "failed"; message: string };

const STAGES: Record<string, string> = { videos: "Opening the videos…", frames: "Drawing the frames…", sound: "Mixing the sound…", finishing: "Putting it together…" };

export function DemoExport({ project, demo, length, view, views, cut, aspect }: { project: Project; demo: Demo; length: number; view: DemoView; views: { view: DemoView; label: string }[]; cut: AudioBuffer | null; aspect: (item: DemoItem) => number }) {
  const [open, setOpen] = useState(false);
  const [version, setVersion] = useState<DemoView>(view);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [drive, setDrive] = useState<string | null>(null);
  const cancelled = useRef(false);
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  useEffect(() => setVersion(view), [view, open]);
  useEffect(() => () => { if (state.kind === "done") URL.revokeObjectURL(state.url); }, [state]);

  async function start() {
    cancelled.current = false;
    setDrive(null);
    setState({ kind: "working", stage: STAGES.videos, fraction: 0 });
    try {
      const blob = await renderDemo({
        project, demo, length, only: viewTracks(demo, version), cut, aspect,
        onStage: (s) => setState((x) => ({ kind: "working", stage: STAGES[s], fraction: x.kind === "working" ? x.fraction : 0 })),
        onProgress: (fraction) => setState((x) => (x.kind === "working" ? { ...x, fraction } : x)),
        isCancelled: () => cancelled.current,
      });
      if (!blob) return setState({ kind: "idle" });
      const label = views.find((v) => v.view === version)?.label;
      const name = `${project.name} - ${demo.name}${version !== null && label ? ` (${label})` : ""}.mp4`;
      setState({ kind: "done", blob, url: URL.createObjectURL(blob), name });
    } catch (e) {
      setState({ kind: "failed", message: e instanceof Error ? e.message : String(e) });
    }
  }
  async function toDrive() {
    if (state.kind !== "done") return;
    setDrive("Saving to Drive…");
    try {
      await saveToDrive(state.blob, state.name, "demo", (f) => setDrive(`Saving to Drive… ${Math.round(f * 100)}%`));
      setDrive(`Saved to ${saveFolderName("demo")}.`);
    } catch (e) {
      setDrive(`Couldn't save to Drive: ${e instanceof Error ? e.message : e}`);
    }
  }

  if (!canExportDemo()) return <span className="muted small">Exporting needs Chrome or Edge.</span>;
  return (
    <span className="demo-export" data-tour="demo-export">
      <button className="btn btn-sm btn-primary" disabled={!demo.items.length} onClick={() => setOpen(!open)}><Icon name="download" size={14} /> Export</button>
      {open && (
        <div className="demo-export-panel" role="dialog" aria-label="Export the demo">
          <div className="row-tight">
            <strong className="grow">Export {demo.name}</strong>
            <button className="icon-btn" aria-label="Close" onClick={() => { cancelled.current = true; setOpen(false); }}><Icon name="x" size={14} /></button>
          </div>
          {state.kind !== "working" && (
            <>
              <div className="seg" role="group" aria-label="Version">
                <span className="seg-label">Version</span>
                <button aria-pressed={version === null} onClick={() => setVersion(null)}>As laid out</button>
                {views.filter((v) => v.view !== null).map((v) => <button key={v.view} aria-pressed={version === v.view} onClick={() => setVersion(v.view)}>{v.label} only</button>)}
              </div>
              <p className="muted small">An MP4 ({demo.aspect}), exactly as the preview: layouts, which piece is in front, transitions, gaps and sound. It's made on this computer and takes a few minutes for a long demo.</p>
              <button className="btn btn-sm btn-primary" onClick={() => void start()}>{state.kind === "done" ? "Export again" : "Export"}</button>
            </>
          )}
          {state.kind === "working" && (
            <>
              <p className="small">{state.stage} {state.stage === STAGES.frames && `${Math.round(state.fraction * 100)}%`}</p>
              <div className="rh-progress-bar"><div style={{ width: `${(state.stage === STAGES.frames ? state.fraction : state.stage === STAGES.videos ? 0 : 1) * 100}%` }} /></div>
              <button className="btn btn-sm btn-ghost" onClick={() => (cancelled.current = true)}>Cancel</button>
            </>
          )}
          {state.kind === "done" && (
            <div className="row-tight">
              <a className="btn btn-sm" href={state.url} download={state.name}><Icon name="download" size={14} /> Download</a>
              {signedIn && <button className="btn btn-sm" disabled={drive?.startsWith("Saving") ?? false} onClick={() => void toDrive()}><Icon name="drive" size={14} /> Save to Drive</button>}
            </div>
          )}
          {drive && <p className="muted small">{drive}</p>}
          {state.kind === "failed" && <p className="small demo-export-error">Couldn't export: {state.message}</p>}
        </div>
      )}
    </span>
  );
}
