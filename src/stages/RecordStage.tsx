import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { authorFor } from "../lib/author";
import { timelineDuration } from "../lib/counts";
import { buildScript, lineAt, momentLabel, songMomentAt } from "../lib/script";
import { addVideos, saveFolderName, saveVideoToDrive, videosForFinal } from "../lib/driveSync";
import type { DriveFile } from "../lib/google/drive";
import { DrivePicker } from "./rehearsal/DrivePicker";
import { useJump } from "../lib/jump";
import { inLayer, layerById, useCurrentLayer } from "../lib/layers";
import { LayerBar, LayerTag } from "../components/Layers";
import { TakeNotes } from "./record/TakeNotes";
import { addToDemo, TakeClips } from "./record/TakeClips";
import { useGoogle } from "../lib/google/auth";
import { getMedia } from "../lib/media";
import { deleteFile, saveFile } from "../lib/storage";
import { useProject } from "../lib/store";
import type { Note, Take } from "../lib/types";
import { clamp, formatTime, relativeDate, uid, SPEEDS, speedLabel } from "../lib/util";
import { extensionFor, videoDuration } from "../lib/video";
import { LineUpControls, useLineUp } from "./video/LineUp";
import { NoteEditor } from "./notes/NoteCard";
import { Prompter } from "./record/Prompter";
import { COUNTDOWNS, useCamera, useRecorder, type Recording } from "./record/useRecorder";
import { KeysHint } from "./video/KeysHint";
import { Info } from "../components/Info";
import { AskGroovy, WHAT_IT_SEES } from "../components/AskGroovy";
import { captureFrames, poseMeasures } from "../lib/assistant";

const STOP_KEY = "groovy-stop-with-music";
const RECORD_PROMPTS = ["What could make this 8-count stronger?", "Am I too high here? Ideas for levels or floorwork", "More intricate hands", "Bigger or sharper dynamics?"];
import "./record/record.css";

// Stage 4: record. Film yourself dancing with your notes on screen (after a countdown, so there's time to get away
// from the computer), or upload a video. The music is recorded straight from the app, so takes sound clean and line up
// with the counts exactly. Watch takes back mirrored or slowed, and add notes that land on the count you're watching.


