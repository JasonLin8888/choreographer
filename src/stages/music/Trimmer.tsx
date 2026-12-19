import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { PEAKS_PER_SECOND } from "../../lib/audio/analysis";
import { engine } from "../../lib/audio/engine";
import { songTrim } from "../../lib/project";
import type { Source } from "../../lib/types";
import { clamp, formatPrecise, formatTime } from "../../lib/util";

const HEIGHT = 120;
const MIN_LENGTH = 0.5;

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

// Pick the part of a song to use: two big handles on the whole song, by ear.
export function Trimmer({ source, queued, onSave, onClose }: { source: Source; queued: number; onSave: (trimIn: number, trimOut: number) => void; onClose: () => void }) {
  const start = songTrim(source);
  const [trimIn, setTrimIn] = useState(start.trimIn);
  const [trimOut, setTrimOut] = useState(start.trimOut);
  const [ready, setReady] = useState(engine.peaks.has(source.id));
  const [width, setWidth] = useState(0);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const dragging = useRef<"in" | "out" | null>(null);
  const duration = source.duration;

  useEffect(() => {
    let alive = true;
    void engine.load(source).then(() => alive && setReady(true));
    return () => {
      alive = false;
      engine.stopSolo();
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

  // Follow what's playing.
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      setPlayhead(engine.soloPosition());
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, []);

  const x = (t: number) => (t / duration) * width;
  const timeAt = (clientX: number) => {
    const rect = box.current!.getBoundingClientRect();
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration);
  };
  const setIn = (t: number) => setTrimIn(clamp(t, 0, trimOut - MIN_LENGTH));
  const setOut = (t: number) => setTrimOut(clamp(t, trimIn + MIN_LENGTH, duration));
  const play = (from: number, to = trimOut) => void engine.playSource(source, clamp(from, 0, duration), clamp(to, 0, duration));
  const playing = playhead !== null;

  function onPointerDown(e: React.PointerEvent) {
    const handle = (e.target as HTMLElement).dataset.handle as "in" | "out" | undefined;
    if (handle) {
      e.preventDefault();
      dragging.current = handle;
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }
    // A click on the song plays from there.
    play(timeAt(e.clientX), Math.max(timeAt(e.clientX) + 1, trimOut));
  }
  function onPointerMove(e: React.PointerEvent) {
    if (dragging.current === "in") setIn(timeAt(e.clientX));
    if (dragging.current === "out") setOut(timeAt(e.clientX));
  }
  function onPointerUp() {
    const which = dragging.current;
    dragging.current = null;
    // Let go of a handle, and hear it: the start plays from the handle, the end plays its last 4 seconds.
    if (which === "in") play(trimIn, Math.min(trimOut, trimIn + 6));
    if (which === "out") play(Math.max(trimIn, trimOut - 4), trimOut);
  }

  const nudges = [-1, -0.1, 0.1, 1];
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal trimmer" role="dialog" aria-label={`Trim ${source.name}`}>
        <header className="modal-head">
          <h2>Trim “{source.name}”</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        <p className="muted small">Drag the two handles to the part you want in the cut. Click anywhere on the song to hear it from there. You can fine-tune the trim in the Music cut too.</p>

        <div ref={box} className="trim-box" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
          <SongWave source={source} width={width} ready={ready} />
          <div className="trim-out-shade" style={{ left: 0, width: x(trimIn) }} />
          <div className="trim-out-shade" style={{ left: x(trimOut), right: 0 }} />
          <div className="trim-keep" style={{ left: x(trimIn), width: x(trimOut) - x(trimIn) }} />
          <div className="trim-handle" data-handle="in" style={{ left: x(trimIn) }} title="Drag to set where the song starts"><span data-handle="in">Start</span></div>
          <div className="trim-handle trim-handle-end" data-handle="out" style={{ left: x(trimOut) }} title="Drag to set where the song ends"><span data-handle="out">End</span></div>
          {playhead !== null && <div className="trim-playhead" style={{ left: x(playhead) }} />}
          {!ready && <p className="trim-loading muted small">Loading the song…</p>}
        </div>
        <div className="trim-scale muted small"><span>0:00</span><span>{formatTime(duration)}</span></div>

        <div className="trim-controls">
          <div className="trim-side">
            <strong>Starts at {formatPrecise(trimIn)}</strong>
            <div className="row">
              {nudges.map((d) => <button key={d} className="btn btn-sm" onClick={() => setIn(trimIn + d)}>{d > 0 ? "+" : "−"}{Math.abs(d)} s</button>)}
            </div>
            <button className="btn btn-sm" onClick={() => play(trimIn, Math.min(trimOut, trimIn + 6))}><Icon name="play" size={14} /> Hear the start</button>
          </div>
          <div className="trim-middle">
            <span className="muted small">Keeping</span>
            <strong className="trim-length">{formatTime(trimOut - trimIn)}</strong>
            <button className="btn btn-sm" onClick={() => (playing ? engine.stopSolo() : play(trimIn))}><Icon name={playing ? "pause" : "play"} size={14} /> {playing ? "Stop" : "Play the part"}</button>
          </div>
          <div className="trim-side trim-side-end">
            <strong>Ends at {formatPrecise(trimOut)}</strong>
            <div className="row">
              {nudges.map((d) => <button key={d} className="btn btn-sm" onClick={() => setOut(trimOut + d)}>{d > 0 ? "+" : "−"}{Math.abs(d)} s</button>)}
            </div>
            <button className="btn btn-sm" onClick={() => play(Math.max(trimIn, trimOut - 4), trimOut)}><Icon name="play" size={14} /> Hear the end</button>
          </div>
        </div>

        <footer className="trim-footer">
          <button className="btn" onClick={() => onSave(0, duration)}>Keep the whole song</button>
          <span className="grow" />
          {queued > 0 && <span className="muted small">{queued} more song{queued > 1 ? "s" : ""} to trim</span>}
          <button className="btn btn-primary" onClick={() => onSave(trimIn, trimOut)}>Done</button>
        </footer>
      </div>
    </div>
  );
}
