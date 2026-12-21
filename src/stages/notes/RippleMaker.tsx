import { useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { phaseAt, shownAt, stageSizeOf, timeFormations } from "../../lib/blocking";
import { activeClipAt, toSongTime } from "../../lib/counts";
import { GAPS, ORDERS, orderDancers, rippleSummary, type RippleOrder } from "../../lib/parts";
import { blockLabel, type Block } from "../../lib/script";
import type { Project, Ripple } from "../../lib/types";
import { uid } from "../../lib/util";

// Make or change a ripple: when it starts (a count of this 8-count, or its "&"), which dancers go and in what order
// (from where they stand in Blocking at that moment, or dragged into any order), how far apart, and the move.

interface Props {
  project: Project;
  block: Block;
  ripple?: Ripple; // changing this one
  time?: number; // where it starts in the cut, for one being changed
  author: string;
  onSave: (ripple: Ripple) => void;
  onDelete?: () => void;
  onClose: () => void;
}

export function RippleMaker({ project, block, ripple, time, author, onSave, onDelete, onClose }: Props) {
  const beatGap = block.beats.length > 1 ? block.beats[1].time - block.beats[0].time : 0.5;
  // The start: a beat of this 8-count, and whether it's the "&" after it.
  const startAt = time ?? block.beats[0]?.time ?? block.start;
  const nearest = block.beats.reduce((best, b, i) => (b.time <= startAt + 0.05 ? i : best), 0);
  const [beat, setBeat] = useState(nearest);
  const [and, setAnd] = useState(block.beats[nearest] ? startAt - block.beats[nearest].time > beatGap * 0.3 : false);
  const start = (block.beats[beat]?.time ?? block.start) + (and ? beatGap / 2 : 0);

  // Where everyone stands then, from Blocking.
  const stand = useMemo(() => {
    const { timed } = timeFormations(project);
    const shown = shownAt(project.dancers, timed, phaseAt(project, timed, start), undefined, stageSizeOf(project.stageSize));
    return { shown, hasFormation: timed.length > 0 };
  }, [project, start]);

  const [order, setOrder] = useState<RippleOrder | "custom">(ripple ? "custom" : "left");
  const [ids, setIds] = useState<string[]>(() => ripple?.dancerIds.filter((id) => project.dancers.some((d) => d.id === id)) ?? orderDancers("left", project.dancers.map((d) => d.id), stand.shown, project));
  const [gap, setGap] = useState(ripple?.gapBeats ?? 1);
  const [text, setText] = useState(ripple?.text ?? "");
  const dragging = useRef<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const list = useRef<HTMLOListElement>(null);

  const out = project.dancers.filter((d) => !ids.includes(d.id));
  const sort = (next: RippleOrder) => {
    setOrder(next);
    setIds(orderDancers(next, ids, stand.shown, project));
  };
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= ids.length) return;
    const next = [...ids];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    setIds(next);
    setOrder("custom");
  };

  const clip = activeClipAt(project, start + 1e-4);
  const draft: Ripple | null = clip
    ? { id: ripple?.id ?? uid("r_"), sourceId: clip.sourceId, songTime: toSongTime(clip, start), dancerIds: ids, gapBeats: gap, text: text.trim(), author: ripple?.author ?? author, createdAt: ripple?.createdAt ?? Date.now(), updatedAt: Date.now() }
    : null;
  const preview = draft && ids.length ? rippleSummary(draft, project) : "";
  const groups = (project.groups ?? []).filter((g) => g.name.trim() && g.dancerIds.length);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal ripple-maker" role="dialog" aria-label="Ripple" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}>
        <header className="modal-head">
          <h2>{ripple ? "Change the ripple" : "Make a ripple"} <span className="muted small">{blockLabel(block, project.countsPerPhrase)}</span></h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        <p className="muted small">One move passed down a line of dancers, each starting a little after the last.</p>

        <section className="ripple-field">
          <span className="seg-label">Starts on</span>
          <div className="seg" role="group" aria-label="Starts on">
            {block.beats.map((b, i) => <button key={i} aria-pressed={beat === i} onClick={() => setBeat(i)}>{b.count}</button>)}
            <button aria-pressed={and} title="Start on the & after that count" onClick={() => setAnd(!and)}>&amp;</button>
          </div>
        </section>

        <section className="ripple-field">
          <span className="seg-label row-tight">Order <Info side="right">Left and right are the audience's. The order comes from where dancers stand in Blocking at this count. Drag names to change it.</Info></span>
          <div className="seg ripple-orders" role="group" aria-label="Order">
            {ORDERS.filter((o) => o.id !== "group" || groups.length).map((o) => <button key={o.id} aria-pressed={order === o.id} onClick={() => sort(o.id)}>{o.label}</button>)}
            {order === "custom" && <button aria-pressed>Your order</button>}
          </div>
        </section>
        {!stand.hasFormation && <p className="muted small">No formations in Blocking yet, so the order follows the cast list. Drag names to change it.</p>}

        <ol className="ripple-list" ref={list}>
          {ids.map((id, i) => {
            const d = project.dancers.find((x) => x.id === id)!;
            return (
              <li
                key={id}
                className={`${over === i ? "drop-here" : ""}${dragging.current === i && over !== null ? " is-dragging" : ""}`}
                // Drag a name up or down (pointer events, so it works with a finger too); the buttons do the same.
                onPointerDown={(e) => {
                  if (e.button !== 0 || (e.target as Element).closest("button")) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragging.current = i;
                  setOver(i);
                }}
                onPointerMove={(e) => {
                  if (dragging.current === null || !list.current) return;
                  const rows = [...list.current.children] as HTMLElement[];
                  const at = rows.findIndex((row) => e.clientY < row.getBoundingClientRect().bottom);
                  setOver(at < 0 ? rows.length - 1 : at);
                }}
                onPointerUp={() => { if (dragging.current !== null && over !== null) move(dragging.current, over); dragging.current = null; setOver(null); }}
                onPointerCancel={() => { dragging.current = null; setOver(null); }}
              >
                <span className="ripple-grip" aria-hidden>⋮⋮</span>
                <span className="ripple-dot" style={{ background: d.color }} />
                <span className="grow">{d.name.trim() || "?"}</span>
                <button className="icon-btn" aria-label={`Move ${d.name} earlier`} disabled={i === 0} onClick={() => move(i, i - 1)}>↑</button>
                <button className="icon-btn" aria-label={`Move ${d.name} later`} disabled={i === ids.length - 1} onClick={() => move(i, i + 1)}>↓</button>
                <button className="icon-btn" aria-label={`Leave ${d.name} out`} title="Leave out" onClick={() => setIds(ids.filter((x) => x !== id))}><Icon name="x" size={14} /></button>
              </li>
            );
          })}
        </ol>
        {out.length > 0 && (
          <div className="ripple-out">
            <span className="muted small">Not in it:</span>
            {out.map((d) => <button key={d.id} className="chip" onClick={() => { setIds([...ids, d.id]); setOrder("custom"); }}>+ {d.name.trim() || "?"}</button>)}
          </div>
        )}

        <section className="ripple-field">
          <span className="seg-label">Gap</span>
          <div className="seg" role="group" aria-label="Gap between dancers">
            {GAPS.map((g) => <button key={g.beats} aria-pressed={gap === g.beats} onClick={() => setGap(g.beats)}>{g.label}</button>)}
          </div>
        </section>

        <label className="ripple-field ripple-move">
          <span className="seg-label">Move</span>
          <input value={text} placeholder="e.g. arm wave up, body roll down" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && draft && ids.length >= 2) onSave(draft); }} />
        </label>

        {preview && <p className="ripple-preview"><strong>Who goes when:</strong> {preview}</p>}
        {!clip && <p className="muted small">This count isn't on any song in the cut.</p>}

        <div className="ripple-actions">
          {onDelete && <button className="btn btn-ghost" onClick={onDelete}><Icon name="trash" size={15} /> Delete</button>}
          <span className="grow" />
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!draft || ids.length < 2} title={ids.length < 2 ? "A ripple needs at least two dancers" : undefined} onClick={() => draft && onSave(draft)}>{ripple ? "Save" : "Add ripple"}</button>
        </div>
      </div>
    </div>
  );
}
