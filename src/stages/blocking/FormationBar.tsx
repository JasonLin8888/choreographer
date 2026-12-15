import { useEffect, useRef, useState } from "react";
import { moveStart, transitionTooLong, type TimedFormation } from "../../lib/blocking";
import type { Block } from "../../lib/script";
import type { Project } from "../../lib/types";
import { clamp } from "../../lib/util";

// The whole cut, left to right: a line on every count 1, a diamond where each formation is set, and a bar for the
// counts dancers spend moving into it (striped when the transition hasn't been timed, red when it doesn't fit).

const H = 64;

export function FormationBar({ project, blocks, timed, current, position, duration, onSeek, onPick, warned }: { warned: Set<number>; project: Project; blocks: Block[]; timed: TimedFormation[]; current: string | null; position: number; duration: number; onSeek: (time: number) => void; onPick: (index: number) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const x = (t: number) => (duration > 0 ? (t / duration) * (width - 16) + 8 : 8);

  return (
    <div
      ref={box}
      className="formation-bar"
      onPointerDown={(e) => {
        if ((e.target as Element).closest(".fbar-formation")) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onSeek(clamp(((e.clientX - rect.left - 8) / (width - 16)) * duration, 0, duration));
      }}
    >
      <svg width={width} height={H}>
        <defs>
          <pattern id="untimed" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="3" height="6" className="untimed-stripe" />
          </pattern>
        </defs>
        {blocks.map((b) => b.number !== null && <line key={b.key} className="fbar-tick" x1={x(b.start)} x2={x(b.start)} y1={40} y2={H - 6} />)}
        {timed.map((t, i) => {
          if (i === 0) return null;
          const start = moveStart(project, timed, i);
          const untimed = t.formation.transition === null;
          const bad = transitionTooLong(project, timed, i);
          return <rect key={`m${t.formation.id}`} className={`fbar-move${untimed ? " untimed" : ""}${bad ? " bad" : warned.has(i) ? " warn" : ""}`} x={x(start)} y={44} width={Math.max(2, x(t.time) - x(start))} height={12} rx={3} fill={untimed ? "url(#untimed)" : undefined} />;
        })}
        {timed.map((t, i) => (
          <g key={t.formation.id} className={`fbar-formation${t.formation.id === current ? " current" : ""}`} transform={`translate(${x(t.time)} 0)`} onPointerDown={(e) => { e.stopPropagation(); onPick(i); }}>
            <title>{t.formation.name}</title>
            <path d="M0 38 l7 -7 l-7 -7 l-7 7z" />
            <text y={18} x={clamp(x(t.time), 44, width - 44) - x(t.time)}>{t.formation.name.length > 14 ? `${t.formation.name.slice(0, 13)}…` : t.formation.name}</text>
          </g>
        ))}
        <line className="fbar-playhead" x1={x(position)} x2={x(position)} y1={22} y2={H} />
      </svg>
    </div>
  );
}
