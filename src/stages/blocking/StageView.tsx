import { useRef, useState } from "react";
import { DANCER_RADIUS, DEPTH, HALF_WIDTH, WING, clampToStage, snap, type Shown } from "../../lib/blocking";
import type { Dancer, Spot } from "../../lib/types";

// The stage from above, audience at the bottom, with a grid and numbered marks along the front edge. Dancers waiting
// offstage stand in the wings on either side. In a formation, dancers can be dragged (several at once after
// shift-clicking or drawing a box around them); dragging one into the wings takes them offstage.

const PAD = 1.1;
const VIEW = { x: -(WING + PAD), y: -0.7, w: 2 * (WING + PAD), h: DEPTH + 2.2 };

interface Props {
  dancers: Dancer[];
  labels: Map<string, string>;
  shown: Map<string, Shown>;
  editable: boolean;
  selected: Set<string>;
  snapStep: number;
  showNames: boolean;
  paths?: { id: string; d: string; color: string; warn: boolean }[];
  flagged?: Set<string>;
  focus?: string | string[] | null; // the dancers to pick out (one, or a group): everyone else is grayed out
  onSelect: (ids: Set<string>) => void;
  onDrop: (spots: Record<string, Spot | null>) => void;
}

type Drag = { kind: "move"; ids: string[]; from: { x: number; y: number }; dx: number; dy: number; moved: boolean } | { kind: "box"; from: { x: number; y: number }; to: { x: number; y: number }; additive: boolean };

