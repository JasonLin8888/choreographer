import { useEffect, useState } from "react";
import { go } from "../App";
import { DriveButton } from "../components/DrivePanel";
import { Icon } from "../components/Icon";
import { engine } from "../lib/audio/engine";
import { migrate } from "../lib/project";
import { loadProject } from "../lib/storage";
import { useProject } from "../lib/store";
import { stages, type StageId } from "../lib/types";
import MusicStage from "../stages/MusicStage";
import CutStage from "../stages/CutStage";
import NotesStage from "../stages/NotesStage";
import BlockingStage from "../stages/BlockingStage";
import RecordStage from "../stages/RecordStage";
import RehearsalStage from "../stages/RehearsalStage";
import FinalStage from "../stages/FinalStage";

// A project open at a stage: the header with the stage tabs, and the stage itself.
export default function ProjectScreen({ id, stage }: { id: string; stage?: StageId }) {
  const project = useProject((s) => s.project);
  const { open, close, update, undo, redo } = useProject.getState();
  const saving = useProject((s) => s.saving);
  const canUndo = useProject((s) => s.past.length > 0);
  const canRedo = useProject((s) => s.future.length > 0);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadProject(id).then((loaded) => {
      if (cancelled) return;
      if (!loaded) return setMissing(true);
      open(migrate(loaded));
      loaded.sources.forEach((source) => void engine.load(source));
    });
    return () => {
      cancelled = true;
      engine.pause();
      close();
    };
  }, [id, open, close]);

  // The address picks the stage; remember it so the project reopens there.
  const current = stage ?? project?.stage ?? "music";
  useEffect(() => {
    if (project && project.stage !== current) update((p) => ({ ...p, stage: current }));
  }, [project, current, update]);

  // Undo/redo everywhere except while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  if (missing) {
    return (
      <main className="empty-screen">
        <p>This dance isn't saved in this browser.</p>
        <button className="btn" onClick={() => go({ name: "home" })}>Back to your dances</button>
      </main>
    );
  }
  if (!project) return <main className="empty-screen" />;

  const setStage = (next: StageId) => go({ name: "project", id: project.id, stage: next });

  return (
    <div className="app">
      <header className="app-header">
        <button className="icon-btn" title="Your dances" aria-label="Your dances" onClick={() => go({ name: "home" })}><Icon name="home" /></button>
        <input
          className="project-name"
          aria-label="Dance name"
          value={project.name}
          onChange={(e) => update((p) => ({ ...p, name: e.target.value }))}
          onBlur={(e) => !e.target.value.trim() && update((p) => ({ ...p, name: "Untitled dance" }))}
        />
        <nav className="stage-tabs" aria-label="Stages">
          {stages.map((s, i) => (
            <button key={s.id} className="stage-tab" aria-current={s.id === current ? "step" : undefined} onClick={() => setStage(s.id)}>
              <span className="stage-num">{i + 1}</span>{s.label}
            </button>
          ))}
        </nav>
        <div className="header-tools">
          <DriveButton />
          <button className="icon-btn" title="Undo (⌘Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
          <button className="icon-btn" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
          <span className="save-state">{saving ? "Saving…" : "Saved"}</span>
        </div>
      </header>
      {current === "music" ? <MusicStage onNext={() => setStage("cut")} />
        : current === "cut" ? <CutStage onNext={() => setStage("notes")} onAddMusic={() => setStage("music")} />
        : current === "notes" ? <NotesStage onNext={() => setStage("record")} onEditCut={() => setStage("cut")} />
        : current === "record" ? <RecordStage onNext={() => setStage("blocking")} onEditCut={() => setStage("cut")} />
        : current === "blocking" ? <BlockingStage onNext={() => setStage("rehearsal")} onEditCut={() => setStage("cut")} />
        : current === "rehearsal" ? <RehearsalStage onNext={() => setStage("final")} />
        : <FinalStage onEditCut={() => setStage("cut")} />}
    </div>
  );
}
