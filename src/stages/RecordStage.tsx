import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { getAuthor } from "../lib/author";
import { beatAt } from "../lib/blocking";
import { timelineDuration } from "../lib/counts";
import { buildScript, lineAt, momentLabel, songMomentAt } from "../lib/script";
import { deleteFile, loadFile, saveFile } from "../lib/storage";
import { useProject } from "../lib/store";
import type { Note, Take } from "../lib/types";
import { clamp, formatTime, relativeDate, uid } from "../lib/util";
import { CONFIDENT, decodeVideoAudio, extensionFor, findOffset, recordingMime, videoDuration } from "../lib/video";
import { NoteEditor } from "./notes/NoteCard";
import { Prompter } from "./record/Prompter";

// Stage 4: record. Film yourself dancing with your notes on screen (after a countdown, so there's time to get away
// from the computer), or upload a video. The music is recorded straight from the app, so takes sound clean and line up
// with the counts exactly. Watch takes back mirrored or slowed, and add notes that land on the count you're watching.

const COUNTDOWNS = [0, 3, 5, 10];
const SPEEDS = [0.5, 0.75, 1];

type Rec = { kind: "idle" } | { kind: "countdown"; left: number } | { kind: "recording"; since: number } | { kind: "saving" };

function useCamera(on: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let current: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        current = s;
        setStream(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.name === "NotAllowedError" ? "The browser wasn't allowed to use the camera. Allow it in the address bar, then try again." : "No camera found."));
    if (!navigator.mediaDevices) setError("This browser can't use a camera here.");
    return () => {
      cancelled = true;
      current?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
  }, [on]);
  return { stream, error };
}

function beep(high: boolean) {
  const ctx = engine.context();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = high ? 1320 : 880;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.15);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.2);
}

