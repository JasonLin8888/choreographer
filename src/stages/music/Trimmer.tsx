import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { NumberField } from "../../components/NumberField";
import { PEAKS_PER_SECOND } from "../../lib/audio/analysis";
import { engine } from "../../lib/audio/engine";
import { getMedia } from "../../lib/media";
import { songTrim } from "../../lib/project";
import type { Source } from "../../lib/types";
import { clamp, formatPrecise, formatTime, SPEEDS, speedLabel } from "../../lib/util";

const HEIGHT = 120;
const MIN_LENGTH = 0.5;
const SNAP_PX = 10; // a handle let go this close to the playhead lands on it
const HEAR = 5; // seconds played by "Hear the first/last"

// The whole song's waveform.
function SongWave({ source, width, ready }: { source: Source; width: number; ready: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const peaks = engine.peaks.get(source.id);
    if (!el || !width) return;
    const ratio = window.devicePixelRatio || 1;
    el.width = Math.round(width * ratio);
    el.height = HEIGHT * ratio;
    const g = el.getContext("2d")!;
    g.scale(ratio, ratio);
    g.clearRect(0, 0, width, HEIGHT);
    if (!peaks) return;
    g.fillStyle = getComputedStyle(el).color;
    const buckets = peaks.length / 2;
    const perPx = (source.duration * PEAKS_PER_SECOND) / width;
    for (let x = 0; x < width; x++) {
      const a = Math.floor(x * perPx);
      const b = Math.max(a + 1, Math.floor((x + 1) * perPx));
      let min = 0;
      let max = 0;
      for (let i = a; i < Math.min(buckets, b); i++) {
        if (peaks[i * 2] < min) min = peaks[i * 2];
        if (peaks[i * 2 + 1] > max) max = peaks[i * 2 + 1];
      }
      const y1 = HEIGHT / 2 - max * (HEIGHT / 2);
      const y2 = HEIGHT / 2 - min * (HEIGHT / 2);
      g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }
  }, [source, width, ready]);
  return <canvas ref={canvas} className="trim-wave" style={{ width, height: HEIGHT }} />;
}

