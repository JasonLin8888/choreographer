import { useState } from "react";
import { STAGE_LIMITS, stageSizeOf } from "../../lib/blocking";

// The stage's size, in grid squares (width across the front, depth front to back). It can be changed any time: dancers
// keep their spots (counted in squares from center front), and the floor plan and grid redraw to the new size.
export function StageSizeControl({ size, readOnly, onChange }: { size?: { width: number; depth: number }; readOnly?: boolean; onChange: (size: { width: number; depth: number }) => void }) {
  const now = stageSizeOf(size);
  const width = now.halfWidth * 2;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState({ width: String(width), depth: String(now.depth) });

  const apply = () => {
    const w = Math.round(Number(draft.width));
    const d = Math.round(Number(draft.depth));
    const ok = (v: number, [lo, hi]: readonly [number, number]) => Number.isFinite(v) && v >= lo && v <= hi;
    if (ok(w, STAGE_LIMITS.width) && ok(d, STAGE_LIMITS.depth)) {
      if (w !== width || d !== now.depth) onChange({ width: w, depth: d });
    } else setDraft({ width: String(width), depth: String(now.depth) });
  };

  return (
    <div className="stage-size">
      <button
        className="btn btn-sm btn-ghost"
        aria-expanded={open}
        title="The stage's size, in grid squares"
        onClick={() => {
          setDraft({ width: String(width), depth: String(now.depth) });
          setOpen(!open);
        }}
      >
        Stage {width} × {now.depth}
      </button>
      {open && (
        <form
          className="stage-size-pop"
          onSubmit={(e) => {
            e.preventDefault();
            apply();
            setOpen(false);
          }}
        >
          <p className="small muted">Stage size, in grid squares. Pick what one square means for your floor (often a meter, or a few feet).</p>
          <label>
            <span>Width</span>
            <input type="number" min={STAGE_LIMITS.width[0]} max={STAGE_LIMITS.width[1]} step={1} value={draft.width} readOnly={readOnly} onChange={(e) => setDraft({ ...draft, width: e.target.value })} onBlur={apply} onKeyDown={(e) => e.stopPropagation()} />
            <span className="muted small">across the front</span>
          </label>
          <label>
            <span>Depth</span>
            <input type="number" min={STAGE_LIMITS.depth[0]} max={STAGE_LIMITS.depth[1]} step={1} value={draft.depth} readOnly={readOnly} onChange={(e) => setDraft({ ...draft, depth: e.target.value })} onBlur={apply} onKeyDown={(e) => e.stopPropagation()} />
            <span className="muted small">front to back</span>
          </label>
          <div className="stage-size-actions">
            {!readOnly && size && <button type="button" className="btn btn-sm btn-ghost" onClick={() => { onChange({ width: 16, depth: 10 }); setOpen(false); }}>Reset to 16 × 10</button>}
            <button className="btn btn-sm btn-primary">Done</button>
          </div>
        </form>
      )}
    </div>
  );
}
