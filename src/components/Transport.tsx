import { useEffect, useRef, useState } from "react";
import { engine } from "../lib/audio/engine";
import { clamp, formatTime } from "../lib/util";
import { Icon } from "./Icon";

// The playhead position, updated every frame while playing.
export function usePlayhead() {
  const [position, setPosition] = useState(() => engine.position());
  const [playing, setPlaying] = useState(engine.playing);
  useEffect(() => {
    let frame = 0;
    const loop = () => {
      setPosition(engine.position());
      if (engine.playing) frame = requestAnimationFrame(loop);
    };
    const unsubscribe = engine.subscribe(() => {
      setPlaying(engine.playing);
      setPosition(engine.position());
      cancelAnimationFrame(frame);
      if (engine.playing) frame = requestAnimationFrame(loop);
    });
    if (engine.playing) frame = requestAnimationFrame(loop);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, []);
  return { position, playing };
}

// Play/pause, back and forward 5 seconds, a seek bar with a draggable thumb, and the time.
export function Transport({ duration, onToggle, onSeek, children }: { duration: number; onToggle: () => void; onSeek: (time: number) => void; children?: React.ReactNode }) {
  const { position, playing } = usePlayhead();
  const bar = useRef<HTMLDivElement>(null);
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const shown = scrubbing ?? position;
  const fraction = duration > 0 ? clamp(shown / duration, 0, 1) : 0;

  function timeAt(clientX: number) {
    const rect = bar.current!.getBoundingClientRect();
    return clamp((clientX - rect.left) / rect.width, 0, 1) * duration;
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!duration) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setScrubbing(timeAt(e.clientX));
  }

  return (
    <div className="transport">
      <div className="transport-buttons">
        <button className="icon-btn" title="Back 5 seconds" aria-label="Back 5 seconds" onClick={() => onSeek(position - 5)}><Icon name="back5" /><span className="skip-label">5</span></button>
        <button className="play-btn" title={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause (Space)" : "Play (Space)"} aria-keyshortcuts="Space" onClick={onToggle} disabled={!duration}>
          <Icon name={playing ? "pause" : "play"} size={20} />
        </button>
        <button className="icon-btn" title="Forward 5 seconds" aria-label="Forward 5 seconds" onClick={() => onSeek(position + 5)}><Icon name="fwd5" /><span className="skip-label">5</span></button>
      </div>
      <span className="time">{formatTime(shown)}</span>
      <div
        ref={bar}
        className="seek"
        role="slider"
        aria-label="Seek"
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={formatTime(shown)}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onPointerMove={(e) => scrubbing !== null && setScrubbing(timeAt(e.clientX))}
        onPointerUp={(e) => {
          if (scrubbing === null) return;
          onSeek(timeAt(e.clientX));
          setScrubbing(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") onSeek(position - 5);
          if (e.key === "ArrowRight") onSeek(position + 5);
        }}
      >
        <div className="seek-track"><div className="seek-fill" style={{ width: `${fraction * 100}%` }} /></div>
        <div className="seek-thumb" style={{ left: `${fraction * 100}%` }} />
      </div>
      <span className="time muted">{formatTime(duration)}</span>
      {children}
    </div>
  );
}
