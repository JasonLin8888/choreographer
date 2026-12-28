import { useEffect, useRef, useState } from "react";
import { saveSongs } from "../lib/driveSync";
import { go } from "../App";
import { DriveButton } from "../components/DrivePanel";
import { HistoryButton } from "../components/HistoryPanel";
import { TourButton, useAutoTour } from "../components/Tour";
import { startLocalHistory, stopLocalHistory } from "../lib/localHistory";
import { ShareButton } from "../components/SharePanel";
import { useMyDancer } from "../lib/me";
import { useAiReplies } from "../lib/aiReplies";
import { accountsOn, myEmail as currentEmail, signInChecked } from "../lib/account";
import { ThemeToggle } from "../components/ThemeToggle";
import { putOnline, canEdit, fetchDance, NeedsSignIn, requestAccess, startSync, stopSync, useSync } from "../lib/cloud";
import { firebaseConfigured } from "../lib/firebase";
import { signIn, useGoogle } from "../lib/google/auth";
import { hasLocalCopy } from "../lib/media";
import { Icon } from "../components/Icon";
import { engine } from "../lib/audio/engine";
import { migrate } from "../lib/project";
import { loadProject, saveProject } from "../lib/storage";
import { useProject } from "../lib/store";
import { stages, type Project, type StageId } from "../lib/types";
import MusicStage from "../stages/MusicStage";
import CutStage from "../stages/CutStage";
import NotesStage from "../stages/NotesStage";
import BlockingStage from "../stages/BlockingStage";
import RecordStage from "../stages/RecordStage";
import DemoStage from "../stages/DemoStage";
import RehearsalStage from "../stages/RehearsalStage";
import FinalStage from "../stages/FinalStage";

