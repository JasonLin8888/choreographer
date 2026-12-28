import { useRef } from "react";
import { editableBoxes, frameAspect, PRESETS, type Shown, type Stretch } from "../../lib/demo";
import type { Box, Demo, DemoItem, DemoLayout, LayoutPreset } from "../../lib/types";
import { uid } from "../../lib/util";

// The demo's picture, exactly as it will export, with the layout tools for the stretch at the playhead: click a piece
// to select it, drag it to move, drag its corner to resize; one-tap presets; bring to front; back to automatic.

interface Props {
  demo: Demo;
  canvas: React.RefObject<HTMLCanvasElement | null>;
  scene: Shown[];
  stretch: Stretch | undefined;
  selectedId: string | null;
  solo: boolean; // showing only some tracks (layouts are automatic then)
  aspect: (item: DemoItem) => number;
  onSelect: (id: string | null) => void;
  onChange: (fn: (d: Demo) => Demo) => void;
  onTogglePlay: () => void;
}

export function DemoPreview({ demo, canvas, scene, stretch, selectedId, solo, aspect, onSelect, onChange, onTogglePlay }: Props) {
  const frame = useRef<HTMLDivElement>(null);
  const editable = stretch && stretch.items.length > 1 && !solo;

  // Change the layout of the stretch at the playhead (making it its own layout if it was automatic).
  function setLayout(fn: (l: DemoLayout) => DemoLayout | null) {
    if (!stretch) return;
    onChange((d) => {
      const own = d.layouts.find((l) => Math.abs(l.from - stretch.from) < 1e-3 && Math.abs(l.to - stretch.to) < 1e-3);
      const base: DemoLayout = own ?? { id: uid("l_"), from: stretch.from, to: stretch.to, preset: "auto" };
      const next = fn(base);
      const others = d.layouts.filter((l) => l !== own && !(l.from < stretch.to - 1e-3 && l.to > stretch.from + 1e-3));
      return { ...d, layouts: next ? [...others, next] : others };
    });
  }
  const applyPreset = (preset: LayoutPreset) => setLayout((l) => (preset === "auto" && !selectedId ? null : { ...l, preset, boxes: undefined, lead: selectedId && stretch?.items.some((i) => i.id === selectedId) ? selectedId : undefined }));
  const bringToFront = () => {
    if (!selectedId || !stretch) return;
    const front = [...scene].reverse().map((s) => s.item.id); // front first
    setLayout((l) => ({ ...l, order: [selectedId, ...front.filter((id) => id !== selectedId)] }));
  };

  // Dragging a box (move) or its corner (resize), in fractions of the frame.
  const drag = useRef<{ id: string; mode: "move" | "size"; startX: number; startY: number; box: Box; boxes: Record<string, Box> } | null>(null);
  const begin = (e: React.PointerEvent, id: string, mode: "move" | "size") => {
    if (!stretch || !editable) return;
    e.stopPropagation();
    onSelect(id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const boxes = editableBoxes(stretch, aspect, frameAspect(demo));
    drag.current = { id, mode, startX: e.clientX, startY: e.clientY, box: boxes[id], boxes };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = frame.current;
    if (!d || !el) return;
    const rect = el.getBoundingClientRect();
    const dx = (e.clientX - d.startX) / rect.width;
    const dy = (e.clientY - d.startY) / rect.height;
    if (Math.abs(dx) + Math.abs(dy) < 0.003) return;
    const b = d.box;
    const next: Box = d.mode === "move"
      ? { ...b, x: clamp(b.x + dx, -b.w * 0.5, 1 - b.w * 0.5), y: clamp(b.y + dy, -b.h * 0.5, 1 - b.h * 0.5) }
      : { ...b, w: clamp(b.w + dx, 0.08, 1.5), h: clamp(b.h + dy, 0.08, 1.5) };
    setLayout((l) => ({ ...l, preset: "custom", boxes: { ...d.boxes, ...(l.boxes ?? {}), [d.id]: snapBox(next) } }));
  };
  const end = () => (drag.current = null);

  const preset = stretch?.layout?.preset ?? "auto";
  const ratio = demo.aspect === "16:9" ? "16 / 9" : demo.aspect === "9:16" ? "9 / 16" : "1 / 1";
  return (
    <div className="demo-preview">
      <div className="demo-frame" ref={frame} style={{ aspectRatio: ratio }} onPointerMove={move} onPointerUp={end} onClick={() => onSelect(null)} onDoubleClick={onTogglePlay}>
        <canvas ref={canvas} className="demo-canvas" />
        {scene.map((s) => (
          <div
            key={s.item.id}
            className={`demo-box${s.item.id === selectedId ? " is-selected" : ""}${editable ? " is-editable" : ""}`}
            style={{ left: `${s.box.x * 100}%`, top: `${s.box.y * 100}%`, width: `${s.box.w * 100}%`, height: `${s.box.h * 100}%` }}
            onPointerDown={(e) => begin(e, s.item.id, "move")}
            onClick={(e) => { e.stopPropagation(); onSelect(s.item.id); }}
          >
            {s.item.id === selectedId && editable && <span className="demo-box-size" onPointerDown={(e) => begin(e, s.item.id, "size")} title="Drag to resize" />}
          </div>
        ))}
      </div>
      {editable && (
        <div className="demo-layouts" data-tour="demo-layouts">
          <span className="seg-label">Layout here</span>
          {PRESETS.map((p) => (
            <button key={p.id} className={`btn btn-sm${preset === p.id ? " btn-primary" : ""}`} title={p.hint} onClick={() => applyPreset(p.id)}>{p.label}</button>
          ))}
          {preset === "custom" && <span className="muted small">Custom</span>}
          <span className="grow" />
          <button className="btn btn-sm btn-ghost" disabled={!selectedId} title="Put the selected piece in front of the others here" onClick={bringToFront}>Bring to front</button>
          <button className="btn btn-sm btn-ghost" disabled={!stretch?.layout} title="Back to the automatic split here" onClick={() => setLayout(() => null)}>Reset to auto</button>
        </div>
      )}
    </div>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
// Edges near the frame's edges, halves and thirds snap to them, so boxes line up.
function snapBox(b: Box): Box {
  const lines = [0, 1 / 3, 0.5, 2 / 3, 1];
  const near = (v: number) => lines.find((l) => Math.abs(l - v) < 0.015);
  const x = near(b.x) ?? (near(b.x + b.w) !== undefined ? near(b.x + b.w)! - b.w : b.x);
  const y = near(b.y) ?? (near(b.y + b.h) !== undefined ? near(b.y + b.h)! - b.h : b.y);
  return { x, y, w: b.w, h: b.h };
}
