import { useRef, useState } from "react";
import type { Mark } from "../../lib/types";

// Drawings on a video frame: arrows, circles, and freehand lines, laid exactly over the picture. Points are kept as
// fractions of the picture (0–1), unmirrored, so a drawing stays on the same dancer at any size or with mirror on.

export const MARK_COLORS = ["#ff5a5a", "#f2b84b", "#5fd39a", "#7ab8ff", "#ffffff"];
export type Tool = Mark["tool"];

export interface Rect { left: number; top: number; width: number; height: number }

const W = 100; // the drawing is 100 units wide; its height follows the picture's shape

function MarkShape({ mark, h }: { mark: Mark; h: number }) {
  const pts = mark.points.map(([x, y]) => [x * W, y * h] as const);
  let shape: React.ReactNode = null;
  if (mark.tool === "pen") {
    shape = <polyline points={pts.map((p) => p.join(",")).join(" ")} />;
  } else if (mark.tool === "circle" && pts.length > 1) {
    const [[x1, y1], [x2, y2]] = pts;
    shape = <ellipse cx={(x1 + x2) / 2} cy={(y1 + y2) / 2} rx={Math.abs(x2 - x1) / 2} ry={Math.abs(y2 - y1) / 2} />;
  } else if (mark.tool === "arrow" && pts.length > 1) {
    const [[x1, y1], [x2, y2]] = pts;
    const angle = Math.atan2(y2 - y1, x2 - x1);
    const head = Math.min(4, Math.hypot(x2 - x1, y2 - y1) * 0.5);
    const wing = (side: number) => `${x2 - head * Math.cos(angle + side * 0.5)},${y2 - head * Math.sin(angle + side * 0.5)}`;
    shape = (
      <>
        <line x1={x1} y1={y1} x2={x2} y2={y2} />
        <polyline points={`${wing(-1)} ${x2},${y2} ${wing(1)}`} />
      </>
    );
  }
  return (
    <g>
      <g stroke="rgb(0 0 0 / .55)" strokeWidth={1.5}>{shape}</g>
      <g stroke={mark.color} strokeWidth={0.8}>{shape}</g>
    </g>
  );
}

interface Props {
  rect: Rect;
  aspect: number; // picture height / width
  marks: Mark[];
  mirrored: boolean;
  tool: Tool | null; // drawing when set
  color: string;
  onAdd: (mark: Mark) => void;
}

export function DrawingLayer({ rect, aspect, marks, mirrored, tool, color, onAdd }: Props) {
  const [live, setLive] = useState<Mark | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const h = W * aspect;

  const point = (e: React.PointerEvent): [number, number] => {
    const box = svg.current!.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    return [mirrored ? 1 - x : x, y];
  };

  const down = (e: React.PointerEvent) => {
    if (!tool || e.button !== 0) return;
    e.preventDefault();
    svg.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    setLive({ tool, color, points: [p, p] });
  };
  const move = (e: React.PointerEvent) => {
    if (!live) return;
    const p = point(e);
    setLive({ ...live, points: live.tool === "pen" ? [...live.points, p] : [live.points[0], p] });
  };
  const up = () => {
    if (!live) return;
    const [a, b] = [live.points[0], live.points[live.points.length - 1]];
    // A click without a drag draws nothing.
    if (Math.hypot(b[0] - a[0], (b[1] - a[1]) * aspect) > 0.01 || live.points.length > 4) onAdd(live.tool === "pen" ? live : { ...live, points: [a, b] });
    setLive(null);
  };

  const shown = live ? [...marks, live] : marks;
  if (!shown.length && !tool) return null;
  return (
    <svg
      ref={svg}
      className={`drawing-layer${tool ? " is-drawing" : ""}`}
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      viewBox={`0 0 ${W} ${h}`}
      preserveAspectRatio="none"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setLive(null)}
    >
      <g transform={mirrored ? `translate(${W} 0) scale(-1 1)` : undefined}>
        {shown.map((mark, i) => <MarkShape key={i} mark={mark} h={h} />)}
      </g>
    </svg>
  );
}

// Where a video's picture sits inside its box (object-fit: contain).
export function pictureRect(box: { width: number; height: number }, videoWidth: number, videoHeight: number): Rect {
  if (!videoWidth || !videoHeight) return { left: 0, top: 0, width: box.width, height: box.height };
  const scale = Math.min(box.width / videoWidth, box.height / videoHeight);
  const width = videoWidth * scale;
  const height = videoHeight * scale;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}