// A project open at a stage: the header with the stage tabs, and the stage itself.
export default function ProjectScreen({ id, stage }: { id: string; stage?: StageId }) {
  const project = useProject((s) => s.project);
  const { open, close, update, undo, redo } = useProject.getState();
  const saving = useProject((s) => s.saving);
  const canUndo = useProject((s) => s.past.length > 0);
  const canRedo = useProject((s) => s.future.length > 0);
  // Why the dance can't be shown: not in this browser and not shared with this account, or not signed in to check.
  const [blocked, setBlocked] = useState<null | "missing" | "signin" | "denied" | "requested" | { owner: string } | { error: string }>(null);
  const signedIn = useGoogle((s) => Boolean(s.session && !s.session.fake));
  const email = useGoogle((s) => s.session?.user.email.toLowerCase() ?? null);
  const sync = useSync();
  useAiReplies(); // Groovy (AI) answers new comments and notes, from the owner's browser
  const [attempt, setAttempt] = useState(0);
  // Signing in on the "sign in to open" screen tries again.
  useEffect(() => {
    if (signedIn && blocked === "signin") setAttempt((n) => n + 1);
  }, [signedIn, blocked]);

  useEffect(() => {
    let cancelled = false;
    const show = (project: Project) => {
      if (cancelled) return;
      setBlocked(null);
      open(migrate(project));
      project.sources.forEach((source) => void engine.load(source));
      if (project.share) startSync(project.id);
      else if (firebaseConfigured && accountsOn() && project.ownerEmail && project.ownerEmail === currentEmail() && !useGoogle.getState().session?.fake) {
        void putOnline(project).catch((e) => console.warn("Groovy: couldn't put the dance online", e));
      }
      void startLocalHistory(project.id);
    };
    (async () => {
      const local = await loadProject(id);
      // A dance kept in this browser belongs to the account that made it.
      if (local && local.ownerEmail && accountsOn() && (!local.share || local.share.role === "owner")) {
        await signInChecked();
        if (cancelled) return;
        const me = currentEmail();
        if (!me) return setBlocked("signin");
        if (me !== local.ownerEmail) return setBlocked({ owner: local.ownerEmail });
      }
      if (local) return show(local);
      // Not in this browser: maybe it's a dance someone shared (the link is the same address).
      if (!firebaseConfigured) return !cancelled && setBlocked("missing");
      try {
        const result = await fetchDance(id);
        if (cancelled) return;
        if ("denied" in result) return setBlocked("denied");
        if ("missing" in result) return setBlocked("missing");
        await saveProject(result.project);
        show(result.project);
      } catch (e) {
        if (!cancelled) setBlocked(e instanceof NeedsSignIn ? "signin" : { error: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
      engine.pause();
      stopSync();
      stopLocalHistory();
      close();
    };
  }, [id, open, close, attempt, email]);

  // A shared dance's songs have to be in Drive for anyone else to hear them: a choreographer's songs are saved to the
  // dance's Drive folder on their own, and everyone's browser loads songs again when one arrives in Drive.
  const shared = Boolean(project?.share);
  const mayEdit = canEdit(project?.share?.role);
  const unsavedSongs = project?.sources.filter((s) => !s.driveId).length ?? 0;
  const songsSaving = useRef(false);
  const [songError, setSongError] = useState<string | null>(null);
  useEffect(() => {
    if (!shared || !mayEdit || !signedIn || !unsavedSongs || songsSaving.current) return;
    songsSaving.current = true;
    saveSongs().then(() => setSongError(null), (e) => setSongError(e instanceof Error ? e.message : String(e))).finally(() => { songsSaving.current = false; });
  }, [shared, mayEdit, signedIn, unsavedSongs]);
  useEffect(() => {
    project?.sources.forEach((source) => void engine.load(source));
  }, [project?.sources]);
  const [missingSongs, setMissingSongs] = useState(0);
  useEffect(() => {
    if (!shared || mayEdit || !project) return setMissingSongs(0);
    let cancelled = false;
    Promise.all(project.sources.map((s) => (s.driveId ? true : hasLocalCopy(s.fileKey)))).then((have) => !cancelled && setMissingSongs(have.filter((h) => !h).length));
    return () => { cancelled = true; };
  }, [shared, mayEdit, project?.sources]); // eslint-disable-line react-hooks/exhaustive-deps

  // The address picks the stage; remember it so the project reopens there. Dancers and viewers only get the stages the
  // owner lets them see.
  const role = project?.share?.role ?? null;
  const limited = role === "dancer" || role === "viewer";
  const allowed = limited ? stages.filter((s) => project!.share!.dancersSee.includes(s.id)) : stages;
  const wanted = stage ?? project?.stage ?? "music";
  const current = allowed.some((s) => s.id === wanted) ? wanted : (allowed.find((s) => s.id === "rehearsal") ?? allowed[0])?.id ?? wanted;
  useEffect(() => {
    if (project && project.stage !== current) update((p) => ({ ...p, stage: current }));
  }, [project, current, update]);

  // Each page's tips start by themselves the first time it's opened (once the dance has loaded).
  useAutoTour(project ? current : null);

  // Leaving a stage (another tab, or out of the dance) stops whatever was playing there: the music and any video.
  useEffect(() => () => {
    if (engine.playing) engine.pause();
    document.querySelectorAll("video").forEach((v) => { if (!v.paused) v.pause(); });
  }, [current]);

  // Which dancer this person is: matched by the choreographer, or picked here.
  const [myDancer, setMyDancer] = useMyDancer();
  const myEmail = useGoogle((s) => s.session?.user.email.toLowerCase() ?? "");
  const matchedByOwner = useSync((s) => Boolean(myEmail && s.people[myEmail]?.dancerId));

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

  if (blocked) {
    const ask = async () => {
      try {
        await requestAccess(id);
        setBlocked("requested");
      } catch (e) {
        setBlocked({ error: e instanceof Error ? e.message : String(e) });
      }
    };
    return (
      <main className="empty-screen access-screen">
        <img src="/icon.svg" alt="" width="56" height="56" />
        {blocked === "missing" ? (
          <p>This dance isn't saved in this browser, and it isn't a shared dance.</p>
        ) : blocked === "signin" ? (
          <>
            <p>Sign in to open this dance: with the account that made it, or the one it was shared with.</p>
            <button className="btn btn-primary" onClick={() => signIn()}>Sign in with Google</button>
          </>
        ) : blocked === "denied" ? (
          <>
            <p><strong>You need access.</strong> This dance isn't shared with {useGoogle.getState().session?.user.email ?? "this account"} (or the link is wrong).</p>
            <p className="muted small">Ask the choreographer for access, or switch to the Google account they invited.</p>
            <div className="row">
              <button className="btn btn-primary" onClick={() => void ask()}>Request access</button>
              <button className="btn" onClick={() => signIn()}>Switch account</button>
            </div>
          </>
        ) : typeof blocked === "object" && "owner" in blocked ? (
          <>
            <p><strong>This dance belongs to another account.</strong> It was made by {blocked.owner}; you're signed in as {email}.</p>
            <button className="btn btn-primary" onClick={() => signIn()}>Switch account</button>
          </>
        ) : blocked === "requested" ? (
          <p><strong>Request sent.</strong> You'll be able to open the dance once the choreographer lets you in; reload this page then.</p>
        ) : (
          <p>Couldn't open this dance: {blocked.error}</p>
        )}
        <button className="btn btn-ghost" onClick={() => go({ name: "home" })}>Back to your dances</button>
      </main>
    );
  }
  if (!project) return <main className="empty-screen" />;
  const editor = canEdit(role);

  const setStage = (next: StageId) => go({ name: "project", id: project.id, stage: next });

  return (
    <div className="app">
      <header className="app-header">
        <button className="icon-btn" title="Your dances" aria-label="Your dances" onClick={() => go({ name: "home" })}><Icon name="home" /></button>
        <input
          className="project-name"
          aria-label="Dance name"
          readOnly={!editor}
          value={project.name}
          onChange={(e) => update((p) => ({ ...p, name: e.target.value }))}
          onFocus={(e) => { e.target.dataset.was = project.name; }}
          onBlur={(e) => !e.target.value.trim() && update((p) => ({ ...p, name: e.target.dataset.was?.trim() || "Untitled dance" }))}
        />
        <nav className="stage-tabs" aria-label="Stages">
          {allowed.map((s) => (
            <button key={s.id} className="stage-tab" aria-current={s.id === current ? "step" : undefined} onClick={() => setStage(s.id)}>
              <span className="stage-num">{stages.indexOf(s) + 1}</span>{s.label}
              {s.id === "notes" && editor && !!project.suggestions?.length && <span className="tab-badge" title="Suggested notes waiting for you">{project.suggestions.length}</span>}
            </button>
          ))}
        </nav>
        <div className="header-tools">
          <ShareButton />
          {(!project.share || editor || role === "assistant") && <HistoryButton />}
          <DriveButton />
          {editor && <button className="icon-btn" title="Undo (⌘Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>}
          {editor && <button className="icon-btn" title="Redo (⇧⌘Z)" aria-label="Redo" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>}
          <span className="save-state" title={project.share && sync.lastEdit ? `Last change by ${sync.lastEdit.name}` : undefined}>
            {!project.share ? (saving ? "Saving…" : "Saved")
              : sync.status === "syncing" || saving ? "Syncing…"
              : sync.status === "offline" ? "Offline: saved here"
              : sync.status === "error" ? "Not synced"
              : "Synced"}
          </span>
          <TourButton id={current} />
          <ThemeToggle />
        </div>
      </header>
      {project.share && !editor && (
        <div className="share-banner">
          <Icon name="eye" size={15} />
          <span className="grow">Shared by {project.share.owner}. You're {role === "assistant" ? "an assistant choreographer: you can comment, and suggest notes for the choreographer to approve" : role === "dancer" ? "a dancer: you can comment and reply" : "a viewer: you can look, not change anything"}.</span>
          {(role === "dancer" || role === "viewer") && project.dancers.length > 0 && !matchedByOwner && (
            <label className="small">Which dancer are you?{" "}
              <select value={myDancer ?? ""} onChange={(e) => setMyDancer(e.target.value || null)}>
                <option value="">Not in the cast</option>
                {project.dancers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {project.share && sync.error && <div className="share-banner is-error"><span>{sync.error}</span></div>}
      {shared && mayEdit && unsavedSongs > 0 && songError && (
        <div className="share-banner is-error">
          <Icon name="music" size={15} />
          <span>Couldn't save the music to Drive, so it only plays on this computer: {songError}</span>
        </div>
      )}
      {missingSongs > 0 && (
        <div className="share-banner is-error">
          <Icon name="music" size={15} />
          <span>The music isn't in Drive yet ({missingSongs > 1 ? `${missingSongs} songs are` : "the song is"} only on {project.share?.owner}'s computer), so it can't play here. It will once they link the dance to Drive.</span>
        </div>
      )}
      {current === "music" ? <MusicStage onNext={() => setStage("cut")} />
        : current === "cut" ? <CutStage onNext={() => setStage("notes")} onAddMusic={() => setStage("music")} />
        : current === "notes" ? <NotesStage onNext={() => setStage("record")} onEditCut={() => setStage("cut")} />
        : current === "record" ? <RecordStage onNext={() => setStage("demo")} onEditCut={() => setStage("cut")} />
        : current === "demo" ? <DemoStage onNext={() => setStage("blocking")} onRecord={() => setStage("record")} />
        : current === "blocking" ? <BlockingStage onNext={() => setStage("rehearsal")} onEditCut={() => setStage("cut")} />
        : current === "rehearsal" ? <RehearsalStage onNext={() => setStage("final")} />
        : <FinalStage onEditCut={() => setStage("cut")} />}
    </div>
  );
}
