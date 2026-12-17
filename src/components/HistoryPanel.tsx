import { useEffect, useMemo, useState } from "react";
import { canEdit } from "../lib/cloud";
import { useHistory } from "../lib/localHistory";
import { useProject } from "../lib/store";
import type { Formation } from "../lib/types";
import { restoreFormation } from "../stages/blocking/FormationVersions";
import { relativeDate } from "../lib/util";
import { Avatar } from "../stages/notes/NoteCard";
import { Icon } from "./Icon";

// The history of a dance: who changed what, newest first, in plain words. A shared dance's is seen by the choreography
// team (owner, co-choreographers, assistants); one that isn't shared keeps its own in this browser.

export function HistoryButton() {
  const [open, setOpen] = useState(false);
  const count = useHistory().length;
  return (
    <>
      <button className="icon-btn" title="History: who changed what" aria-label="History" aria-expanded={open} onClick={() => setOpen(!open)} disabled={!count && !open}>
        <Icon name="history" />
      </button>
      {open && <HistoryPanel onClose={() => setOpen(false)} />}
    </>
  );
}

function HistoryPanel({ onClose }: { onClose: () => void }) {
  const history = useHistory();
  const [who, setWho] = useState("");
  const people = useMemo(() => [...new Map(history.map((e) => [e.by.email, e.by.name])).entries()], [history]);
  const shown = who ? history.filter((e) => e.by.email === who) : history;
  const share = useProject((s) => s.project?.share);
  const canRestore = !share || canEdit(share.role);
  // Formations this change touched that the entry saved as they were before, to put back.
  const restorable = (before: Record<string, string> | undefined, ids: string[]) => ids.filter((id) => before?.[id]).map((id) => JSON.parse(before![id]) as Formation);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside className="history-panel" aria-label="History">
      <header className="history-head">
        <h3><Icon name="history" size={16} /> History</h3>
        {people.length > 1 && (
          <select value={who} onChange={(e) => setWho(e.target.value)} aria-label="Whose changes">
            <option value="">Everyone</option>
            {people.map(([email, name]) => <option key={email} value={email}>{name}</option>)}
          </select>
        )}
        <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
      </header>
      <ol className="history-list">
        {shown.map((e) => (
          <li key={e.id} className="history-entry">
            <Avatar name={e.by.name} />
            <div>
              <p className="small"><strong>{e.by.name}</strong> <span className="muted">{relativeDate(e.at)}</span></p>
              <ul>
                {e.changes.map((c, i) => {
                  const old = canRestore ? restorable(e.before, c.ids) : [];
                  return (
                    <li key={i} className="small">
                      {c.text}
                      {old.length > 0 && (
                        <button className="link small history-restore" title="Put the formation back as it was before this change" onClick={() => useProject.getState().commit((p) => old.reduce(restoreFormation, p))}>
                          Restore
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          </li>
        ))}
        {!shown.length && <li className="muted small">No changes yet. Edits show up here as they are made.</li>}
      </ol>
    </aside>
  );
}

// "Edited by Ben · 2 min ago", for a thing that has been changed since the dance was shared.
export function editedLabel(entry: { by: { name: string }; at: number } | undefined) {
  return entry ? `Last edited by ${entry.by.name}, ${relativeDate(entry.at)}` : undefined;
}
