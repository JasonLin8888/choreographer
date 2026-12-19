import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Transport, usePlayhead } from "../components/Transport";
import { encodeWav, engine } from "../lib/audio/engine";
import { clipDuration, clipEnd, snapSongTime, toSongTime } from "../lib/counts";
import { compactTracks, cutLength, insertSilence, removeFromCut, resizeSilence, rowCount, silenceSpots } from "../lib/cut";
import { makeClip } from "../lib/project";
import { useProject } from "../lib/store";
import type { Clip, Project } from "../lib/types";
import { clamp, formatTime, uid } from "../lib/util";
import { ArrangePanel, FadePanel, FinishPanel, type CutDriveSave } from "./cut/Inspector";
import { CountsPanel, useTapping } from "./cut/Counts";
import { saveFolderName, saveToDrive } from "../lib/driveSync";
import { useGoogle } from "../lib/google/auth";
import { PAD, TRACK_H, Timeline, type Ghost, type HandleKind } from "./cut/Timeline";

// Stage 2: the music cut, in four steps. 1 Arrange: put the songs (trimmed on the Music page) in order, on more than
// one row when they overlap. 2 Starts and ends: fades, with a length and a shape. 3 Counts: check the counts Groovy
// found, or tap them in. 4 Silence and finish: silences, the length against the limit, and saving the cut.

type Step = 1 | 2 | 3 | 4;
const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "Arrange" },
  { step: 2, label: "Starts and ends" },
  { step: 3, label: "Counts" },
  { step: 4, label: "Silence and finish" },
];

type SnapMode = "off" | "seconds" | "beats" | "phrase";

type Drag =
  | { kind: "bin"; sourceId: string; x: number; y: number; fromX: number; fromY: number; ghost: Ghost | null }
  | { kind: "silence"; x: number; y: number; fromX: number; fromY: number; at: number | null }
  | { kind: "move"; clipId: string; grab: number; x0: number; y0: number; started: boolean; ghost: Ghost | null }
  | { kind: "trim-in" | "trim-out" | "fade-in" | "fade-out"; clipId: string }
  | { kind: "playhead" };

const MAGNET_PX = 10;
const SILENCE_SNAP_PX = 60;

function overlaps(project: Project, track: number, start: number, end: number, exceptId?: string) {
  return project.clips.some((c) => c.id !== exceptId && c.track === track && start < clipEnd(c) - 0.001 && end > c.start + 0.001);
}

