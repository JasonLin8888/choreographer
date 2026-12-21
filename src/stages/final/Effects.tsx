import { useEffect, useRef, useState, type RefObject } from "react";
import { COLORS, contain, DEFAULT_EFFECT, drawEffect, EFFECTS } from "../../lib/pose/effects";
import { loadTrack, saveTrack, SLOTS, type PoseTrack } from "../../lib/pose/track";
import { Info } from "../../components/Info";
import { useProject } from "../../lib/store";
import type { Effect, Take } from "../../lib/types";
import { formatPrecise } from "../../lib/util";

// Final edit's effects that follow the dancers' bodies. The poses are found once per video, on this computer (see
// lib/pose/analyze.ts, loaded only when it's used), and kept in this browser; the effect's settings are part of the
// dance, so they sync.

type Finding = { kind: "idle" } | { kind: "loading" } | { kind: "finding"; fraction: number; secondsLeft: number | null } | { kind: "error"; message: string };

const SECONDS_PER_SAMPLE = 0.05; // a first guess at how long a sample takes, before it's measured
const SAMPLE_FPS = 15; // the same as analyze.ts (kept here so this file doesn't load MediaPipe)

const about = (seconds: number) => (seconds < 60 ? `${Math.max(5, Math.round(seconds / 5) * 5)} s` : `${Math.round(seconds / 60)} min`);

