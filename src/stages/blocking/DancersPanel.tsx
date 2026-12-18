import { useState } from "react";
import { Icon } from "../../components/Icon";
import { PALETTE } from "../../lib/blocking";
import type { Dancer } from "../../lib/types";

// The cast: add dancers one at a time or paste a list, rename them, pick their colors. Clicking a dancer selects them
// on the stage.

interface Props {
  dancers: Dancer[];
  labels: Map<string, string>;
  onstage: Set<string>;
  selected: Set<string>;
  onSelect: (ids: Set<string>, additive: boolean) => void;
  onAdd: (names: string[]) => void;
  onRename: (id: string, name: string) => void;
  onColor: (id: string, color: string) => void;
  onRemove: (id: string) => void;
  readOnly?: boolean; // someone who can't change the dance only sees the cast
}

export function DancersPanel({ dancers, labels, onstage, selected, onSelect, onAdd, onRename, onColor, onRemove, readOnly }: Props) {
  const [name, setName] = useState("");
  const [bulk, setBulk] = useState<string | null>(null);
  const [colorFor, setColorFor] = useState<string | null>(null);

  return (
    <aside className="dancers-panel" aria-label="Dancers">
      <header className="panel-head">
        <h3>Dancers <span className="muted small">{dancers.length}</span></h3>
        {!readOnly && <button className="btn btn-sm btn-ghost" onClick={() => setBulk(bulk === null ? "" : null)}>{bulk === null ? "Paste a list" : "Cancel"}</button>}
      </header>

      {readOnly ? null : bulk !== null ? (
        <div className="bulk-add">
          <textarea rows={8} autoFocus value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder={"One name per line\nJason Lin\nAmy Chen\n…"} />
          <button
            className="btn btn-sm btn-primary"
            disabled={!bulk.trim()}
            onClick={() => {
              onAdd(bulk.split(/\r?\n|,/).map((n) => n.trim()).filter(Boolean));
              setBulk(null);
            }}
          >
            Add {bulk.split(/\r?\n|,/).filter((n) => n.trim()).length || ""} dancers
          </button>
        </div>
      ) : (
        <form
          className="add-dancer"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onAdd([name.trim()]);
            setName("");
          }}
        >
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Add a dancer's name" aria-label="New dancer's name" />
          <button className="icon-btn" aria-label="Add dancer" disabled={!name.trim()}><Icon name="plus" /></button>
        </form>
      )}

      <ul className="dancer-list">
        {dancers.map((d) => (
          <li key={d.id} className={`dancer-row${selected.has(d.id) ? " selected" : ""}${onstage.has(d.id) ? "" : " is-off"}`} onClick={(e) => onSelect(new Set([d.id]), e.shiftKey || e.metaKey)}>
            <button
              className="swatch"
              style={{ background: d.color }}
              aria-label={`Color for ${d.name}`}
              disabled={readOnly}
              onClick={(e) => {
                e.stopPropagation();
                setColorFor(colorFor === d.id ? null : d.id);
              }}
            >
              <span>{labels.get(d.id)}</span>
            </button>
            <input
              className="dancer-name-input"
              defaultValue={d.name}
              key={d.name}
              aria-label="Name"
              readOnly={readOnly}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== d.name ? onRename(d.id, e.target.value.trim()) : (e.target.value = d.name)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
            {!onstage.has(d.id) && <span className="note-tag">off</span>}
            {!readOnly && <button className="icon-btn row-delete" aria-label={`Remove ${d.name}`} title="Remove from the piece" onClick={(e) => { e.stopPropagation(); onRemove(d.id); }}><Icon name="trash" size={14} /></button>}
            {colorFor === d.id && (
              <div className="palette" onClick={(e) => e.stopPropagation()}>
                {PALETTE.map((c) => (
                  <button key={c} className={`swatch-sm${c === d.color ? " on" : ""}`} style={{ background: c }} aria-label={c} onClick={() => { onColor(d.id, c); setColorFor(null); }} />
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {!dancers.length && <p className="muted small panel-empty">Add the dancers in this piece. Their initials show on the stage, with an extra letter when two share initials.</p>}
    </aside>
  );
}
