import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Transport, usePlayhead } from "../components/Transport";
import { encodeWav, engine } from "../lib/audio/engine";
import { beatLength, clipDuration, clipEnd, snapSongTime, timelineDuration, toSongTime } from "../lib/counts";
import { makeClip } from "../lib/project";
import { useProject } from "../lib/store";
import type { Clip, CountsPerPhrase, Project } from "../lib/types";
import { clamp, formatTime, uid } from "../lib/util";
import { Inspector, type CutDriveSave } from "./cut/Inspector";
import { saveFolderName, saveToDrive } from "../lib/driveSync";
import { useGoogle } from "../lib/google/auth";
import { PAD, TRACK_H, Timeline, type Ghost, type HandleKind } from "./cut/Timeline";

// Stage 2: the music cut. Songs sit in a bin at the top; drag them onto tracks, trim them on the counts, line them up
// back to back, fade and balance them, and export the result.

type SnapMode = "off" | "beats" | "phrase";

type Drag =
  | { kind: "bin"; sourceId: string; x: number; y: number; fromX: number; fromY: number; ghost: Ghost | null }
  | { kind: "move"; clipId: string; grab: number; x0: number; y0: number; started: boolean; ghost: Ghost | null }
  | { kind: "trim-in" | "trim-out" | "fade-in" | "fade-out"; clipId: string }
  | { kind: "playhead" };

const MAGNET_PX = 10;

function overlaps(project: Project, track: number, start: number, end: number, exceptId?: string) {
  return project.clips.some((c) => c.id !== exceptId && c.track === track && start < clipEnd(c) - 0.001 && end > c.start + 0.001);
}

