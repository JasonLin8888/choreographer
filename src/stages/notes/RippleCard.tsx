import { Icon } from "../../components/Icon";
import { rippleCounts } from "../../lib/parts";
import type { Project, Ripple } from "../../lib/types";

// A ripple in the margin of its 8-count: the move, and who goes on which count.
export function RippleCard({ ripple, project, repeat, active, me, canChange, onSeek, onEdit, onDelete }: { ripple: Ripple; project: Project; repeat: boolean; active: boolean; me?: string | null; canChange: boolean; onSeek: () => void; onEdit: () => void; onDelete: () => void }) {
  const counts = rippleCounts(ripple, project);
  const gap = ripple.gapBeats === 0.5 ? "an & apart" : ripple.gapBeats === 1 ? "a count apart" : `${ripple.gapBeats} counts apart`;
  return (
    <article className={`note-card ripple-card${active ? " is-now" : ""}${repeat ? " is-repeat" : ""}`} onClick={onSeek}>
      <header className="note-head">
        <span className="ripple-badge"><Icon name="follow" size={13} /> Ripple</span>
        <span className="muted small grow">{gap}</span>
        {canChange && (
          <div className="note-actions">
            <button className="icon-btn" title="Edit" aria-label="Edit ripple" onClick={(e) => { e.stopPropagation(); onEdit(); }}><Icon name="pencil" size={15} /></button>
            <button className="icon-btn" title="Delete" aria-label="Delete ripple" onClick={(e) => { e.stopPropagation(); onDelete(); }}><Icon name="trash" size={15} /></button>
          </div>
        )}
      </header>
      {ripple.text && <p className="note-text">{ripple.text}</p>}
      <ol className="ripple-order">
        {counts.map(({ dancer, count }) => (
          <li key={dancer.id} className={dancer.id === me ? "is-me" : ""} style={{ "--part": dancer.color } as React.CSSProperties}>
            <span className="ripple-dot" />{dancer.name.trim() || "?"} <strong>{count}</strong>
          </li>
        ))}
      </ol>
    </article>
  );
}
