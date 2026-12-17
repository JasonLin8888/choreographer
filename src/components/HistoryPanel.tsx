import { useEffect, useMemo, useState } from "react";
import { useSync } from "../lib/cloud";
import { relativeDate } from "../lib/util";
import { Avatar } from "../stages/notes/NoteCard";
import { Icon } from "./Icon";

// The history of a shared dance: who changed what, newest first, in plain words. Only the choreography team (owner,
// co-choreographers, assistants) sees it.

export function HistoryButton() {
  const [open, setOpen] = useState(false);
  const count = useSync((s) => s.history.length);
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
  const history = useSync((s) => s.history);
  const [who, setWho] = useState("");
  const people = useMemo(() => [...new Map(history.map((e) => [e.by.email, e.by.name])).entries()], [history]);
  const shown = who ? history.filter((e) => e.by.email === who) : history;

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
                {e.changes.map((c, i) => <li key={i} className="small">{c.text}</li>)}
              </ul>
            </div>
          </li>
        ))}
        {!shown.length && <li className="muted small">No changes yet. Edits made after the dance was shared show up here.</li>}
      </ol>
    </aside>
  );
}

// "Edited by Ben · 2 min ago", for a thing that has been changed since the dance was shared.
export function editedLabel(entry: { by: { name: string }; at: number } | undefined) {
  return entry ? `Last edited by ${entry.by.name}, ${relativeDate(entry.at)}` : undefined;
}