export default function CutStage({ onNext, onAddMusic }: { onNext: () => void; onAddMusic: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit, update, checkpoint } = useProject.getState();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [snap, setSnap] = useState<SnapMode>("phrase");
  const [magnet, setMagnet] = useState(true);
  const [pps, setPps] = useState(24); // pixels per second
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  const [ready, setReady] = useState(0); // bumps when songs finish decoding, to draw their waveforms
  const [exporting, setExporting] = useState(false);
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const [driveSave, setDriveSave] = useState<CutDriveSave>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const { position } = usePlayhead();
  const duration = timelineDuration(project);
  const selected = project.clips.find((c) => c.id === selectedId) ?? null;
  const latest = useRef(project);
  latest.current = project;

  // Decode the songs so their waveforms can be drawn and played.
  useEffect(() => {
    let alive = true;
    Promise.all(project.sources.map((s) => engine.load(s))).then(() => alive && setReady((r) => r + 1));
    return () => { alive = false; };
  }, [project.sources]);

  // Keep what's playing in step with edits.
  useEffect(() => { engine.refresh(latest.current); }, [project.clips, project.sources, project.countsPerPhrase]);

  const width = Math.max(duration + 60, 240) * pps;

  // ---------- geometry and snapping ----------

  const locate = useCallback((clientX: number, clientY: number) => {
    const rect = lanesRef.current!.getBoundingClientRect();
    return { time: (clientX - rect.left - PAD) / pps, track: Math.floor((clientY - rect.top) / TRACK_H), inside: clientX >= rect.left && clientX <= rect.right && clientY >= rect.top - 8 && clientY <= rect.bottom + TRACK_H };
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
        if (d.kind === "bin") {
          const source = p.sources.find((s) => s.id === d.sourceId);
          if (!source || !inside || track < 0) return { ...d, x: e.clientX, y: e.clientY, ghost: null };
          const t = Math.min(track, p.trackCount);
          const start = placeRange(time, source.duration, null, magnet && free(e));
          const valid = !overlaps(p, t, start, start + source.duration);
          return { ...d, x: e.clientX, y: e.clientY, ghost: { track: t, start, duration: source.duration, valid, name: source.name } };
        }
        if (d.kind === "move") {
          const clip = p.clips.find((c) => c.id === d.clipId);
          if (!clip) return null;
          if (!d.started && Math.hypot(e.clientX - d.x0, e.clientY - d.y0) < 4) return d;
          const length = clipDuration(clip);
          const t = clamp(track, 0, p.trackCount);
          const start = placeRange(time - d.grab, length, clip.id, magnet && free(e));
          const source = p.sources.find((s) => s.id === clip.sourceId);
          const valid = !overlaps(p, t, start, start + length, clip.id);
          return { ...d, started: true, ghost: { track: t, start, duration: length, valid, name: source?.name ?? "" } };
        }
        // Trims and fades change the clip as you drag.
        const clip = p.clips.find((c) => c.id === d.clipId);
        const source = clip && p.sources.find((s) => s.id === clip.sourceId);
        if (!clip || !source) return null;
        const beat = beatLength(source);
        const n = p.countsPerPhrase;
        const snapping = snap !== "off" && free(e);
        let patch: Partial<Clip> = {};
        if (d.kind === "trim-in") {
          let songIn = toSongTime(clip, time);
          if (snapping) songIn = snapSongTime(source, songIn, n, snap === "phrase");
          let start = clip.start + (songIn - clip.in);
          if (!snapping) {
            start = magnetize(start, clip.id, magnet && free(e)).value;
            songIn = clip.in + (start - clip.start);
          }
          const prevEnd = Math.max(0, ...p.clips.filter((c) => c.track === clip.track && c.id !== clip.id && clipEnd(c) <= clip.start + 0.001).map(clipEnd));
          const minIn = Math.max(0, clip.in - (clip.start - prevEnd));
          songIn = clamp(songIn, minIn, clip.out - 0.1);
          patch = { in: songIn, start: clip.start + (songIn - clip.in) };
        } else if (d.kind === "trim-out") {
          let songOut = toSongTime(clip, time);
          if (snapping) songOut = snapSongTime(source, songOut, n, snap === "phrase");
          else songOut = toSongTime(clip, magnetize(clip.start + (songOut - clip.in), clip.id, magnet && free(e)).value);
          const nextStart = Math.min(Infinity, ...p.clips.filter((c) => c.track === clip.track && c.id !== clip.id && c.start >= clipEnd(clip) - 0.001).map((c) => c.start));
          songOut = clamp(songOut, clip.in + 0.1, Math.min(source.duration, clip.in + (nextStart - clip.start)));
          patch = { out: songOut };
        } else if (d.kind === "fade-in") {
          let fade = clamp(time - clip.start, 0, clipDuration(clip) - clip.fadeOut);
          if (snapping) fade = Math.round(fade / beat) * beat;
          patch = { fadeIn: clamp(fade, 0, clipDuration(clip) - clip.fadeOut) };
        } else if (d.kind === "fade-out") {
          let fade = clamp(clipEnd(clip) - time, 0, clipDuration(clip) - clip.fadeIn);
          if (snapping) fade = Math.round(fade / beat) * beat;
          patch = { fadeOut: clamp(fade, 0, clipDuration(clip) - clip.fadeIn) };
        }
        update((proj) => ({ ...proj, clips: proj.clips.map((c) => (c.id === clip.id ? { ...c, ...patch } : c)) }));
        return d;
      })();
      if (next !== dragRef.current) setDrag(next);
    }

    function onUp() {
      const d = dragRef.current;
      setDrag(null);
      {
        if (!d) return;
        const p = latest.current;
        if (d.kind === "bin" && d.ghost?.valid) {
          const source = p.sources.find((s) => s.id === d.sourceId)!;
          const clip = makeClip(source, d.ghost.track, d.ghost.start);
          commit((proj) => ({ ...proj, clips: [...proj.clips, clip], trackCount: Math.max(proj.trackCount, d.ghost!.track + 1) }));
          setSelectedId(clip.id);
        }
        // A click (not a drag) on a song adds it to the end of the cut, starting right where the music so far ends.
        if (d.kind === "bin" && Math.hypot(d.x - d.fromX, d.y - d.fromY) < 5) {
          const source = p.sources.find((s) => s.id === d.sourceId)!;
          const end = Math.max(0, ...p.clips.map(clipEnd));
          const last = [...p.clips].sort((a, b) => clipEnd(b) - clipEnd(a))[0];
          const clip = makeClip(source, last?.track ?? 0, end);
          commit((proj) => ({ ...proj, clips: [...proj.clips, clip], trackCount: Math.max(proj.trackCount, clip.track + 1) }));
          setSelectedId(clip.id);
        }
        if (d.kind === "move" && d.started && d.ghost?.valid) {
          const g = d.ghost;
          commit((proj) => ({ ...proj, clips: proj.clips.map((c) => (c.id === d.clipId ? { ...c, start: g.start, track: g.track } : c)), trackCount: Math.max(proj.trackCount, g.track + 1) }));
        }
      }
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [drag?.kind, locate, magnet, magnetize, placeRange, snap, update, commit]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- editing ----------

  const split = useCallback(() => {
    const p = latest.current;
    const at = engine.position();
    const inside = (c: Clip) => at > c.start + 0.05 && at < clipEnd(c) - 0.05;
    const target = (selected && inside(selected) ? selected : null) ?? [...p.clips].filter(inside).sort((a, b) => b.start - a.start)[0];
    if (!target) return;
    const cut = toSongTime(target, at);
    const second: Clip = { ...target, id: uid("c_"), start: at, in: cut, fadeIn: 0 };
    commit((proj) => ({ ...proj, clips: proj.clips.flatMap((c) => (c.id === target.id ? [{ ...c, out: cut, fadeOut: 0 }, second] : [c])) }));
    setSelectedId(second.id);
  }, [commit, selected]);

  const remove = useCallback(() => {
    if (!selectedId) return;
    commit((proj) => ({ ...proj, clips: proj.clips.filter((c) => c.id !== selectedId) }));
    setSelectedId(null);
  }, [commit, selectedId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("input, textarea, select")) return;
      if (target?.closest("button") && e.key !== " ") return;
      if (e.key === " ") {
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (e.key === "s" && !e.metaKey && !e.ctrlKey) split();
      else if (e.key === "Backspace" || e.key === "Delete") remove();
      else if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [split, remove]);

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

  return (
    <main className={`stage cut-stage${drag ? " is-dragging" : ""}`}>
      <section className="bin" aria-label="Songs">
        {project.sources.map((source) => (
          <div key={source.id} className="bin-card" onPointerDown={(e) => onBinDown(e, source.id)} title="Click to add it to the end of the cut, or drag it onto a track">
            <span className="bin-grip" aria-hidden="true">⋮⋮</span>
            <span className="bin-name">{source.name}</span>
            <span className="muted small">{formatTime(source.duration)} · {source.bpm} BPM{usedCounts.get(source.id) ? ` · used ${usedCounts.get(source.id)}×` : ""}</span>
          </div>
        ))}
        <button className="bin-add" onClick={onAddMusic}><Icon name="plus" size={16} /> Add music</button>
      </section>

      <div className="toolbar">
        <div className="seg" role="group" aria-label="Snap trims to">
          <span className="seg-label">Snap trims to</span>
          {(["off", "beats", "phrase"] as SnapMode[]).map((m) => (
            <button key={m} aria-pressed={snap === m} onClick={() => setSnap(m)}>{m === "off" ? "Off" : m === "beats" ? "Beats" : "Count 1"}</button>
          ))}
        </div>
        <button className={`toggle${magnet ? " toggle-on" : ""}`} aria-pressed={magnet} onClick={() => setMagnet(!magnet)} title="Clips stick back to back"><Icon name="magnet" size={16} /> Back to back</button>
        <div className="seg" role="group" aria-label="Count in">
          <span className="seg-label">Count in</span>
          {([8, 6, 4] as CountsPerPhrase[]).map((n) => (
            <button key={n} aria-pressed={project.countsPerPhrase === n} onClick={() => commit((p) => ({ ...p, countsPerPhrase: n }))}>{n}s</button>
          ))}
        </div>
        <button className="btn btn-sm" onClick={split} title="Split at the playhead (S)"><Icon name="scissors" size={15} /> Split</button>
        <button className="btn btn-sm" onClick={() => commit((p) => ({ ...p, trackCount: p.trackCount + 1 }))}><Icon name="plus" size={15} /> Track</button>
        <label className="zoom">
          <span className="seg-label">Zoom</span>
          <input type="range" min={6} max={160} value={pps} onChange={(e) => setPps(Number(e.target.value))} />
        </label>
        <span className="toolbar-hint muted small">Hold Shift while dragging to place freely</span>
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
            lanesRef={lanesRef}
            onHandle={onHandle}
            onRulerDown={onRulerDown}
            onBackground={() => setSelectedId(null)}
          />
          {project.clips.length === 0 && <p className="timeline-empty">Click a song above to add it, or drag it onto a track</p>}
        </div>
        <Inspector project={project} selected={selected} position={position} onSplit={split} onDelete={remove} onExport={() => void exportCut()} exporting={exporting} onSaveToDrive={signedIn ? () => void saveCutToDrive() : undefined} driveSave={driveSave} />
      </div>

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={(t) => engine.seek(project, t)} />
        <button className="btn btn-primary" disabled={!project.clips.length} onClick={onNext}>Save &amp; add notes <Icon name="arrow" /></button>
      </footer>

      {binGhostSource && drag?.kind === "bin" && (
        <div className="drag-card" style={{ left: drag.x + 12, top: drag.y + 12 }}>{binGhostSource.name}</div>
      )}
    </main>
  );
}
