import { useEffect, useRef, useState } from "react";
import type { Block, PlacedNote } from "../../lib/script";
import { clamp } from "../../lib/util";

// The row of counts above the player: a long line on every count 1 and a short line on the other counts, scrolling
// under a fixed playhead so the next few counts are always in view. Dots mark where notes are pinned.

const WINDOW = 10; // seconds shown
const LEAD = 0.3; // where the playhead sits, from the left
const H = 58;

export function CountStrip({ blocks, notes, position, duration, onSeek }: { blocks: Block[]; notes: PlacedNote[]; position: number; duration: number; onSeek: (time: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const from = position - WINDOW * LEAD;
  const x = (t: number) => ((t - from) / WINDOW) * width;
  const visible = (t: number) => t >= from - 0.5 && t <= from + WINDOW + 0.5;

  const lines = [];
  for (const block of blocks) {
    if (block.end < from - 1 || block.start > from + WINDOW + 1) continue;
    for (const beat of block.beats) {
      if (!visible(beat.time)) continue;
      const one = beat.count === 1;
      const px = x(beat.time);
      const past = beat.time < position - 0.02;
      lines.push(
        <g key={`${block.key}:${beat.time}`} className={`strip-beat${one ? " one" : ""}${past ? " past" : ""}`}>
          <line x1={px} x2={px} y1={one ? 14 : 30} y2={H - 4} />
          <text x={px + 4} y={one ? 24 : 40}>{one && block.number !== null ? block.number : beat.count}</text>
        </g>,
      );
    }
  }

  return (
    <div
      ref={box}
      className="count-strip"
      data-tour="notes-strip"
      role="slider"
      aria-label="Counts"
      aria-valuemin={0}
      aria-valuemax={Math.round(duration)}
      aria-valuenow={Math.round(position)}
      onPointerDown={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek(clamp(from + ((e.clientX - rect.left) / rect.width) * WINDOW, 0, duration));
      }}
    >
      <svg width={width} height={H}>
        {position < WINDOW * LEAD && <rect x={0} y={0} width={Math.max(0, x(0))} height={H} className="strip-before" />}
        {duration > 0 && <rect x={x(duration)} y={0} width={Math.max(0, width - x(duration))} height={H} className="strip-before" />}
        {lines}
        {notes.filter((n) => visible(n.time)).map((n, i) => (
          <circle key={`${n.note.id}:${i}`} cx={x(n.time)} cy={7} r={3.5} className={`strip-note note-${n.note.on}`} />
        ))}
        <line x1={x(position)} x2={x(position)} y1={0} y2={H} className="strip-playhead" />
      </svg>
    </div>
  );
}
