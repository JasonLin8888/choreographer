import { useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { PALETTE } from "../../lib/blocking";
import type { Dancer, Group } from "../../lib/types";
import { uid } from "../../lib/util";

// The cast: add dancers one at a time or paste a list, rename them, pick their colors. Clicking a dancer selects them
// on the stage. Named groups ("Front line") are made from the dancers picked, and can be tagged in comments at once.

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
  groups: Group[];
  onGroups: (groups: Group[]) => void;
  me?: string | null; // the dancer this person is, in a shared dance
}

export function DancersPanel({ dancers, labels, onstage, selected, onSelect, onAdd, onRename, onColor, onRemove, readOnly, groups, onGroups, me }: Props) {
  const [name, setName] = useState("");
  const [bulk, setBulk] = useState<string | null>(null);
  const [colorFor, setColorFor] = useState<string | null>(null);
  const [named, setNamed] = useState<string | null>(null); // a group just made, to name
  const picked = dancers.filter((d) => selected.has(d.id)).map((d) => d.id);
  const sameAs = (g: Group) => g.dancerIds.length === picked.length && picked.every((id) => g.dancerIds.includes(id));

  return (
    <aside className="dancers-panel" aria-label="Dancers" data-tour="blocking-dancers">
      <header className="panel-head">
        <h3>Dancers <span className="muted small">{dancers.length}</span></h3>
        {!readOnly && <button className="btn btn-sm btn-ghost" data-tour="blocking-paste" onClick={() => setBulk(bulk === null ? "" : null)}>{bulk === null ? "Paste a list" : "Cancel"}</button>}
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
            {d.id === me && <span className="note-tag me-tag">you</span>}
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
      {(groups.length > 0 || (!readOnly && dancers.length > 1)) && (
        <section className="groups">
          <header className="panel-head">
            <h3>Groups <span className="muted small">{groups.length || ""}</span> <Info side="right">A named set of dancers, like "Front line". Tag them all at once in comments and notes with @Front line.</Info></h3>
            {!readOnly && picked.length > 0 && !groups.some(sameAs) && (
              <button className="btn btn-sm btn-ghost" title="Make a group of the dancers picked, to tag them all at once in comments" onClick={() => {
                const g: Group = { id: uid("g_"), name: `Group ${groups.length + 1}`, dancerIds: picked };
                onGroups([...groups, g]);
                setNamed(g.id);
              }}>New group of {picked.length}</button>
            )}
          </header>
          {!groups.length && <p className="muted small">Pick dancers (shift-click) and make a group, like “Front line”, to tag them all at once with @Front line.</p>}
          <ul className="group-list">
            {groups.map((g) => (
              <li key={g.id} className={`group-row${picked.length && sameAs(g) ? " selected" : ""}`} onClick={(e) => onSelect(new Set(g.dancerIds), e.shiftKey || e.metaKey)} title="Pick them on the stage">
                <input
                  className="dancer-name-input"
                  defaultValue={g.name}
                  key={g.name}
                  readOnly={readOnly}
                  autoFocus={named === g.id}
                  onFocus={(e) => named === g.id && e.target.select()}
                  aria-label="Group name"
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    setNamed(null);
                    const name = e.target.value.trim();
                    if (name && name !== g.name) onGroups(groups.map((x) => (x.id === g.id ? { ...x, name } : x)));
                    else e.target.value = g.name;
                  }}
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                />
                <span className="muted small group-count">{g.dancerIds.length}</span>
                {!readOnly && picked.length > 0 && !sameAs(g) && (
                  <button className="btn btn-sm btn-ghost" title="Make the group the dancers picked now" onClick={(e) => { e.stopPropagation(); onGroups(groups.map((x) => (x.id === g.id ? { ...x, dancerIds: picked } : x))); }}>Use picked</button>
                )}
                {!readOnly && <button className="icon-btn row-delete" aria-label={`Delete ${g.name}`} title="Delete the group (the dancers stay)" onClick={(e) => { e.stopPropagation(); onGroups(groups.filter((x) => x.id !== g.id)); }}><Icon name="trash" size={14} /></button>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {!dancers.length && <p className="muted small panel-empty">Add the dancers in this piece. Their initials show on the stage, with an extra letter when two share initials.</p>}
    </aside>
  );
}
