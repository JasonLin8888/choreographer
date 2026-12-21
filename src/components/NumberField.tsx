import { useEffect, useState } from "react";

// A number box beside a slider, for typing an exact value. It keeps what's typed until Enter or leaving the box,
// then clamps it to the range; the arrow keys step it. A slider alone is hard to set precisely.
export function NumberField({ value, onChange, min = -Infinity, max = Infinity, step = 0.1, unit, label, digits }: { value: number; onChange: (value: number) => void; min?: number; max?: number; step?: number; unit?: string; label: string; digits?: number }) {
  const places = digits ?? Math.max(0, Math.min(3, Math.ceil(-Math.log10(step) - 1e-9)));
  const shown = value.toFixed(places);
  const [text, setText] = useState(shown);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    if (!editing) setText(shown);
  }, [shown, editing]);

  function apply() {
    const parsed = Number(text.replace(",", "."));
    if (Number.isFinite(parsed)) onChange(Math.min(max, Math.max(min, parsed)));
    else setText(shown);
  }

  return (
    <span className="number-field">
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        value={editing ? text : shown}
        onFocus={(e) => { setEditing(true); setText(shown); e.currentTarget.select(); }}
        onBlur={() => { apply(); setEditing(false); }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") { apply(); e.currentTarget.blur(); }
          else if (e.key === "Escape") { setText(shown); e.currentTarget.blur(); }
          else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const next = Math.min(max, Math.max(min, value + (e.key === "ArrowUp" ? step : -step)));
            onChange(Number(next.toFixed(places)));
          }
        }}
      />
      {unit && <span className="number-unit">{unit}</span>}
    </span>
  );
}