// Pick the part of a song to use: two handles on the whole song, by ear. The song plays through its own <audio>
// element, so it can be slowed down without going lower.
export function Trimmer({ source, queued, onSave, onClose }: { source: Source; queued: number; onSave: (trimIn: number, trimOut: number) => void; onClose: () => void }) {
  const start = songTrim(source);
  const [trimIn, setTrimIn] = useState(start.trimIn);
  const [trimOut, setTrimOut] = useState(start.trimOut);
  const [ready, setReady] = useState(engine.peaks.has(source.id));
  const [width, setWidth] = useState(0);
  const [playhead, setPlayhead] = useState(start.trimIn);
  const [playing, setPlaying] = useState(false);
  const [rate, setRate] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stopAt = useRef<number | null>(null);
  const dragging = useRef<"in" | "out" | null>(null);
  const duration = source.duration;

  // Load the song: its waveform (from the engine) and the file for the <audio> element.
  useEffect(() => {
    let alive = true;
    let url = "";
    if (engine.playing) engine.pause();
    void engine.load(source).then(() => alive && setReady(true));
    void getMedia(source).then((blob) => {
      if (!alive || !blob) return;
      url = URL.createObjectURL(blob);
      const el = new Audio(url);
      el.preservesPitch = true;
      el.addEventListener("pause", () => setPlaying(false));
      el.addEventListener("play", () => setPlaying(true));
      audio.current = el;
    });
    return () => {
      alive = false;
      audio.current?.pause();
      audio.current = null;
      if (url) URL.revokeObjectURL(url);
    };
  }, [source]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Follow what's playing, and stop at the end of a "hear" clip.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const loop = () => {
      const el = audio.current;
      if (!el) return;
      if (stopAt.current !== null && el.currentTime >= stopAt.current) {
        el.pause();
        el.currentTime = stopAt.current;
        stopAt.current = null;
      }
      setPlayhead(el.currentTime);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  const x = (t: number) => (t / duration) * width;
  const timeAt = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration);
  };
  // A handle let go near the paused playhead lands exactly on it.
  const snapToPlayhead = (t: number) => (Math.abs(x(t) - x(playhead)) <= SNAP_PX ? playhead : t);
  const setIn = (t: number) => setTrimIn(clamp(t, 0, trimOut - MIN_LENGTH));
  const setOut = (t: number) => setTrimOut(clamp(t, trimIn + MIN_LENGTH, duration));

  function play(from: number, to: number | null = null) {
    const el = audio.current;
    if (!el) return;
    el.playbackRate = rate;
    el.currentTime = clamp(from, 0, duration);
    stopAt.current = to === null ? null : clamp(to, 0, duration);
    setPlayhead(el.currentTime);
    void el.play();
  }
  function seek(t: number) {
    const time = clamp(t, 0, duration);
    setPlayhead(time);
    const el = audio.current;
    if (el) el.currentTime = time;
  }
  function toggle() {
    const el = audio.current;
    if (!el) return;
    if (playing) el.pause();
    else play(playhead >= duration - 0.05 ? trimIn : playhead);
  }
  function changeRate(r: number) {
    setRate(r);
    if (audio.current) audio.current.playbackRate = r;
  }

  // Keys: Space plays and pauses, the arrows skip 5 seconds, [ and ] set the start and end at the playhead.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      if (e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      } else if (e.key === "ArrowLeft") seek(playhead - 5);
      else if (e.key === "ArrowRight") seek(playhead + 5);
      else if (e.key === "[") setIn(playhead);
      else if (e.key === "]") setOut(playhead);
      else if (e.key === "Escape") onClose();
      else return;
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  function onPointerDown(e: React.PointerEvent) {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-handle]")?.dataset.handle as "in" | "out" | undefined;
    if (handle) {
      e.preventDefault();
      dragging.current = handle;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    // A click on the song moves the playhead there (and keeps playing from there if it was playing).
    seek(timeAt(e.clientX));
  }
  function onPointerMove(e: React.PointerEvent) {
    setHover(timeAt(e.clientX));
    if (dragging.current === "in") setIn(snapToPlayhead(timeAt(e.clientX)));
    if (dragging.current === "out") setOut(snapToPlayhead(timeAt(e.clientX)));
  }
  function onPointerUp() {
    const which = dragging.current;
    dragging.current = null;
    // Let go of a handle, and hear it.
    if (which === "in") play(trimIn, Math.min(trimOut, trimIn + HEAR));
    if (which === "out") play(Math.max(trimIn, trimOut - HEAR), trimOut);
  }

  const firstSeconds = Math.min(HEAR, trimOut - trimIn);
  const nudgePair = (set: (t: number) => void, at: number, step: number) => (
    <span className="nudge-pair">
      <button className="btn btn-sm" onClick={() => set(at - step)}>−{step} s</button>
      <button className="btn btn-sm" onClick={() => set(at + step)}>+{step} s</button>
    </span>
  );

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal trimmer" role="dialog" aria-label={`Trim ${source.name}`}>
        <header className="modal-head">
          <h2>Trim “{source.name}”</h2>
          <button className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}><Icon name="x" /></button>
        </header>
        <p className="muted small">Drag the two handles to the part you want in the cut. Click the song to move the playhead there; a handle let go near the playhead snaps to it. <Info side="bottom">To start right on a beat: play, pause on the beat, then drag the Start handle near the playhead and let go. It snaps there. Or press [ to start (or ] to end) at the playhead.</Info></p>

        <div
          ref={box}
          className="trim-box"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerLeave={() => setHover(null)}
          onPointerUp={onPointerUp}
        >
          <div className="trim-wave-wrap">
            <SongWave source={source} width={width} ready={ready} />
            <div className="trim-out-shade" style={{ left: 0, width: x(trimIn) }} />
            <div className="trim-out-shade" style={{ left: x(trimOut), right: 0 }} />
            <div className="trim-keep" style={{ left: x(trimIn), width: x(trimOut) - x(trimIn) }} />
          </div>
          {hover !== null && !dragging.current && (
            <div className="trim-hover" style={{ left: x(hover) }}><span>{formatPrecise(hover)}</span></div>
          )}
          <div className="trim-playhead" style={{ left: x(playhead) }} />
          <div className="trim-handle" data-handle="in" style={{ left: x(trimIn) }} title="Drag to set where the song starts">
            <span className="trim-knob" data-handle="in">Start</span>
          </div>
          <div className="trim-handle trim-handle-end" data-handle="out" style={{ left: x(trimOut) }} title="Drag to set where the song ends">
            <span className="trim-knob" data-handle="out">End</span>
          </div>
          {!ready && <p className="trim-loading muted small">Loading the song…</p>}
        </div>
        <div className="trim-scale muted small"><span>0:00</span><span>{formatPrecise(playhead)}</span><span>{formatTime(duration)}</span></div>

        <div className="trim-transport">
          <button className="icon-btn" title="Back 5 seconds (←)" aria-label="Back 5 seconds" onClick={() => seek(playhead - 5)}><Icon name="back5" /></button>
          <button className="play-btn" title={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause" : "Play"} onClick={toggle}><Icon name={playing ? "pause" : "play"} size={20} /></button>
          <button className="icon-btn" title="Forward 5 seconds (→)" aria-label="Forward 5 seconds" onClick={() => seek(playhead + 5)}><Icon name="fwd5" /></button>
          <div className="seg speed" role="group" aria-label="Speed">
            <span className="seg-label">Speed</span>
            {SPEEDS.map((s) => <button key={s} aria-pressed={rate === s} onClick={() => changeRate(s)}>{speedLabel(s)}</button>)}
          </div>
          <Info side="top">Slow the song down to find the exact moment to start or end. The pitch stays the same.</Info>
        </div>

        <div className="trim-controls">
          <div className="trim-side">
            <label className="trim-time">Starts at <NumberField value={trimIn} min={0} max={trimOut - MIN_LENGTH} step={0.01} unit="s" onChange={setIn} label="Start time in seconds" /></label>
            <div className="row">
              {nudgePair(setIn, trimIn, 1)}
              {nudgePair(setIn, trimIn, 0.1)}
            </div>
            <div className="row">
              <button className="btn btn-sm" title="Set the start at the playhead ([)" onClick={() => setIn(playhead)}>Start at the playhead <kbd>[</kbd></button>
              <button className="btn btn-sm" onClick={() => play(trimIn, trimIn + firstSeconds)}><Icon name="play" size={14} /> Hear the first {Math.round(firstSeconds * 10) / 10} s</button>
            </div>
          </div>
          <div className="trim-middle">
            <span className="muted small">Keeping</span>
            <strong className="trim-length">{formatTime(trimOut - trimIn)}</strong>
            <button className="btn btn-sm" onClick={() => play(trimIn, trimOut)}><Icon name="play" size={14} /> Play the part</button>
          </div>
          <div className="trim-side trim-side-end">
            <label className="trim-time">Ends at <NumberField value={trimOut} min={trimIn + MIN_LENGTH} max={duration} step={0.01} unit="s" onChange={setOut} label="End time in seconds" /></label>
            <div className="row">
              {nudgePair(setOut, trimOut, 1)}
              {nudgePair(setOut, trimOut, 0.1)}
            </div>
            <div className="row">
              <button className="btn btn-sm" title="Set the end at the playhead (])" onClick={() => setOut(playhead)}>End at the playhead <kbd>]</kbd></button>
              <button className="btn btn-sm" onClick={() => play(Math.max(trimIn, trimOut - HEAR), trimOut)}><Icon name="play" size={14} /> Hear the last {Math.round(firstSeconds * 10) / 10} s</button>
            </div>
          </div>
        </div>
        <p className="keys-hint muted small">Keys: <kbd>Space</kbd> play/pause · <kbd>←</kbd> <kbd>→</kbd> 5 seconds back/forward · <kbd>[</kbd> start here · <kbd>]</kbd> end here · <kbd>Esc</kbd> close</p>

        <footer className="trim-footer">
          <button className="btn" onClick={() => onSave(0, duration)}>Keep the whole song</button>
          <Info side="top">Use the song from start to end. You can still trim it here later (Trim on the Music page), or shorten each clip in the Music cut.</Info>
          <span className="grow" />
          {queued > 0 && <span className="muted small">{queued} more song{queued > 1 ? "s" : ""} to trim</span>}
          <button className="btn btn-primary" onClick={() => onSave(trimIn, trimOut)}>Done</button>
        </footer>
      </div>
    </div>
  );
}