export function StageView({ dancers, labels, shown, editable, selected, snapStep, showNames, paths = [], flagged, focus, onSelect, onDrop }: Props) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  // Pointer position in stage units (y measured from the front edge).
  function toStage(e: React.PointerEvent) {
    const m = svg.current!.getScreenCTM()!.inverse();
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m);
    return { x: p.x, y: DEPTH - p.y };
  }

  function downOnDancer(e: React.PointerEvent, id: string) {
    e.stopPropagation();
    let next = new Set(selected);
    if (e.shiftKey || e.metaKey) next.has(id) ? next.delete(id) : next.add(id);
    else if (!next.has(id)) next = new Set([id]);
    onSelect(next);
    if (!editable || !next.has(id)) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ kind: "move", ids: [...next], from: toStage(e), dx: 0, dy: 0, moved: false });
  }

  function downOnStage(e: React.PointerEvent) {
    if (e.button !== 0) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const p = toStage(e);
    setDrag({ kind: "box", from: p, to: p, additive: e.shiftKey || e.metaKey });
  }

  function move(e: React.PointerEvent) {
    if (!drag) return;
    const p = toStage(e);
    if (drag.kind === "move") {
      const dx = p.x - drag.from.x;
      const dy = p.y - drag.from.y;
      setDrag({ ...drag, dx, dy, moved: drag.moved || Math.hypot(dx, dy) > 0.08 });
    } else setDrag({ ...drag, to: p });
  }

  function up() {
    if (!drag) return;
    if (drag.kind === "move" && drag.moved) {
      const spots: Record<string, Spot | null> = {};
      for (const id of drag.ids) {
        const at = shown.get(id);
        if (!at) continue;
        const x = at.x + drag.dx;
        const y = at.y + drag.dy;
        spots[id] = Math.abs(x) > HALF_WIDTH + 0.4 ? null : clampToStage({ x: snap(x, snapStep), y: snap(y, snapStep) });
      }
      onDrop(spots);
    } else if (drag.kind === "box") {
      const [x0, x1] = [Math.min(drag.from.x, drag.to.x), Math.max(drag.from.x, drag.to.x)];
      const [y0, y1] = [Math.min(drag.from.y, drag.to.y), Math.max(drag.from.y, drag.to.y)];
      if (x1 - x0 < 0.15 && y1 - y0 < 0.15) {
        if (!drag.additive) onSelect(new Set());
      } else {
        const inside = dancers.filter((d) => {
          const at = shown.get(d.id);
          return at && at.x >= x0 && at.x <= x1 && at.y >= y0 && at.y <= y1;
        });
        onSelect(new Set([...(drag.additive ? selected : []), ...inside.map((d) => d.id)]));
      }
    }
    setDrag(null);
  }

  const marks = [];
  for (let k = -HALF_WIDTH; k <= HALF_WIDTH; k++) marks.push(k);
  const rows = [];
  for (let k = 1; k < DEPTH; k++) rows.push(k);

  const dragging = drag?.kind === "move" && drag.moved ? drag : null;
  const focused = new Set(focus == null ? [] : Array.isArray(focus) ? focus : [focus]);
  const ordered = [...dancers].sort((a, b) => Number(selected.has(a.id) || focused.has(a.id)) - Number(selected.has(b.id) || focused.has(b.id)));
  const dim = (id: string) => (focused.size && !focused.has(id) ? " dimmed" : "");

  return (
    <svg
      ref={svg}
      className={`stage-view${editable ? " editable" : ""}`}
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={downOnStage}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
      role="application"
      aria-label="Stage"
    >
      <rect className="wing" x={-(WING + PAD) + 0.1} y={0} width={WING + PAD - HALF_WIDTH - 0.35} height={DEPTH} rx={0.3} />
      <rect className="wing" x={HALF_WIDTH + 0.25} y={0} width={WING + PAD - HALF_WIDTH - 0.35} height={DEPTH} rx={0.3} />
      <text className="wing-label" x={-(HALF_WIDTH + 1.25)} y={DEPTH + 0.55}>Offstage</text>
      <text className="wing-label" x={HALF_WIDTH + 1.25} y={DEPTH + 0.55}>Offstage</text>

      <rect className="stage-floor" x={-HALF_WIDTH} y={0} width={2 * HALF_WIDTH} height={DEPTH} />
      {marks.map((k) => <line key={`v${k}`} className={`grid${k === 0 ? " center" : k % 2 ? " minor" : ""}`} x1={k} x2={k} y1={0} y2={DEPTH} />)}
      {rows.map((k) => <line key={`h${k}`} className={`grid${k === DEPTH / 2 ? " center" : k % 2 ? " minor" : ""}`} x1={-HALF_WIDTH} x2={HALF_WIDTH} y1={DEPTH - k} y2={DEPTH - k} />)}
      <line className="front-edge" x1={-HALF_WIDTH} x2={HALF_WIDTH} y1={DEPTH} y2={DEPTH} />
      {marks.filter((k) => k % 2 === 0).map((k) => <text key={`m${k}`} className="mark" x={k} y={DEPTH + 0.55}>{Math.abs(k)}</text>)}
      <text className="audience" x={0} y={DEPTH + 1.25}>AUDIENCE</text>
      <text className="upstage" x={0} y={-0.25}>BACK OF STAGE</text>

      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
          <path d="M0 1 L9 5 L0 9z" fill="context-stroke" />
        </marker>
      </defs>
      {paths.map((path) => (
        <path key={path.id} className={`move-path${path.warn ? " warn" : ""}${selected.has(path.id) ? " selected" : ""}${dim(path.id)}`} d={path.d} stroke={path.color} markerEnd="url(#arrow)" />
      ))}

      {ordered.map((dancer) => {
        const at = shown.get(dancer.id);
        if (!at) return null;
        const moving = dragging?.ids.includes(dancer.id);
        const x = moving ? at.x + dragging!.dx : at.x;
        const y = moving ? at.y + dragging!.dy : at.y;
        const label = labels.get(dancer.id) ?? "?";
        return (
          <g
            key={dancer.id}
            className={`dancer${selected.has(dancer.id) ? " selected" : ""}${at.onstage ? "" : " offstage"}${flagged?.has(dancer.id) ? " flagged" : ""}${dim(dancer.id)}${focused.has(dancer.id) ? " focused" : ""}`}
            transform={`translate(${x} ${DEPTH - y})`}
            onPointerDown={(e) => downOnDancer(e, dancer.id)}
          >
            <title>{dancer.name}</title>
            <circle r={DANCER_RADIUS} fill={at.color} />
            <text className="dancer-label" y={0.02} style={{ fontSize: label.length > 3 ? 0.24 : label.length > 2 ? 0.29 : 0.34 }}>{label}</text>
            {showNames && <text className="dancer-name" y={DANCER_RADIUS + 0.3}>{dancer.name}</text>}
          </g>
        );
      })}

      {drag?.kind === "box" && (
        <rect
          className="marquee"
          x={Math.min(drag.from.x, drag.to.x)}
          y={DEPTH - Math.max(drag.from.y, drag.to.y)}
          width={Math.abs(drag.to.x - drag.from.x)}
          height={Math.abs(drag.to.y - drag.from.y)}
        />
      )}
    </svg>
  );
}
