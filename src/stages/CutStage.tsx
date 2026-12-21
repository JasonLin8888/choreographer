import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { Transport, usePlayhead } from "../components/Transport";
import { encodeWav, engine } from "../lib/audio/engine";
import { clipDuration, clipEnd, snapSongTime, toSongTime } from "../lib/counts";
import { cutLength, fadeEverySong, lineUp, placeClip, placedStart, removeFromCut, resizeSilence, rowCount } from "../lib/cut";
import { makeClip, makeSilence } from "../lib/project";
import { useProject } from "../lib/store";
import type { Clip } from "../lib/types";
import { clamp, formatTime, uid } from "../lib/util";
import { ArrangePanel, FinishPanel, type CutDriveSave } from "./cut/Inspector";
import { CountsPanel, useTapping } from "./cut/Counts";
import { saveFolderName, saveToDrive } from "../lib/driveSync";
import { useGoogle } from "../lib/google/auth";
import { PAD, TRACK_H, Timeline, type Ghost, type HandleKind } from "./cut/Timeline";

// Stage 2: the music cut, in three steps. 1 Arrange: put the songs (trimmed on the Music page) in order, choose how
// each starts and ends (fades), and add silences; clips make room for each other, and a clip dragged onto the empty
// row plays at the same time as another. 2 Counts: check the counts Groovy found, or tap them in. 3 Finish: the length
// against the limit, and saving the cut. The timeline works the same in every step.

type Step = 1 | 2 | 3;
const STEPS: { step: Step; label: string }[] = [
  { step: 1, label: "Arrange" },
  { step: 2, label: "Counts" },
  { step: 3, label: "Finish" },
];

type SnapMode = "off" | "seconds" | "beats" | "phrase";

type Drag =
  | { kind: "bin"; item: Clip; x: number; y: number; fromX: number; fromY: number; ghost: Ghost | null }
  | { kind: "move"; clipId: string; grab: number; x0: number; y0: number; started: boolean; ghost: Ghost | null; clickTime: number }
  | { kind: "trim-in" | "trim-out" | "fade-in" | "fade-out" | "level-in" | "level-out"; clipId: string }
  | { kind: "playhead" };