export default function RecordStage({ onNext, onEditCut }: { onNext: () => void; onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const [layer] = useCurrentLayer();
  const layerRef = useRef(layer);
  layerRef.current = layer;
  const { position } = usePlayhead();
  const [mode, setMode] = useState<"camera" | "watch">(project.takes.some((t) => t.kind !== "rehearsal") ? "watch" : "camera");
  const [takeId, setTakeId] = useState<string | null>(project.takes.filter((t) => t.kind !== "rehearsal").pop()?.id ?? null);
  const [countdown, setCountdown] = useState(3);
  const [fromStart, setFromStart] = useState(false);
  const [withMic, setWithMic] = useState(false);
  const [mirror, setMirror] = useState(true);
  // Off by default: the recording keeps going after the music ends, until Stop, so dancing on isn't lost.
  const [stopWithMusic, setStopWithMusicState] = useState(() => localStorage.getItem(STOP_KEY) === "on");
  const setStopWithMusic = (on: boolean) => {
    localStorage.setItem(STOP_KEY, on ? "on" : "off");
    setStopWithMusicState(on);
  };
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(project);
  latest.current = project;
  const duration = timelineDuration(project);
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const takes = useMemo(() => project.takes.filter((t) => t.kind !== "rehearsal" && inLayer(layer, t)), [project.takes, layer]);
  const take = takes.find((t) => t.id === takeId) ?? null;
  const { stream: camera, error: cameraError } = useCamera(mode === "camera");

  // Takes are saved to the dance's Drive folder (in "Groovy/…/Record") when you're signed in to Google.
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const googleReady = () => Boolean(useGoogle.getState().session) && !useGoogle.getState().expired; // read now, not when the recording began
  const [uploads, setUploads] = useState<Record<string, number>>({}); // take id → fraction uploaded to Drive
  async function sendToDrive(target: Take, blob: Blob) {
    setUploads((u) => ({ ...u, [target.id]: 0 }));
    try {
      await saveVideoToDrive(target, blob, (f) => setUploads((u) => ({ ...u, [target.id]: f })));
    } catch (e) {
      setNotice(`Couldn't save ${target.name} to Drive (it's kept on this computer): ${e instanceof Error ? e.message : e}`);
    } finally {
      setUploads(({ [target.id]: _, ...rest }) => rest);
    }
  }

  useEffect(() => {
    project.sources.forEach((s) => void engine.load(s));
    return () => {
      engine.pause();
      engine.setRate(latest.current, 1);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- recording ----
  const preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera, mode]);

  async function saveRecording({ blob, start, length }: Recording) {
    const id = uid("t_");
    const fileKey = `take_${id}`;
    await saveFile(fileKey, blob);
    const count = latest.current.takes.filter((t) => t.kind !== "rehearsal").length + 1;
    const newTake: Take = { id, name: `Take ${count}`, fileKey, mime: blob.type, duration: length, start, origin: "recorded", synced: "recorded", createdAt: Date.now(), layerId: layerRef.current ?? undefined };
    commit((p) => ({ ...p, takes: [...p.takes, newTake] }));
    setTakeId(id);
    setMode("watch");
    if (googleReady()) void sendToDrive(newTake, blob);
  }
  const { rec, start: startRecorder, stop: stopRecording } = useRecorder(saveRecording, setNotice);
  function startRecording() {
    if (!camera) return;
    return startRecorder({ camera, from: fromStart || position >= duration - 0.5 ? 0 : position, countdown, withMic, stopWithMusic });
  }

  // ---- uploading and lining up ----
  const fileInput = useRef<HTMLInputElement>(null);

  const { syncing, lineUp } = useLineUp(setNotice);

  // Takes filmed on a phone and put in Drive: picked here, downloaded, then lined up with the music by their sound.
  const [driveFiles, setDriveFiles] = useState<DriveFile[] | null>(null);
  const [checking, setChecking] = useState(false);
  async function pickFromDrive() {
    setChecking(true);
    try {
      setDriveFiles(await videosForFinal());
    } catch (e) {
      setNotice(`Couldn't check Drive: ${e instanceof Error ? e.message : e}`);
    } finally {
      setChecking(false);
    }
  }
  async function takeDriveVideos(files: DriveFile[]) {
    setDriveFiles(null);
    const added = addVideos(files, "take");
    if (!added.length) return;
    const inThis = layerRef.current;
    if (inThis) commit((p) => ({ ...p, takes: p.takes.map((x) => (added.some((a) => a.id === x.id) ? { ...x, layerId: inThis } : x)) }));
    setTakeId(added[added.length - 1].id);
    setMode("watch");
    for (const t of added) {
      try {
        const blob = await getMedia(t);
        if (!blob) continue;
        const length = t.duration || (await videoDuration(blob));
        if (!t.duration) commit((p) => ({ ...p, takes: p.takes.map((x) => (x.id === t.id ? { ...x, duration: length } : x)) }));
        await lineUp({ ...t, duration: length }, blob);
      } catch (e) {
        setNotice(`Couldn't download ${t.name} from Drive: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      if (!file.type.startsWith("video/")) continue;
      const id = uid("t_");
      const fileKey = `take_${id}`;
      await saveFile(fileKey, file);
      const newTake: Take = { id, name: file.name.replace(/\.[^.]+$/, ""), fileKey, mime: file.type, duration: await videoDuration(file), start: 0, origin: "uploaded", synced: "unsynced", createdAt: Date.now(), layerId: layerRef.current ?? undefined };
      commit((p) => ({ ...p, takes: [...p.takes, newTake] }));
      setTakeId(id);
      setMode("watch");
      void lineUp(newTake, file);
      if (googleReady()) void sendToDrive(newTake, file);
    }
  }

  // ---- watching ----
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [draft, setDraft] = useState<{ on: Note["on"]; sourceId: string; songTime: number; takeTime?: number } | null>(null);

  useEffect(() => {
    if (mode !== "watch" || !take) return;
    let made: string | null = null;
    let cancelled = false;
    void getMedia(take).then((blob) => {
      if (cancelled || !blob) return;
      made = URL.createObjectURL(blob);
      setUrl(made);
    });
    setVideoTime(0);
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [mode, take?.id, take?.fileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!videoPlaying) return;
    let frame = 0;
    const loop = () => {
      if (video.current) setVideoTime(video.current.currentTime);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [videoPlaying]);

  // Opened from a pinned note in Notes: show its take at the moment it was written.
  const jump = useJump((s) => s.jump);
  const pendingSeek = useRef<number | null>(null);
  useEffect(() => {
    if (!jump || !project.takes.some((t) => t.id === jump.takeId)) return;
    setTakeId(jump.takeId);
    setMode("watch");
    pendingSeek.current = jump.time;
    useJump.getState().set(null);
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const v = video.current;
    if (!v || pendingSeek.current === null) return;
    const at = pendingSeek.current;
    const go = () => {
      v.currentTime = at;
      setVideoTime(at);
      pendingSeek.current = null;
    };
    if (v.readyState >= 1) go();
    else v.addEventListener("loadedmetadata", go, { once: true });
  }, [url]);

  useEffect(() => {
    if (!video.current) return;
    video.current.playbackRate = speed;
    video.current.preservesPitch = true;
  }, [speed, url]);

  const watchTime = take ? take.start + videoTime : position;

  // Clips: the best parts of a take, marked with In (I) and Out (O) while watching.
  const [marks, setMarks] = useState<{ in: number | null; out: number | null }>({ in: null, out: null });
  useEffect(() => setMarks({ in: null, out: null }), [take?.id]);
  const markIn = () => setMarks((m) => ({ in: video.current?.currentTime ?? videoTime, out: m.out !== null && m.out > (video.current?.currentTime ?? videoTime) ? m.out : null }));
  const markOut = () => setMarks((m) => ({ in: m.in !== null && m.in < (video.current?.currentTime ?? videoTime) ? m.in : 0, out: video.current?.currentTime ?? videoTime }));
  function saveClip() {
    if (!take || marks.in === null || marks.out === null || marks.out - marks.in < 0.2) return;
    const count = (project.videoClips ?? []).filter((c) => c.takeId === take.id).length + 1;
    const from = take.start + marks.in;
    const label = from <= duration ? momentLabel(blocks, project.countsPerPhrase, from).split(" · ")[0] : "after the music";
    const clip = { id: uid("v_"), takeId: take.id, in: marks.in, out: marks.out, name: `${take.name} clip ${count}${label ? ` (${label})` : ""}`, createdAt: Date.now(), layerId: take.layerId };
    commit((p) => ({ ...p, videoClips: [...(p.videoClips ?? []), clip] }));
    setMarks({ in: null, out: null });
    setNotice(`Saved ${clip.name}. Find it under the take, or in Demo.`);
  }

  function addNote(on: Note["on"]) {
    if (!take) return;
    const at = video.current?.currentTime ?? videoTime;
    if (take.start + at > duration + 0.05) {
      // After the music (the recording kept going): the note is pinned to the video itself.
      video.current?.pause();
      return setDraft({ on: "count", sourceId: "", songTime: 0, takeTime: at });
    }
    let time = take.start + at;
    if (on === "lyric") {
      const line = lineAt(blocks.flatMap((b) => b.lines), time);
      if (line) time = line.time;
      else on = "count";
    }
    const moment = songMomentAt(project, clamp(time, 0, duration) + 1e-3);
    if (!moment) return setNotice("This part of the video is outside the music cut, so a note can't be pinned to a count here.");
    video.current?.pause();
    setDraft({ on, ...moment });
  }

  function saveDraft(text: string) {
    if (!draft || !take) return;
    const now = Date.now();
    // A take's notes stay on it until pinned to the plan (in the takes list).
    commit((p) => ({ ...p, notes: [...p.notes, { id: uid("n_"), ...draft, text, author: authorFor(Boolean(useProject.getState().project?.share)), createdAt: now, updatedAt: now, takeId: take.id, takeOnly: true, layerId: take.layerId }] }));
    setDraft(null);
  }

  // Keys while watching: space plays, N/L add a note, M mirrors, arrows step 5 s.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select") || e.metaKey || e.ctrlKey) return;
      if (e.key.toLowerCase() === "m") setMirror((m) => !m);
      if (mode !== "watch" || !video.current) {
        if (mode === "camera" && e.key === " " && !el?.closest("button")) {
          e.preventDefault();
          if (rec.kind === "idle") void startRecording();
          else stopRecording();
        }
        return;
      }
      const v = video.current;
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        if (v.paused) void v.play();
        else v.pause();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        addNote("count");
      } else if (e.key.toLowerCase() === "l") {
        e.preventDefault();
        addNote("lyric");
      } else if (e.key.toLowerCase() === "i") {
        e.preventDefault();
        markIn();
      } else if (e.key.toLowerCase() === "o") {
        e.preventDefault();
        markOut();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        v.currentTime = clamp(v.currentTime + (e.key === "ArrowLeft" ? -5 : 5), 0, v.duration || take?.duration || 0);
        setVideoTime(v.currentTime);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!project.clips.length) {
    return (
      <main className="stage empty-stage">
        <h1>Record</h1>
        <p className="muted">Recordings play along with your music cut and show its counts and notes. Put some music on the timeline first.</p>
        <button className="btn btn-primary" onClick={onEditCut}>Go to the music cut</button>
      </main>
    );
  }

  const prompterTime = mode === "camera" ? position : watchTime;
  const busy = rec.kind !== "idle";

  return (
    <main className="stage record-stage">
      <div className="record-body">
        <section className="record-main">
          <div className={`video-frame${mirror ? " mirrored" : ""}`}>
            {mode === "camera" ? (
              <>
                {cameraError ? <p className="video-empty">{cameraError}</p> : <video ref={preview} autoPlay muted playsInline />}
                {rec.kind === "countdown" && <div className="countdown" aria-live="assertive">{rec.left}</div>}
                {rec.kind === "recording" && <span className="rec-dot">REC</span>}
                {rec.kind === "saving" && <div className="countdown small">Saving…</div>}
              </>
            ) : take && url ? (
              <video
                ref={video}
                src={url}
                playsInline
                onPlay={() => setVideoPlaying(true)}
                onPause={() => { setVideoPlaying(false); setVideoTime(video.current?.currentTime ?? 0); }}
                onSeeked={() => setVideoTime(video.current?.currentTime ?? 0)}
                onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}
              />
            ) : (
              <p className="video-empty">{takes.length ? "Pick a take on the right." : "No takes yet. Record one or upload a video."}</p>
            )}
            <Prompter
              project={project}
              blocks={blocks}
              time={prompterTime}
              takeId={mode === "watch" ? take?.id : undefined}
              draft={draft && (
                <div className="prompter-draft">
                  <span className="muted small">{draft.takeTime !== undefined ? "Note after the music" : draft.on === "lyric" ? "Note on this lyric" : `Note on ${momentLabel(blocks, project.countsPerPhrase, watchTime)}`}</span>
                  <NoteEditor placeholder="What to fix or try here" onSave={saveDraft} onCancel={() => setDraft(null)} />
                </div>
              )}
            />
          </div>

          <div className="record-controls">
            {mode === "camera" ? (
              <>
                <button className={`btn record-btn${busy ? " recording" : ""}`} data-tour="record-btn" title={rec.kind === "idle" ? "Start recording (Space)" : "Stop (Space)"} aria-keyshortcuts="Space" onClick={() => (rec.kind === "idle" ? void startRecording() : stopRecording())} disabled={!camera || rec.kind === "saving"}>
                  <span className="record-icon" /> {rec.kind === "idle" ? "Record" : rec.kind === "countdown" ? "Cancel" : "Stop"}
                </button>
                <span className="row-tight" data-tour="record-countdown"><div className="seg" role="group" aria-label="Countdown">
                  <span className="seg-label">Countdown</span>
                  {COUNTDOWNS.map((c) => <button key={c} aria-pressed={countdown === c} disabled={busy} onClick={() => setCountdown(c)}>{c ? `${c}s` : "none"}</button>)}
                </div><Info>Time to get from the computer to your spot. It beeps each second, then the music and the recording start together.</Info></span>
                <span className="row-tight" data-tour="record-start"><div className="seg" role="group" aria-label="Start from">
                  <span className="seg-label">Start</span>
                  <button aria-pressed={!fromStart} disabled={busy} onClick={() => setFromStart(false)}>at {momentLabel(blocks, project.countsPerPhrase, position) || formatTime(position)}</button>
                  <button aria-pressed={fromStart} disabled={busy} onClick={() => setFromStart(true)}>from the top</button>
                </div><Info>Record just the part you're working on, from where the playhead is (set it in Notes or the music cut), or the whole dance from the top.</Info></span>
                <span className="row-tight" data-tour="record-mic"><button className={`toggle${withMic ? " toggle-on" : ""}`} aria-pressed={withMic} disabled={busy} onClick={() => setWithMic(!withMic)} title="Also record your voice, e.g. counting out loud">Microphone</button><Info>Off: the take has only the clean music from the app. On: your voice is mixed in too, for counting out loud or talking through the moves.</Info></span>
                <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} title="Mirror the picture (M)" onClick={() => setMirror(!mirror)}>Mirror <kbd>M</kbd></button>
                <span className="row-tight" data-tour="record-stop"><button className={`toggle${stopWithMusic ? " toggle-on" : ""}`} aria-pressed={stopWithMusic} disabled={busy} onClick={() => setStopWithMusic(!stopWithMusic)}>Stop with the music</button><Info>On: the recording stops when the music ends. Off: it keeps going until you press Stop, so if you keep dancing on a burst of inspiration, it's still filmed. You can add notes and clips on that part too.</Info></span>
                {rec.kind === "recording" && <span className="muted small">{stopWithMusic ? "Recording… the music stops the take when it ends, or press Stop." : "Recording… it keeps going after the music ends until you press Stop."}</span>}
                <span className="grow" />
                <KeysHint keys={[{ keys: ["Space"], what: "Start or stop recording" }, { keys: ["M"], what: "Mirror" }]} />
              </>
            ) : take ? (
              <>
                <button className="play-btn" title={videoPlaying ? "Pause (Space)" : "Play (Space)"} aria-label={videoPlaying ? "Pause (Space)" : "Play (Space)"} aria-keyshortcuts="Space" onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}>
                  <Icon name={videoPlaying ? "pause" : "play"} />
                </button>
                <input
                  type="range"
                  className="grow"
                  min={0}
                  max={take.duration || 1}
                  step={0.01}
                  value={videoTime}
                  aria-label="Position in the take"
                  onChange={(e) => {
                    if (video.current) video.current.currentTime = Number(e.target.value);
                    setVideoTime(Number(e.target.value));
                  }}
                />
                <span className="time">{formatTime(videoTime)} / {formatTime(take.duration)}</span>
                <div className="seg" role="group" aria-label="Speed">
                  <span className="seg-label">Speed</span>
                  {SPEEDS.map((s) => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{speedLabel(s)}</button>)}
                </div>
                <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} title="Mirror the picture (M)" onClick={() => setMirror(!mirror)}>Mirror <kbd>M</kbd></button>
                <button className="btn btn-sm" data-tour="record-note" onClick={() => addNote("count")} title="Add a note on the count you're watching (N)">Note on count <kbd>N</kbd></button>
                <button className="btn btn-sm" onClick={() => addNote("lyric")} title="Add a note on the lyric being sung (L)">Note on lyric <kbd>L</kbd></button>
                <span className="row-tight clip-marks" data-tour="record-clip">
                  <button className={`btn btn-sm${marks.in !== null ? " is-set" : ""}`} onClick={markIn} title="Start a clip here (I)">{marks.in !== null ? `In ${formatTime(marks.in)}` : "In"} <kbd>I</kbd></button>
                  <button className={`btn btn-sm${marks.out !== null ? " is-set" : ""}`} onClick={markOut} title="End the clip here (O)">{marks.out !== null ? `Out ${formatTime(marks.out)}` : "Out"} <kbd>O</kbd></button>
                  {marks.in !== null && marks.out !== null && <button className="btn btn-sm btn-primary" onClick={saveClip}><Icon name="film" size={14} /> Save clip</button>}
                  <Info>Mark the best part of this take: I where it starts, O where it ends, then Save clip. Clips go under the take and into Demo, where you put the best parts of your takes together.</Info>
                </span>
                {url && (
                  <span className="row-tight">
                    <AskGroovy
                      task="record"
                      at={watchTime}
                      tour="record-ask"
                      prompts={RECORD_PROMPTS}
                      frames={() => {
                        const t = video.current?.currentTime ?? videoTime;
                        return captureFrames(url, t < 0.6 ? [t, t + 0.6, t + 1.2] : [t - 0.6, t, t + 0.6], (s) => `${take.name} at ${s.toFixed(1)} s`);
                      }}
                      extra={async (span) => [`Watching the take "${take.name}" at ${formatTime(video.current?.currentTime ?? videoTime)} into it.`, await poseMeasures(project, take, span)].filter(Boolean).join("\n")}
                    />
                    <Info>{WHAT_IT_SEES}</Info>
                  </span>
                )}
                <KeysHint keys={[{ keys: ["Space"], what: "Play or pause" }, { keys: ["←", "→"], what: "Back or forward 5 seconds" }, { keys: ["N"], what: "Note on the count" }, { keys: ["L"], what: "Note on the lyric" }, { keys: ["I", "O"], what: "Clip in, clip out" }, { keys: ["M"], what: "Mirror" }]} />
              </>
            ) : null}
          </div>
          {notice && <p className="hint record-notice">{notice} <button className="link" onClick={() => setNotice(null)}>OK</button></p>}
        </section>

        <aside className="takes-panel" aria-label="Takes">
          <div className="takes-actions">
            <button className={`btn btn-sm${mode === "camera" ? " btn-primary" : ""}`} data-tour={mode === "watch" ? "record-new" : undefined} disabled={busy} onClick={() => { setMode("camera"); setDraft(null); }}><span className="record-icon small" /> New recording</button>
            <span className="row-tight" data-tour="record-upload"><button className="btn btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}><Icon name="cloud" size={15} /> Upload video</button><Info side="left">Filmed on your phone? Upload it and Groovy lines it up with the music by matching the sound, so the counts and notes show at the right moment.</Info></span>
            {signedIn && <button className="btn btn-sm" data-tour="record-drive" disabled={busy || checking} onClick={() => void pickFromDrive()}><Icon name="drive" size={15} /> {checking ? "Checking…" : "From Drive"}</button>}
            <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          </div>
          <div className="takes-layer"><LayerBar compact /></div>
          <h3 className="takes-title" data-tour="record-takes">Takes <span className="muted small">{takes.length}</span></h3>
          {layer && <p className="muted small takes-layer-hint">New takes go in {layerById(project, layer)?.name}. Takes in no layer show here too.</p>}
          <ul className="takes-list">
            {[...takes].reverse().map((t) => {
              const noteCount = project.notes.filter((n) => n.takeId === t.id).length;
              return (
                <li key={t.id} className={`take-row${t.id === takeId && mode === "watch" ? " selected" : ""}`} onClick={() => { if (!busy) { setTakeId(t.id); setMode("watch"); setDraft(null); } }}>
                  <div className="take-head">
                    <input
                      className="take-name"
                      defaultValue={t.name}
                      key={t.name}
                      aria-label="Take name"
                      onClick={(e) => e.stopPropagation()}
                      onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && commit((p) => ({ ...p, takes: p.takes.map((x) => (x.id === t.id ? { ...x, name: e.target.value.trim() } : x)) }))}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                    />
                    <span className="muted small">{formatTime(t.duration)}</span>
                  </div>
                  <p className="muted small">
                    {relativeDate(t.createdAt)} · {t.origin === "recorded" ? "recorded here" : "uploaded"}
                    {noteCount ? ` · ${noteCount} note${noteCount > 1 ? "s" : ""}` : ""}
                    {t.driveId && <span title={`Saved to ${saveFolderName("take")}`}> · <Icon name="drive" size={12} /> in Drive</span>}
                    {!layer && <> <LayerTag layer={layerById(project, t.layerId)} /></>}
                  </p>
                  {uploads[t.id] !== undefined && (
                    <div className="rh-progress"><span className="muted small">Saving to Drive… {Math.round(uploads[t.id] * 100)}%</span><div className="rh-progress-bar"><div style={{ width: `${uploads[t.id] * 100}%` }} /></div></div>
                  )}
                  {t.id === takeId && mode === "watch" && (
                    <div className="take-details" onClick={(e) => e.stopPropagation()}>
                      <h4 className="take-notes-title">Notes <span className="muted small">{project.notes.filter((n) => n.takeId === t.id && !n.takeOnly && n.takeTime === undefined).length} pinned</span></h4>
                      <TakeNotes project={project} take={t} blocks={blocks} now={videoTime} onNotice={setNotice} onSeek={(at) => { if (video.current) video.current.currentTime = at; setVideoTime(at); }} />
                      {(project.videoClips ?? []).some((c) => c.takeId === t.id) && <h4 className="take-notes-title">Clips</h4>}
                      <TakeClips project={project} take={t} onSeek={(at) => { if (video.current) video.current.currentTime = at; setVideoTime(at); }} />
                      <p className="muted small">Lined up wrong? <Info side="left">If the counts on screen are ahead of or behind the dancing, nudge the video a count or a tenth of a second until a count 1 lands on the move.</Info></p>
                      <LineUpControls take={t} blocks={blocks} syncing={syncing === t.id} onLineUp={() => void lineUp(t)} />
                      {(project.layers?.length ?? 0) > 0 && (
                        <label className="row-tight small take-layer-pick">Layer
                          <select value={t.layerId ?? ""} onChange={(e) => {
                            const to = e.target.value || undefined;
                            // Its clips and the notes written on it move with it.
                            commit((p) => ({ ...p, takes: p.takes.map((x) => (x.id === t.id ? { ...x, layerId: to } : x)), videoClips: p.videoClips?.map((c) => (c.takeId === t.id ? { ...c, layerId: to } : c)), notes: p.notes.map((n) => (n.takeId === t.id ? { ...n, layerId: to } : n)) }));
                          }}>
                            <option value="">No layer (for everyone)</option>
                            {project.layers!.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                        </label>
                      )}
                      <div className="row">
                        <button className="btn btn-sm" title="Put the whole take on the demo, where it was danced to the music" onClick={() => { addToDemo({ takeId: t.id, in: 0, out: t.duration }); setNotice(`Added ${t.name} to the demo.`); }}><Icon name="film" size={14} /> To demo</button>
                        <a className="btn btn-sm" href={url ?? undefined} download={`${project.name} - ${t.name}.${extensionFor(t.mime)}`} aria-disabled={!url}><Icon name="download" size={15} /> Download</a>
                        {!t.driveId && signedIn && uploads[t.id] === undefined && <button className="btn btn-sm btn-ghost" onClick={() => void getMedia(t).then((b) => b && sendToDrive(t, b))}><Icon name="drive" size={14} /> Save to Drive</button>}
                        <button className="btn btn-sm btn-ghost btn-danger" onClick={() => {
                          void deleteFile(t.fileKey);
                          commit((p) => ({ ...p, takes: p.takes.filter((x) => x.id !== t.id), notes: p.notes.map((n) => (n.takeId === t.id ? { ...n, takeId: undefined } : n)) }));
                          setTakeId(null);
                        }}><Icon name="trash" size={14} /> Delete</button>
                      </div>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {!takes.length && <p className="muted small takes-empty">Takes you record or upload show up here. Notes you add while watching one are pinned to the count, so they also show up in Notes.</p>}
        </aside>
      </div>

      {driveFiles && <DrivePicker where="Record" folderName={project.drive ? project.drive.folderName : "Your Google Drive (newest first)"} files={driveFiles} onAdd={(files) => void takeDriveVideos(files)} onClose={() => setDriveFiles(null)} />}
      <footer className="cut-footer record-footer">
        <span className="muted small">{mode === "camera" ? "The music plays from the computer and is recorded straight into the video." : take ? `Watching ${take.name}: ${momentLabel(blocks, project.countsPerPhrase, clamp(watchTime, 0, duration))}` : ""}</span>
        <button className="btn btn-primary" onClick={onNext}>Demo <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