export default function RecordStage({ onNext, onEditCut }: { onNext: () => void; onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const { position, playing } = usePlayhead();
  const [mode, setMode] = useState<"camera" | "watch">(project.takes.length ? "watch" : "camera");
  const [takeId, setTakeId] = useState<string | null>(project.takes[project.takes.length - 1]?.id ?? null);
  const [countdown, setCountdown] = useState(3);
  const [fromStart, setFromStart] = useState(false);
  const [withMic, setWithMic] = useState(false);
  const [mirror, setMirror] = useState(true);
  const [rec, setRec] = useState<Rec>({ kind: "idle" });
  const [notice, setNotice] = useState<string | null>(null);
  const latest = useRef(project);
  latest.current = project;
  const duration = timelineDuration(project);
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const take = project.takes.find((t) => t.id === takeId) ?? null;
  const { stream: camera, error: cameraError } = useCamera(mode === "camera");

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

  const recorder = useRef<{ media: MediaRecorder; chunks: Blob[]; start: number; began: number; stopMic: () => void; mic: MediaStream | null } | null>(null);
  const timers = useRef<number[]>([]);

  async function startRecording() {
    if (!camera) return;
    engine.pause();
    engine.setRate(project, 1);
    const from = fromStart || position >= duration - 0.5 ? 0 : position;
    let mic: MediaStream | null = null;
    if (withMic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
      } catch {
        setNotice("The microphone wasn't allowed, so this take has the music only.");
      }
    }
    const steps = countdown;
    const go = () => {
      const { stream: music, stop: stopMic } = engine.recordStream(mic ?? undefined);
      const mixed = new MediaStream([...camera.getVideoTracks(), ...music.getAudioTracks()]);
      const mime = recordingMime();
      const media = new MediaRecorder(mixed, mime ? { mimeType: mime, videoBitsPerSecond: 5_000_000 } : undefined);
      const state = { media, chunks: [] as Blob[], start: from, began: 0, stopMic, mic };
      recorder.current = state;
      media.ondataavailable = (e) => e.data.size && state.chunks.push(e.data);
      media.onstart = () => {
        state.began = performance.now();
        state.start = engine.playing ? engine.position() : from;
      };
      media.onstop = () => void saveRecording(state);
      engine.play(latest.current, from);
      media.start(1000);
      setRec({ kind: "recording", since: Date.now() });
    };
    if (!steps) return go();
    setRec({ kind: "countdown", left: steps });
    beep(false);
    for (let i = 1; i <= steps; i++) {
      timers.current.push(window.setTimeout(() => {
        if (i === steps) {
          beep(true);
          go();
        } else {
          beep(false);
          setRec({ kind: "countdown", left: steps - i });
        }
      }, i * 1000));
    }
  }

  function stopRecording() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const state = recorder.current;
    engine.pause();
    if (!state || state.media.state === "inactive") return setRec({ kind: "idle" });
    setRec({ kind: "saving" });
    state.media.stop();
  }

  async function saveRecording(state: NonNullable<typeof recorder.current>) {
    state.stopMic();
    state.mic?.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    const blob = new Blob(state.chunks, { type: state.media.mimeType || "video/webm" });
    const measured = (performance.now() - state.began) / 1000;
    const length = (await videoDuration(blob)) || measured;
    const id = uid("t_");
    const fileKey = `take_${id}`;
    await saveFile(fileKey, blob);
    const count = latest.current.takes.length + 1;
    const newTake: Take = { id, name: `Take ${count}`, fileKey, mime: blob.type, duration: length, start: state.start, origin: "recorded", synced: "recorded", createdAt: Date.now() };
    commit((p) => ({ ...p, takes: [...p.takes, newTake] }));
    setTakeId(id);
    setMode("watch");
    setRec({ kind: "idle" });
  }

  // The music ending stops the recording.
  useEffect(() => {
    if (rec.kind === "recording" && !playing && Date.now() - rec.since > 500) stopRecording();
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- uploading and lining up ----
  const fileInput = useRef<HTMLInputElement>(null);
  const [syncing, setSyncing] = useState<string | null>(null);

  const lineUp = useCallback(async (target: Take, blob?: Blob) => {
    setSyncing(target.id);
    setNotice(null);
    try {
      const file = blob ?? (await loadFile(target.fileKey));
      if (!file) throw new Error("missing");
      const [video, cut] = await Promise.all([decodeVideoAudio(file, engine.context()), engine.render(latest.current)]);
      const { start, confidence } = findOffset(video, cut);
      if (confidence < CONFIDENT) {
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
  }, [commit]);

  async function upload(files: FileList | null) {
    for (const file of Array.from(files ?? [])) {
      if (!file.type.startsWith("video/")) continue;
      const id = uid("t_");
      const fileKey = `take_${id}`;
      await saveFile(fileKey, file);
      const newTake: Take = { id, name: file.name.replace(/\.[^.]+$/, ""), fileKey, mime: file.type, duration: await videoDuration(file), start: 0, origin: "uploaded", synced: "unsynced", createdAt: Date.now() };
      commit((p) => ({ ...p, takes: [...p.takes, newTake] }));
      setTakeId(id);
      setMode("watch");
      void lineUp(newTake, file);
    }
  }

  // ---- watching ----
  const video = useRef<HTMLVideoElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [videoTime, setVideoTime] = useState(0);
  const [videoPlaying, setVideoPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [draft, setDraft] = useState<{ on: Note["on"]; sourceId: string; songTime: number } | null>(null);

  useEffect(() => {
    if (mode !== "watch" || !take) return;
    let made: string | null = null;
    let cancelled = false;
    void loadFile(take.fileKey).then((blob) => {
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

  useEffect(() => {
    if (!video.current) return;
    video.current.playbackRate = speed;
    video.current.preservesPitch = true;
  }, [speed, url]);

  const watchTime = take ? take.start + videoTime : position;

  function addNote(on: Note["on"]) {
    if (!take) return;
    let time = take.start + (video.current?.currentTime ?? videoTime);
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
    commit((p) => ({ ...p, notes: [...p.notes, { id: uid("n_"), ...draft, text, author: getAuthor().trim() || "Choreographer", createdAt: now, updatedAt: now, takeId: take.id }] }));
    setDraft(null);
  }

  const nudge = (delta: number) => take && commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, start: Math.round((t.start + delta) * 100) / 100, synced: "manual" } : t)) }));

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
              <p className="video-empty">{project.takes.length ? "Pick a take on the right." : "No takes yet. Record one or upload a video."}</p>
            )}
            <Prompter
              project={project}
              blocks={blocks}
              time={prompterTime}
              draft={draft && (
                <div className="prompter-draft">
                  <span className="muted small">{draft.on === "lyric" ? "Note on this lyric" : `Note on ${momentLabel(blocks, project.countsPerPhrase, watchTime)}`}</span>
                  <NoteEditor placeholder="What to fix or try here" onSave={saveDraft} onCancel={() => setDraft(null)} />
                </div>
              )}
            />
          </div>

          <div className="record-controls">
            {mode === "camera" ? (
              <>
                <button className={`btn record-btn${busy ? " recording" : ""}`} onClick={() => (rec.kind === "idle" ? void startRecording() : stopRecording())} disabled={!camera || rec.kind === "saving"}>
                  <span className="record-icon" /> {rec.kind === "idle" ? "Record" : rec.kind === "countdown" ? "Cancel" : "Stop"}
                </button>
                <div className="seg" role="group" aria-label="Countdown">
                  <span className="seg-label">Countdown</span>
                  {COUNTDOWNS.map((c) => <button key={c} aria-pressed={countdown === c} disabled={busy} onClick={() => setCountdown(c)}>{c ? `${c}s` : "none"}</button>)}
                </div>
                <div className="seg" role="group" aria-label="Start from">
                  <span className="seg-label">Start</span>
                  <button aria-pressed={!fromStart} disabled={busy} onClick={() => setFromStart(false)}>at {momentLabel(blocks, project.countsPerPhrase, position) || formatTime(position)}</button>
                  <button aria-pressed={fromStart} disabled={busy} onClick={() => setFromStart(true)}>from the top</button>
                </div>
                <button className={`toggle${withMic ? " toggle-on" : ""}`} aria-pressed={withMic} disabled={busy} onClick={() => setWithMic(!withMic)} title="Also record your voice, e.g. counting out loud">Microphone</button>
                <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} onClick={() => setMirror(!mirror)}>Mirror <kbd>M</kbd></button>
                {rec.kind === "recording" && <span className="muted small">Recording… the music stops the take when it ends, or press Stop.</span>}
              </>
            ) : take ? (
              <>
                <button className="play-btn" aria-label={videoPlaying ? "Pause" : "Play"} onClick={() => (video.current?.paused ? void video.current.play() : video.current?.pause())}>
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
                  {SPEEDS.map((s) => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{s === 1 ? "1×" : s}</button>)}
                </div>
                <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} onClick={() => setMirror(!mirror)}>Mirror <kbd>M</kbd></button>
                <button className="btn btn-sm" onClick={() => addNote("count")} title="Add a note on the count you're watching (N)">Note on count <kbd>N</kbd></button>
                <button className="btn btn-sm" onClick={() => addNote("lyric")} title="Add a note on the lyric being sung (L)">Note on lyric <kbd>L</kbd></button>
              </>
            ) : null}
          </div>
          {notice && <p className="hint record-notice">{notice} <button className="link" onClick={() => setNotice(null)}>OK</button></p>}
        </section>

        <aside className="takes-panel" aria-label="Takes">
          <div className="takes-actions">
            <button className={`btn btn-sm${mode === "camera" ? " btn-primary" : ""}`} disabled={busy} onClick={() => { setMode("camera"); setDraft(null); }}><span className="record-icon small" /> New recording</button>
            <button className="btn btn-sm" disabled={busy} onClick={() => fileInput.current?.click()}><Icon name="cloud" size={15} /> Upload video</button>
            <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          </div>
          <h3 className="takes-title">Takes <span className="muted small">{project.takes.length}</span></h3>
          <ul className="takes-list">
            {[...project.takes].reverse().map((t) => {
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
                  </p>
                  {t.id === takeId && mode === "watch" && (
                    <div className="take-details" onClick={(e) => e.stopPropagation()}>
                      <p className="small">
                        Starts at <strong>{momentLabel(blocks, project.countsPerPhrase, Math.max(0, t.start)) || formatTime(t.start)}</strong>
                        <span className="muted"> ({syncing === t.id ? "lining up…" : { recorded: "recorded with the music", auto: "lined up by sound", manual: "lined up by hand", unsynced: "not lined up yet" }[t.synced]})</span>
                      </p>
                      <div className="row">
                        <span className="muted small grow">Line up</span>
                        <button className="btn btn-sm" onClick={() => nudge(-beatAt(project, Math.max(0, t.start)))} title="Move the video one count earlier against the music">−1 count</button>
                        <button className="btn btn-sm" onClick={() => nudge(-0.1)}>−0.1</button>
                        <button className="btn btn-sm" onClick={() => nudge(0.1)}>+0.1</button>
                        <button className="btn btn-sm" onClick={() => nudge(beatAt(project, Math.max(0, t.start)))} title="Move the video one count later against the music">+1 count</button>
                      </div>
                      {t.origin === "uploaded" && <button className="btn btn-sm" disabled={syncing !== null} onClick={() => void lineUp(t)}>Line up by sound again</button>}
                      <div className="row">
                        <a className="btn btn-sm" href={url ?? undefined} download={`${project.name} - ${t.name}.${extensionFor(t.mime)}`} aria-disabled={!url}><Icon name="download" size={15} /> Download</a>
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
          {!project.takes.length && <p className="muted small takes-empty">Takes you record or upload show up here. Notes you add while watching one are pinned to the count, so they also show up in Notes.</p>}
        </aside>
      </div>

      <footer className="cut-footer record-footer">
        <span className="muted small">{mode === "camera" ? "The music plays from the computer and is recorded straight into the video." : take ? `Watching ${take.name}: ${momentLabel(blocks, project.countsPerPhrase, clamp(watchTime, 0, duration))}` : ""}</span>
        <button className="btn btn-primary" onClick={onNext}>Blocking <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