const MAGNET_PX = 10;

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
  const clipboard = useRef<Clip | null>(null);
  const [ready, setReady] = useState(0); // bumps when songs finish decoding, to draw their waveforms
  const [exporting, setExporting] = useState(false);
  const [rate, setRate] = useState(engine.rate);
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const [driveSave, setDriveSave] = useState<CutDriveSave>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const { position, playing } = usePlayhead();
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

  const width = Math.max(duration + 60, 240) * pps;

  function goTo(next: Step) {
    if (tapper.tapping) tapper.stop();
    if (next !== 2 && engine.rate !== 1) engine.setRate(latest.current, 1);
    setStep(next);
  }

  // From step 1, ask before going past the counts: some choreographers don't need them.
  function next() {
    if (step === 1) setAsking(true);
    else if (step === 3) onNext();
    else goTo((step + 1) as Step);
  }

  // ---------- geometry and snapping ----------

  const locate = useCallback((clientX: number, clientY: number) => {
    const rect = lanesRef.current!.getBoundingClientRect();
    return { time: (clientX - rect.left - PAD) / pps, track: Math.floor((clientY - rect.top) / TRACK_H), inside: clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 8 && clientY <= rect.bottom + 8, top: rect.top };
  }, [pps]);

  // Edges that clips stick to: 0, the playhead, and the ends of every other clip.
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

  const stickRange = useCallback((start: number, length: number, exceptId: string | null, enabled: boolean) => {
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
      const { time } = locate(e.clientX, e.clientY);
      setDrag({ kind: "move", clipId: clip.id, grab: time - clip.start, x0: e.clientX, y0: e.clientY, started: false, ghost: null, clickTime: time });
    } else {
      checkpoint();
      setDrag({ kind, clipId: clip.id });
    }
  }

  function onBinDown(e: React.PointerEvent, item: Clip) {
    if (e.button !== 0) return;
    e.preventDefault();
    setDrag({ kind: "bin", item, x: e.clientX, y: e.clientY, fromX: e.clientX, fromY: e.clientY, ghost: null });
  }

  function onRulerDown(e: React.PointerEvent) {
    engine.seek(latest.current, locate(e.clientX, e.clientY).time);
    setDrag({ kind: "playhead" });
  }

  // ---------- while dragging ----------

  useEffect(() => {
    if (!drag) return;
    const free = (e: PointerEvent) => !e.shiftKey; // hold Shift to turn off sticking

    // Where a clip being dragged would land: sticking to nearby edges, then making room (see placeClip).
    function ghostFor(item: Clip, time: number, track: number, grab: number, e: PointerEvent): Ghost {
      const p = latest.current;
      const length = clipDuration(item);
      const t = item.silence ? 0 : clamp(track, 0, rowCount(p));
      const start = placedStart(p.clips, item, t, stickRange(time - grab, length, item.id, free(e)));
      const name = item.silence ? "Silence" : p.sources.find((s) => s.id === item.sourceId)?.name ?? "";
      return { track: t, start, duration: length, valid: true, name };
    }

    function onMove(e: PointerEvent) {
      const p = latest.current;
      const { time, track, inside, top } = locate(e.clientX, e.clientY);
      const next = ((): Drag | null => {
        const d = dragRef.current;
        if (!d) return d;
        if (d.kind === "playhead") {
          engine.seek(p, time);
          return d;
        }
        if (d.kind === "bin") {
          if (!inside || track < 0) return { ...d, x: e.clientX, y: e.clientY, ghost: null };
          return { ...d, x: e.clientX, y: e.clientY, ghost: ghostFor(d.item, time, track, 0, e) };
        }
        if (d.kind === "move") {
          const clip = p.clips.find((c) => c.id === d.clipId);
          if (!clip) return null;
          if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return d;
          return { ...d, started: true, ghost: ghostFor(clip, time, track, d.grab, e) };
        }
        const clip = p.clips.find((c) => c.id === d.clipId);
        if (!clip) return null;
        // A silence's right edge sets its length, and moves everything after it.
        if (clip.silence) {
          if (d.kind === "trim-out") update((proj) => resizeSilence(proj, clip.id, Math.round((time - clip.start) * 10) / 10));
          return d;
        }
        // Trims, fades and fade volumes change the clip as you drag.
        const source = p.sources.find((s) => s.id === clip.sourceId);
        if (!source) return null;
        const n = p.countsPerPhrase;
        const snapTo = (songTime: number) => {
          if (snap === "off" || !free(e)) return songTime;
          if (snap === "seconds") return Math.round(songTime);
          return snapSongTime(source, songTime, n, snap === "phrase");
        };
        const level = () => {
          const clipTop = top + clip.track * TRACK_H + 4;
          return Math.round(clamp(1 - (e.clientY - clipTop) / (TRACK_H - 8), 0, 0.95) * 20) / 20;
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
          patch = { fadeIn: Math.round(clamp(time - clip.start, 0, clipDuration(clip) - clip.fadeOut) * 10) / 10 };
        } else if (d.kind === "fade-out") {
          patch = { fadeOut: Math.round(clamp(clipEnd(clip) - time, 0, clipDuration(clip) - clip.fadeIn) * 10) / 10 };
        } else if (d.kind === "level-in") {
          patch = { fadeInFrom: level() };
        } else if (d.kind === "level-out") {
          patch = { fadeOutTo: level() };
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
      if (d.kind === "bin") {
        const clicked = Math.hypot(d.x - d.fromX, d.y - d.fromY) < 5;
        const item = { ...d.item, id: uid("c_") };
        // A click (not a drag) adds it to the end of the first row, right where the music so far ends.
        if (clicked) commit((proj) => ({ ...proj, clips: placeClip(proj.clips, item, 0, cutLength(proj)) }));
        else if (d.ghost) commit((proj) => ({ ...proj, clips: placeClip(proj.clips, item, d.ghost!.track, d.ghost!.start) }));
        else return;
        setSelectedId(item.id);
      }
      if (d.kind === "move") {
        const clip = p.clips.find((c) => c.id === d.clipId);
        if (!clip) return;
        // A click on a clip moves the playhead there.
        if (!d.started) engine.seek(p, d.clickTime);
        else if (d.ghost) {
          const g = d.ghost;
          commit((proj) => ({ ...proj, clips: placeClip(proj.clips, clip, g.track, g.start) }));
        }
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag?.kind, locate, stickRange, snap, update, commit]); // eslint-disable-line react-hooks/exhaustive-deps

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

  // A copy right after the clip (the clips after it make room).
  const duplicate = useCallback(() => {
    const clip = latest.current.clips.find((c) => c.id === selectedId);
    if (!clip) return;
    const copy = { ...clip, id: uid("c_") };
    commit((proj) => ({ ...proj, clips: placeClip(proj.clips, copy, clip.track, clipEnd(clip)) }));
    setSelectedId(copy.id);
  }, [commit, selectedId]);

  const copy = useCallback(() => {
    const clip = latest.current.clips.find((c) => c.id === selectedId);
    if (clip) clipboard.current = clip;
  }, [selectedId]);

  // Paste the copied clip at the playhead, on its row.
  const paste = useCallback(() => {
    const clip = clipboard.current;
    if (!clip) return;
    const pasted = { ...clip, id: uid("c_") };
    commit((proj) => ({ ...proj, clips: placeClip(proj.clips, pasted, clip.silence ? 0 : Math.min(clip.track, rowCount(proj)), engine.position()) }));
    setSelectedId(pasted.id);
  }, [commit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select")) return;
      if (e.key === " " && tapper.tapping) {
        e.preventDefault();
        if (!e.repeat) tapper.tap();
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === "c" && selectedId && !window.getSelection()?.toString()) copy();
      else if (mod && e.key === "v" && clipboard.current) { e.preventDefault(); paste(); }
      else if (mod && e.key === "d" && selectedId) { e.preventDefault(); duplicate(); }
      if (mod) return;
      if (target?.closest("button, summary") && e.key !== " ") return;
      if (e.key === " ") {
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (e.key === "s") split();
      else if (e.key === "Backspace" || e.key === "Delete") remove();
      else if (e.key === "Escape") {
        if (tapper.tapping) tapper.stop();
        else setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [split, remove, duplicate, copy, paste, selectedId, tapper]);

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
  // Lit only when every song really is faded in and out over 3 s, Smooth (it stops being lit as soon as one changes).
  const songClips = project.clips.filter((c) => !c.silence);
  const allFaded = songClips.length > 0 && songClips.every((c) => Math.abs(c.fadeIn - Math.min(3, (c.out - c.in) / 2)) < 1e-6 && Math.abs(c.fadeOut - Math.min(3, (c.out - c.in) / 2)) < 1e-6 && c.fadeInShape === "smooth" && c.fadeOutShape === "smooth" && !c.fadeInFrom && !c.fadeOutTo);
  const dragName = drag?.kind === "bin" && Math.hypot(drag.x - drag.fromX, drag.y - drag.fromY) >= 5 ? (drag.item.silence ? "Silence" : project.sources.find((s) => s.id === drag.item.sourceId)?.name) : null;
  return (
    <main className={`stage cut-stage cut-step-${step}${drag ? " is-dragging" : ""}`}>
      <nav className="cut-steps" aria-label="Steps of the music cut" data-tour="cut-steps">
        {STEPS.map((s) => (
          <button key={s.step} data-tour={`cut-step-${s.step}`} className={`cut-step${step === s.step ? " cut-step-on" : ""}${s.step < step ? " cut-step-done" : ""}`} aria-current={step === s.step ? "step" : undefined} disabled={s.step > 1 && !hasSongs} onClick={() => goTo(s.step)}>
            <span className="cut-step-number">{s.step}</span> {s.label}
          </button>
        ))}
      </nav>

      <section className="bin" aria-label="Songs and silence" data-tour="cut-bin">
        {project.sources.map((source) => (
          <div key={source.id} className="bin-card" onPointerDown={(e) => onBinDown(e, makeClip(source, 0, 0))} title="Click to add it to the end of the cut, or drag it onto the timeline">
            <span className="bin-grip" aria-hidden="true">⋮⋮</span>
            <span className="bin-name">{source.name}</span>
            <span className="muted small">{formatTime(clipDuration(makeClip(source, 0, 0)))}{usedCounts.get(source.id) ? ` · in the cut${usedCounts.get(source.id)! > 1 ? ` ${usedCounts.get(source.id)}×` : ""}` : ""}</span>
          </div>
        ))}
        <div className="bin-card bin-silence" data-tour="cut-silence" onPointerDown={(e) => onBinDown(e, makeSilence(0, 1))} title="Drag to the start, between songs, or to the end. Click to put it at the end.">
          <span className="bin-grip" aria-hidden="true">⋮⋮</span>
          <span className="bin-name">Silence</span>
          <span className="muted small">Default 1 s (change it after) · drag it into the cut</span>
        </div>
        <button className="bin-add" onClick={onAddMusic}><Icon name="plus" size={16} /> Add or trim music</button>
      </section>

      <div className="toolbar">
        {step === 1 && (
          <>
            <div className="seg" role="group" aria-label="Snap trims to">
              <span className="seg-label">Snap trims to</span>
              {(["off", "seconds", "beats", "phrase"] as SnapMode[]).map((m) => (
                <button key={m} aria-pressed={snap === m} onClick={() => setSnap(m)}>{m === "off" ? "Off" : m === "seconds" ? "Seconds" : m === "beats" ? "Beats" : "Count 1"}</button>
              ))}
            </div>
            <Info side="bottom">When you drag a clip's ends, they stick to whole seconds, to beats, or to the count 1 of a {project.countsPerPhrase}-count. Off trims anywhere. Hold Shift while dragging to trim freely.</Info>
            <span className="cut-quick" data-tour="cut-quick">
              <button className="btn btn-sm" disabled={!hasSongs} onClick={() => commit((p) => lineUp(p, 0))} title="Put the clips on the first row back to back, in order">Line up end to end</button>
              <button className="btn btn-sm" disabled={!hasSongs} onClick={() => commit((p) => lineUp(p, 1))} title="Line them up with 1 second between each">1 s gaps</button>
              <button className="btn btn-sm" disabled={!hasSongs} onClick={() => commit((p) => lineUp(p, 3))} title="Line them up with 3 seconds between each">3 s gaps</button>
              <button className={`btn btn-sm${allFaded ? " btn-accent" : ""}`} aria-pressed={allFaded} disabled={!hasSongs} onClick={() => commit((p) => fadeEverySong(p, 3, "smooth"))} title="Every song fades in and out over 3 seconds, Smooth. Change any of them after.">Fade every song (3 s, smooth)</button>
            </span>
          </>
        )}
        {step === 2 && <span className="muted small">Long lines are count 1s. Before a song's first 1 is its intro, which isn't counted.</span>}
        {step === 3 && <span className="muted small">You can still move, trim and fade clips here.</span>}
        <span className="grow" />
        <label className="zoom">
          <span className="seg-label">Zoom</span>
          <input type="range" min={6} max={160} value={pps} onChange={(e) => setPps(Number(e.target.value))} />
        </label>
      </div>

      <div className="editor">
        <div className="timeline-scroll" data-tour="cut-timeline">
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
            fades
            lanesRef={lanesRef}
            onHandle={onHandle}
            onRulerDown={onRulerDown}
            onBackground={() => setSelectedId(null)}
          />
          {project.clips.length === 0 && <p className="timeline-empty">Click a song above to add it</p>}
        </div>
        <aside className="inspector" data-tour="cut-inspector">
          {step === 1 && <ArrangePanel project={project} clip={selected} source={selectedSource} position={position} onSplit={split} onDelete={remove} onDuplicate={duplicate} onCopy={copy} />}
          {step === 2 && <CountsPanel project={project} clip={selected} position={position} playing={playing} rate={rate} tapper={tapper} />}
          {step === 3 && <FinishPanel project={project} selected={selected} onDelete={remove} onExport={() => void exportCut()} exporting={exporting} onSaveToDrive={signedIn ? () => void saveCutToDrive() : undefined} driveSave={driveSave} />}
        </aside>
      </div>

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={(t) => engine.seek(project, t)} />
        {step > 1 && <button className="btn" onClick={() => goTo((step - 1) as Step)}>Back</button>}
        <button className="btn btn-primary" disabled={!hasSongs} onClick={next}>{step === 3 ? "Save & add notes" : `Next: ${STEPS[step].label.toLowerCase()}`} <Icon name="arrow" /></button>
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
              <button className="btn btn-primary" onClick={() => { setAsking(false); commit((p) => ({ ...p, countsChecked: true })); goTo(2); engine.play(latest.current, 0); }}><Icon name="play" size={15} /> Play it with the counts</button>
              <button className="btn" onClick={() => {
                setAsking(false);
                commit((p) => ({ ...p, countsChecked: true }));
                goTo(2);
                const first = latest.current.clips.filter((c) => !c.silence).sort((a, b) => a.start - b.start)[0];
                if (first) {
                  setSelectedId(first.id);
                  tapper.start(latest.current, first);
                }
              }}>Tap them myself</button>
              <button className="btn" onClick={() => { setAsking(false); commit((p) => ({ ...p, countsChecked: true })); goTo(3); }}>Looks fine, skip</button>
            </div>
          </div>
        </div>
      )}

      {dragName && drag?.kind === "bin" && (
        <div className="drag-card" style={{ left: drag.x + 12, top: drag.y + 12 }}>{dragName}</div>
      )}
    </main>
  );
}