export function usePoseTrack(take: Take | null, file: Blob | null) {
  const [track, setTrack] = useState<PoseTrack | null>(null);
  const [finding, setFinding] = useState<Finding>({ kind: "idle" });
  const abort = useRef<AbortController | null>(null);
  const key = take?.fileKey ?? null;

  useEffect(() => {
    setTrack(null);
    setFinding({ kind: "idle" });
    if (!key) return;
    let cancelled = false;
    void loadTrack(key).then((t) => !cancelled && t && setTrack(t));
    return () => {
      cancelled = true;
      abort.current?.abort();
    };
  }, [key]);

  async function find() {
    if (!file || !key) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setFinding({ kind: "loading" });
    try {
      const { analyzePoses } = await import("../../lib/pose/analyze");
      const result = await analyzePoses(file, (p) => !controller.signal.aborted && setFinding(p.stage === "loading" ? { kind: "loading" } : { kind: "finding", fraction: p.fraction, secondsLeft: p.secondsLeft }), controller.signal);
      await saveTrack(key, result);
      if (abort.current === controller) { setTrack(result); setFinding({ kind: "idle" }); }
    } catch (e) {
      if (controller.signal.aborted) return;
      setFinding({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setFinding({ kind: "idle" });
  }
  return { track, finding, find, cancel };
}

// The effect over the video, at the video's time, lined up with the picture (object-fit: contain).
export function EffectOverlay({ video, track, effect }: { video: RefObject<HTMLVideoElement | null>; track: PoseTrack | null; effect: Effect | null | undefined }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    if (!track || !effect) {
      g.clearRect(0, 0, c.width, c.height);
      return;
    }
    let frame = 0;
    const draw = () => {
      const v = video.current;
      const scale = window.devicePixelRatio || 1;
      const w = Math.round(c.clientWidth * scale), h = Math.round(c.clientHeight * scale);
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
      g.clearRect(0, 0, w, h);
      if (v) drawEffect(g, track, effect, v.currentTime, contain(v.videoWidth || track.width, v.videoHeight || track.height, w, h));
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [track, effect, video]);
  return <canvas ref={canvas} className="final-effect" aria-hidden="true" />;
}

export function EffectsPanel({ effect, setEffect, time, duration, poses, editor }: {
  effect: Effect | null | undefined;
  setEffect: (next: Effect | null, live?: boolean) => void;
  time: number;
  duration: number;
  poses: ReturnType<typeof usePoseTrack>;
  editor: boolean;
}) {
  const { track, finding, find, cancel } = poses;
  const drag = useRef(false);
  const seenShare = track ? (() => {
    let n = 0;
    for (let i = 0; i < track.count; i++) for (let s = 0; s < SLOTS; s++) if (track.present[i * SLOTS + s]) { n++; break; }
    return n / track.count;
  })() : 0;
  const most = track ? (() => {
    let m = 0;
    for (let i = 0; i < track.count; i++) { let n = 0; for (let s = 0; s < SLOTS; s++) n += track.present[i * SLOTS + s]; m = Math.max(m, n); }
    return m;
  })() : 0;
  const choose = (kind: Effect["kind"] | null) => setEffect(kind ? { ...(effect ?? DEFAULT_EFFECT), kind } : null);

  return (
    <section className="panel-section" data-tour="final-effects">
      <h3>Effects <Info side="left">Drawn effects that follow the dancers' bodies. Groovy finds the dancers once with Google's MediaPipe, on this computer (the video isn't uploaded), then any effect can be tried right away.</Info></h3>
      <div className="look-presets">
        <button className={`look-chip${!effect ? " on" : ""}`} disabled={!editor} onClick={() => choose(null)}>None</button>
        {EFFECTS.map((e) => (
          <button key={e.kind} className={`look-chip${effect?.kind === e.kind ? " on" : ""}`} disabled={!editor} title={e.about} onClick={() => choose(e.kind)}>{e.label}</button>
        ))}
      </div>
      {effect && <p className="muted small">{EFFECTS.find((e) => e.kind === effect.kind)?.about}</p>}

      {effect && !track && finding.kind === "idle" && (
        <>
          <p className="small">The effect follows the dancers' bodies, so first Groovy finds them in every moment of the video (up to {SLOTS} dancers), with Google's MediaPipe.</p>
          <button className="btn btn-sm btn-primary" disabled={!editor} onClick={() => void find()}>Find the dancers (about {about(duration * SAMPLE_FPS * SECONDS_PER_SAMPLE)})</button>
          <p className="muted small">It runs on this computer; the video isn't uploaded. The first time, it downloads the pose finder from Google (about 13 MB). Works best when the dancers are fully in the frame.</p>
        </>
      )}
      {(finding.kind === "loading" || finding.kind === "finding") && (
        <div className="rh-progress">
          <span className="muted small">
            {finding.kind === "loading" ? "Loading the pose finder (about 13 MB the first time)…" : `Finding the dancers… ${Math.round(finding.fraction * 100)}%${finding.secondsLeft !== null ? ` · about ${about(finding.secondsLeft)} left` : ""}`}
          </span>
          <div className="rh-progress-bar"><div style={{ width: `${finding.kind === "finding" ? finding.fraction * 100 : 0}%` }} /></div>
          <button className="btn btn-sm btn-ghost" onClick={cancel}>Cancel</button>
        </div>
      )}
      {finding.kind === "error" && (
        <p className="small export-error">Couldn't find the dancers: {finding.message} <button className="link" onClick={() => void find()}>Try again</button></p>
      )}

      {effect && track && (
        <>
          <label className="look-slider">
            <span>Strength</span>
            <input
              type="range"
              min={0}
              max={100}
              disabled={!editor}
              value={Math.round(effect.strength * 100)}
              onPointerDown={() => { useProject.getState().checkpoint(); drag.current = true; }}
              onPointerUp={() => (drag.current = false)}
              onChange={(e) => setEffect({ ...effect, strength: Number(e.target.value) / 100 }, drag.current)}
            />
            <span className="muted small">{Math.round(effect.strength * 100)}</span>
          </label>
          <div className="effect-colors" role="group" aria-label="Color">
            {COLORS.map((c) => (
              <button
                key={c.id}
                className={`effect-color${effect.color === c.id ? " on" : ""}`}
                title={c.label}
                aria-label={c.label}
                aria-pressed={effect.color === c.id}
                disabled={!editor}
                style={{ background: c.id === "dancer" ? "conic-gradient(#f2b84b, #4fd8ff, #ff5fa2, #7cf29a, #a983ff, #f2b84b)" : c.id }}
                onClick={() => setEffect({ ...effect, color: c.id })}
              />
            ))}
          </div>
          <p className="small">
            <Info side="left">Use the effect for just one moment, like a big ending: move the playhead there and press From here, then To here.</Info>{" "}
            {effect.from === undefined && effect.to === undefined ? "On for the whole video." : <>On from <strong>{effect.from === undefined ? "the start" : formatPrecise(effect.from)}</strong> to <strong>{effect.to === undefined ? "the end" : formatPrecise(effect.to)}</strong> of the video.</>}
          </p>
          <div className="row">
            <button className="btn btn-sm" disabled={!editor} onClick={() => setEffect({ ...effect, from: time, to: effect.to !== undefined && effect.to <= time ? undefined : effect.to })}>From here</button>
            <button className="btn btn-sm" disabled={!editor} onClick={() => setEffect({ ...effect, to: time, from: effect.from !== undefined && effect.from >= time ? undefined : effect.from })}>To here</button>
            {(effect.from !== undefined || effect.to !== undefined) && <button className="btn btn-sm btn-ghost" disabled={!editor} onClick={() => setEffect({ ...effect, from: undefined, to: undefined })}>Whole video</button>}
          </div>
          {seenShare === 0 && <p className="small export-error">No dancers were found in this video. Pose finding works best when the dancers' whole bodies are in the frame and lit well.</p>}
          <p className="muted small">
            Found dancers in {Math.round(seenShare * 100)}% of the video{most > 1 ? ` (up to ${most} at once)` : ""}. Kept on this computer.{" "}
            <button className="link" disabled={finding.kind === "loading" || finding.kind === "finding"} onClick={() => void find()}>Find again</button>
          </p>
        </>
      )}
    </section>
  );
}