export default function CutStage({ onNext, onAddMusic }: { onNext: () => void; onAddMusic: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit, update, checkpoint } = useProject.getState();
  const [step, setStep] = useState<Step>(1);
  const [asking, setAsking] = useState(false); // "Do you want to check the counts?"
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snap, setSnap] = useState<SnapMode>("off");
  const [pps, setPps] = useState(24); // pixels per second
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  const [ready, setReady] = useState(0); // bumps when songs finish decoding, to draw their waveforms
  const [exporting, setExporting] = useState(false);
  const [rate, setRate] = useState(engine.rate);
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const [driveSave, setDriveSave] = useState<CutDriveSave>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const { position } = usePlayhead();
  const tapper = useTapping();
  const duration = cutLength(project);
  const rows = rowCount(project);
  const selected = project.clips.find((c) => c.id === selectedId) ?? null;
  const selectedSource = selected ? project.sources.find((s) => s.id === selected.sourceId) ?? null : null;
  const latest = useRef(project);
  latest.current = project;

  // Decode the songs so their waveforms can be drawn and played.
  useEffect(() => {
    let alive = true;
    Promise.all(project.sources.map((s) => engine.load(s))).then(() => alive && setReady((r) => r + 1));
    return () => { alive = false; };
  }, [project.sources]);

  // Keep what's playing in step with edits (but not while tapping, which changes the counts, not the sound).
  useEffect(() => { if (!tapper.tapping) engine.refresh(latest.current); }, [project.clips, project.sources]); // eslint-disable-line react-hooks/exhaustive-deps

  // Speed is for checking counts; back to normal speed on the way out.
  useEffect(() => {
    const unsubscribe = engine.subscribe(() => setRate(engine.rate));
    return () => { unsubscribe(); };
  }, []);
  useEffect(() => () => engine.setRate(latest.current, 1), []);

  // Steps 2 and 3 work on one song at a time: start with the first one.
  useEffect(() => {
    if (step !== 2 && step !== 3) return;
    const current = latest.current.clips.find((c) => c.id === selectedId);
    if (current && !current.silence) return;
    const first = latest.current.clips.filter((c) => !c.silence).sort((a, b) => a.start - b.start)[0];
    setSelectedId(first?.id ?? null);
  }, [step]); // eslint-disable-line react-hooks/exhaustive-deps

  const width = Math.max(duration + 60, 240) * pps;

  function goTo(next: Step) {
    if (tapper.tapping) tapper.stop();
    if (next !== 3 && engine.rate !== 1) engine.setRate(latest.current, 1);
    setStep(next);
  }

  // From step 2, ask before going past the counts: some choreographers don't need them.
  function next() {
    if (step === 2) setAsking(true);
    else if (step === 4) onNext();
    else goTo((step + 1) as Step);
  }

  // ---------- geometry and snapping ----------

  const locate = useCallback((clientX: number, clientY: number) => {
    const rect = lanesRef.current!.getBoundingClientRect();
    return { time: (clientX - rect.left - PAD) / pps, track: Math.floor((clientY - rect.top) / TRACK_H), inside: clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 8 && clientY <= rect.bottom + TRACK_H };
  }, [pps]);

  // Edges that blocks stick to: 0, the playhead, and the ends of every other block.
  const magnetize = useCallback((value: number, exceptId: string | null, enabled: boolean) => {
    if (!enabled) return { value, hit: false };
    const p = latest.current;
    const candidates = [0, engine.position(), ...p.clips.filter((c) => c.id !== exceptId).flatMap((c) => [c.start, clipEnd(c)])];
    let best = value;
    let distance = MAGNET_PX / pps;
    for (const c of candidates) {
      if (Math.abs(c - value) < distance) {
        distance = Math.abs(c - value);
        best = c;
      }
    }
    return { value: best, hit: best !== value };
  }, [pps]);

  const placeRange = useCallback((start: number, length: number, exceptId: string | null, enabled: boolean) => {
    const a = magnetize(start, exceptId, enabled);
    const b = magnetize(start + length, exceptId, enabled);
    if (a.hit && (!b.hit || Math.abs(a.value - start) <= Math.abs(b.value - start - length))) return Math.max(0, a.value);
    if (b.hit) return Math.max(0, b.value - length);
    return Math.max(0, start);
  }, [magnetize]);

  // ---------- starting drags ----------

  function onHandle(e: React.PointerEvent, clip: Clip, kind: HandleKind) {
    if (e.button !== 0) return;
    e.preventDefault();
    setSelectedId(clip.id);
    if (kind === "move") {
      if (clip.silence || step !== 1) return; // blocks are moved in step 1; silences stay where they were put
      const { time } = locate(e.clientX, e.clientY);
      setDrag({ kind: "move", clipId: clip.id, grab: time - clip.start, x0: e.clientX, y0: e.clientY, started: false, ghost: null });
    } else {
      checkpoint();
      setDrag({ kind, clipId: clip.id });
    }
  }

  function onBinDown(e: React.PointerEvent, sourceId: string) {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag({ kind: "bin", sourceId, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, ghost: null });
  }

  function onSilenceDown(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag({ kind: "silence", x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, at: null });
  }

  function onRulerDown(e: React.PointerEvent) {
    engine.seek(latest.current, locate(e.clientX, e.clientY).time);
    setDrag({ kind: "playhead" });
  }

  // ---------- while dragging ----------

  useEffect(() => {
    if (!drag) return;
    const free = (e: PointerEvent) => !e.shiftKey; // hold Shift to place freely

    function onMove(e: PointerEvent) {
      const p = latest.current;
      const { time, track, inside } = locate(e.clientX, e.clientY);
      const next = ((): Drag | null => {
        const d = dragRef.current;
        if (!d) return d;
        if (d.kind === "playhead") {
          engine.seek(p, time);
          return d;
        }
        if (d.kind === "silence") {
          if (!inside) return { ...d, x: e.clientX, y: e.clientY, at: null };
          const spots = silenceSpots(p);
          const nearest = spots.reduce((best, t) => (Math.abs(t - time) < Math.abs(best - time) ? t : best), spots[0]);
          return { ...d, x: e.clientX, y: e.clientY, at: Math.abs(nearest - time) * pps < SILENCE_SNAP_PX ? nearest : null };
        }
        if (d.kind === "bin") {
          const source = p.sources.find((s) => s.id === d.sourceId);
          if (!source || !inside || track < 0) return { ...d, x: e.clientX, y: e.clientY, ghost: null };
          const length = clipDuration(makeClip(source, 0, 0));
          const t = Math.min(track, rowCount(p));
          const start = placeRange(time, length, null, free(e));
          const valid = !overlaps(p, t, start, start + length);
          return { ...d, x: e.clientX, y: e.clientY, ghost: { track: t, start, duration: length, valid, name: source.name } };
        }
        if (d.kind === "move") {
          const clip = p.clips.find((c) => c.id === d.clipId);
          if (!clip) return null;
          if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return d;
          const length = clipDuration(clip);
          const t = clamp(track, 0, rowCount(p));
          const start = placeRange(time - d.grab, length, clip.id, free(e));
          const source = p.sources.find((s) => s.id === clip.sourceId);
          const valid = !overlaps(p, t, start, start + length, clip.id);
          return { ...d, started: true, ghost: { track: t, start, duration: length, valid, name: source?.name ?? "" } };
        }
        const clip = p.clips.find((c) => c.id === d.clipId);
        if (!clip) return null;
        // A silence's right edge sets its length, and moves everything after it.
        if (clip.silence) {
          if (d.kind === "trim-out") update((proj) => resizeSilence(proj, clip.id, Math.round((time - clip.start) * 10) / 10));
          return d;
        }
        // Trims and fades change the block as you drag.
        const source = p.sources.find((s) => s.id === clip.sourceId);
        if (!source) return null;
        const n = p.countsPerPhrase;
        const snapTo = (songTime: number) => {
          if (snap === "off" || !free(e)) return songTime;
          if (snap === "seconds") return Math.round(songTime);
          return snapSongTime(source, songTime, n, snap === "phrase");
        };
        let patch: Partial<Clip> = {};
        if (d.kind === "trim-in") {
          let songIn = snapTo(toSongTime(clip, time));
          const prevEnd = Math.max(0, ...p.clips.filter((c) => c.track === clip.track && c.id !== clip.id && clipEnd(c) <= clip.start + 0.001).map(clipEnd));
          const minIn = Math.max(0, clip.in - (clip.start - prevEnd));
          songIn = clamp(songIn, minIn, clip.out - 0.1);
          patch = { in: songIn, start: clip.start + (songIn - clip.in) };
        } else if (d.kind === "trim-out") {
          let songOut = snapTo(toSongTime(clip, time));
          const nextStart = Math.min(Infinity, ...p.clips.filter((c) => c.track === clip.track && c.id !== clip.id && c.start >= clipEnd(clip) - 0.001).map((c) => c.start));
          songOut = clamp(songOut, clip.in + 0.1, Math.min(source.duration, clip.in + (nextStart - clip.start)));
          patch = { out: songOut };
        } else if (d.kind === "fade-in") {
          const fade = clamp(time - clip.start, 0, clipDuration(clip) - clip.fadeOut);
          patch = { fadeIn: Math.round(fade * 10) / 10 };
        } else if (d.kind === "fade-out") {
          const fade = clamp(clipEnd(clip) - time, 0, clipDuration(clip) - clip.fadeIn);
          patch = { fadeOut: Math.round(fade * 10) / 10 };
        }
        update((proj) => ({ ...proj, clips: proj.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)) }));
        return d;
      })();
      if (next !== dragRef.current) setDrag(next);
    }

    function onUp() {
      const d = dragRef.current;
      setDrag(null);
      if (!d) return;
      const p = latest.current;
      const clicked = (d.kind === "bin" || d.kind === "silence") && Math.hypot(d.x - d.fromX, d.y - d.fromY) < 5;
      if (d.kind === "bin" && !clicked && d.ghost?.valid) {
        const source = p.sources.find((s) => s.id === d.sourceId)!;
        const clip = makeClip(source, d.ghost.track, d.ghost.start);
        commit((proj) => ({ ...proj, clips: compactTracks([...proj.clips, clip]) }));
        setSelectedId(clip.id);
      }
      // A click (not a drag) on a song adds it to the end of the first row, right where the music so far ends.
      if (d.kind === "bin" && clicked) {
        const source = p.sources.find((s) => s.id === d.sourceId)!;
        const clip = makeClip(source, 0, cutLength(p));
        commit((proj) => ({ ...proj, clips: [...proj.clips, clip] }));
        setSelectedId(clip.id);
      }
      if (d.kind === "silence") {
        const at = clicked ? cutLength(p) : d.at;
        if (at !== null) {
          const result = insertSilence(p, at, 1);
          commit(() => result.project);
          setSelectedId(result.id);
        }
      }
      if (d.kind === "move" && d.started && d.ghost?.valid) {
        const g = d.ghost;
        commit((proj) => ({ ...proj, clips: compactTracks(proj.clips.map((c) => (c.id === d.clipId ? { ...c, start: g.start, track: g.track } : c))) }));
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag?.kind, locate, magnetize, placeRange, snap, update, commit]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- editing ----------

  const split = useCallback(() => {
    const p = latest.current;
    const at = engine.position();
    const inside = (c: Clip) => !c.silence && at > c.start + 0.05 && at < clipEnd(c) - 0.05;
    const target = (selected && inside(selected) ? selected : null) ?? [...p.clips].filter(inside).sort((a, b) => b.start - a.start)[0];
    if (!target) return;
    const cut = toSongTime(target, at);
    const second: Clip = { ...target, id: uid("c_"), start: at, in: cut, fadeIn: 0 };
    commit((proj) => ({ ...proj, clips: proj.clips.flatMap((c) => (c.id === target.id ? [{ ...c, out: cut, fadeOut: 0 }, second] : [c])) }));
    setSelectedId(second.id);
  }, [commit, selected]);

  const remove = useCallback(() => {
    if (!selectedId) return;
    commit((proj) => removeFromCut(proj, selectedId));
    setSelectedId(null);
  }, [commit, selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select")) return;
      if (e.key === " " && tapper.tapping) {
        e.preventDefault();
        if (!e.repeat) tapper.tap();
        return;
      }
      if (target?.closest("button, summary") && e.key !== " ") return;
      if (e.key === " ") {
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (e.key === "s" && !e.metaKey && !e.ctrlKey && step === 1) split();
      else if ((e.key === "Backspace" || e.key === "Delete") && (step === 1 || step === 4)) remove();
      else if (e.key === "Escape") {
        if (tapper.tapping) tapper.stop();
        else setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [split, remove, step, tapper]);

  async function exportCut() {
    setExporting(true);
    try {
      const rendered = await engine.render(latest.current);
      const url = URL.createObjectURL(encodeWav(rendered));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${latest.current.name} - music cut.wav`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } finally {
      setExporting(false);
    }
  }

  // The finished cut, saved as a WAV in the dance's Drive folder ("Music cut"), so the troupe can download it.
  async function saveCutToDrive() {
    setExporting(true);
    setDriveSave({ kind: "saving", fraction: 0 });
    try {
      const wav = encodeWav(await engine.render(latest.current));
      const name = `${latest.current.name} - music cut.wav`;
      await saveToDrive(wav, name, "cut", (fraction) => setDriveSave({ kind: "saving", fraction }));
      setDriveSave({ kind: "saved", name, folder: saveFolderName("cut") });
    } catch (e) {
      setDriveSave({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      setExporting(false);
    }
  }

  const binGhostSource = drag?.kind === "bin" ? project.sources.find((s) => s.id === drag.sourceId) : null;
  const timelineGhost = drag && (drag.kind === "bin" || drag.kind === "move") ? drag.ghost : null;
  const usedCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of project.clips) counts.set(c.sourceId, (counts.get(c.sourceId) ?? 0) + 1);
    return counts;
  }, [project.clips]);
  const songsInCut = useMemo(() => {
    const seen = new Map<string, string>();
    for (const c of [...project.clips].sort((a, b) => a.start - b.start)) {
      const s = project.sources.find((x) => x.id === c.sourceId);
      if (s && !seen.has(s.id)) seen.set(s.id, `${s.name}: ${s.bpm} BPM`);
    }
    return [...seen.values()];
  }, [project.clips, project.sources]);

  const hasSongs = project.clips.some((c) => !c.silence);
  return (
    <main className={`stage cut-stage cut-step-${step}${drag ? " is-dragging" : ""}`}>
      <nav className="cut-steps" aria-label="Steps of the music cut">
        {STEPS.map((s) => (
          <button key={s.step} className={`cut-step${step === s.step ? " cut-step-on" : ""}${s.step < step ? " cut-step-done" : ""}`} aria-current={step === s.step ? "step" : undefined} disabled={s.step > 1 && !hasSongs} onClick={() => goTo(s.step)}>
            <span className="cut-step-number">{s.step}</span> {s.label}
          </button>
        ))}
      </nav>

      {step === 1 && (
        <section className="bin" aria-label="Songs">
          {project.sources.map((source) => (
            <div key={source.id} className="bin-card" onPointerDown={(e) => onBinDown(e, source.id)} title="Click to add it to the end of the cut, or drag it onto the timeline">
              <span className="bin-grip" aria-hidden="true">⋮⋮</span>
              <span className="bin-name">{source.name}</span>
              <span className="muted small">{formatTime(clipDuration(makeClip(source, 0, 0)))}{usedCounts.get(source.id) ? ` · in the cut${usedCounts.get(source.id)! > 1 ? ` ${usedCounts.get(source.id)}×` : ""}` : ""}</span>
            </div>
          ))}
          <button className="bin-add" onClick={onAddMusic}><Icon name="plus" size={16} /> Add or trim music</button>
        </section>
      )}
      {step === 4 && (
        <section className="bin" aria-label="Silence">
          <div className="bin-card bin-silence" onPointerDown={onSilenceDown} title="Drag to the start, between songs, or to the end. Click to put it at the end.">
            <span className="bin-grip" aria-hidden="true">⋮⋮</span>
            <span className="bin-name">Silence</span>
            <span className="muted small">1 s · drag it into the cut</span>
          </div>
        </section>
      )}

      <div className="toolbar">
        {step === 1 && (
          <>
            <div className="seg" role="group" aria-label="Snap trims to">
              <span className="seg-label">Snap trims to</span>
              {(["off", "seconds", "beats", "phrase"] as SnapMode[]).map((m) => (
                <button key={m} aria-pressed={snap === m} onClick={() => setSnap(m)}>{m === "off" ? "Off" : m === "seconds" ? "Seconds" : m === "beats" ? "Beats" : "Count 1"}</button>
              ))}
            </div>
            <button className="btn btn-sm" onClick={split} title="Split at the playhead (S)"><Icon name="scissors" size={15} /> Split</button>
          </>
        )}
        {step === 2 && <span className="muted small">Click a song, then choose how it starts and ends. You can also drag the small dots at the top corners of a block.</span>}
        {step === 3 && <span className="muted small">Long lines are count 1s. Before a song's first 1 is its intro, which isn't counted.</span>}
        {step === 4 && <span className="muted small">Drag “Silence” into the cut. Drag a silence's right edge to change how long it is.</span>}
        <span className="grow" />
        <label className="zoom">
          <span className="seg-label">Zoom</span>
          <input type="range" min={6} max={160} value={pps} onChange={(e) => setPps(Number(e.target.value))} />
        </label>
      </div>

      <div className="editor">
        <div className="timeline-scroll">
          <Timeline
            project={project}
            pps={pps}
            width={width}
            selectedId={selectedId}
            movingId={drag?.kind === "move" && drag.started ? drag.clipId : null}
            ghost={timelineGhost}
            position={position}
            ready={ready}
            rows={rows}
            fades={step === 2}
            insertAt={drag?.kind === "silence" ? drag.at : null}
            lanesRef={lanesRef}
            onHandle={onHandle}
            onRulerDown={onRulerDown}
            onBackground={() => setSelectedId(null)}
          />
          {project.clips.length === 0 && <p className="timeline-empty">Click a song above to add it</p>}
        </div>
        <aside className="inspector">
          {step === 1 && <ArrangePanel project={project} clip={selected} source={selectedSource} position={position} onSplit={split} onDelete={remove} />}
          {step === 2 && <FadePanel clip={selected} source={selectedSource} />}
          {step === 3 && <CountsPanel project={project} clip={selected} position={position} rate={rate} tapper={tapper} />}
          {step === 4 && <FinishPanel project={project} selected={selected} onDelete={remove} onExport={() => void exportCut()} exporting={exporting} onSaveToDrive={signedIn ? () => void saveCutToDrive() : undefined} driveSave={driveSave} />}
        </aside>
      </div>

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={(t) => engine.seek(project, t)} />
        {step > 1 && <button className="btn" onClick={() => goTo((step - 1) as Step)}>Back</button>}
        <button className="btn btn-primary" disabled={!hasSongs} onClick={next}>{step === 4 ? "Save & add notes" : `Next: ${STEPS[step].label.toLowerCase()}`} <Icon name="arrow" /></button>
      </footer>

      {asking && (
        <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && setAsking(false)}>
          <div className="modal counts-ask" role="dialog" aria-label="Check the counts">
            <header className="modal-head">
              <h2>Do you want to check the counts?</h2>
              <button className="icon-btn" aria-label="Close" onClick={() => setAsking(false)}><Icon name="x" /></button>
            </header>
            <p className="muted">Groovy found the beat of each song and numbered the {project.countsPerPhrase}-counts. They're usually right, but not always.</p>
            <ul className="hint">{songsInCut.map((s) => <li key={s}>{s}</li>)}</ul>
            <div className="counts-ask-choices">
              <button className="btn btn-primary" onClick={() => { setAsking(false); commit((p) => ({ ...p, countsChecked: true })); goTo(3); engine.play(latest.current, 0); }}><Icon name="play" size={15} /> Play it with the counts</button>
              <button className="btn" onClick={() => {
                setAsking(false);
                commit((p) => ({ ...p, countsChecked: true }));
                goTo(3);
                const first = latest.current.clips.filter((c) => !c.silence).sort((a, b) => a.start - b.start)[0];
                if (first) {
                  setSelectedId(first.id);
                  tapper.start(latest.current, first);
                }
              }}>Tap them myself</button>
              <button className="btn" onClick={() => { setAsking(false); commit((p) => ({ ...p, countsChecked: true })); goTo(4); }}>Looks fine, skip</button>
            </div>
          </div>
        </div>
      )}

      {binGhostSource && drag?.kind === "bin" && (
        <div className="drag-card" style={{ left: drag.x + 12, top: drag.y + 12 }}>{binGhostSource.name}</div>
      )}
      {drag?.kind === "silence" && Math.hypot(drag.x - drag.fromX, drag.y - drag.fromY) >= 5 && (
        <div className="drag-card" style={{ left: drag.x + 12, top: drag.y + 12 }}>Silence</div>
      )}
    </main>
  );
}
