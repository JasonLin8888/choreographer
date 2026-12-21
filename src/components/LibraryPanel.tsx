import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { library, type LibraryEntry } from "../data/danceLibrary";
import { Icon } from "./Icon";

// The dance library: the techniques, formations, moves and traditions Groovy's assistant may cite, each with where it
// comes from, who made it (where known), its cultural context and sources, so dancers can learn the background.

export function LibraryPanel({ focus, onClose }: { focus?: string | null; onClose: () => void }) {
  const entries = library;
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<string>("all");
  const [openId, setOpenId] = useState<string | null>(focus ?? null);
  const list = useRef<HTMLUListElement>(null);
  const kinds = useMemo(() => [...new Set(entries.map((e) => e.kind))].sort(), [entries]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => (kind === "all" || e.kind === kind) && (!q || [e.name, e.summary, e.origin, e.creator, e.culture, ...(e.goodFor ?? [])].join(" ").toLowerCase().includes(q)));
  }, [entries, search, kind]);

  useEffect(() => {
    if (focus) list.current?.querySelector(`[data-id="${CSS.escape(focus)}"]`)?.scrollIntoView({ block: "center" });
  }, [focus]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal library-modal" role="dialog" aria-label="Dance library" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>Dance library</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" size={16} /></button>
        </div>
        <p className="muted small">Moves, formations, dynamics and traditions Groovy draws on, with their history and sources. When Groovy suggests one, it credits it from here.</p>
        <div className="library-filters">
          <input value={search} placeholder="Search (e.g. ripple, fan, floor, heart)" onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
          <div className="library-kinds">
            {["all", ...kinds].map((k) => <button key={k} className={`chip${kind === k ? " chip-on" : ""}`} onClick={() => setKind(k)}>{k === "all" ? "All" : k}</button>)}
          </div>
        </div>
        <ul className="library-list" ref={list}>
          {shown.map((e) => (
            <li key={e.id} data-id={e.id} className={openId === e.id ? "is-open" : ""}>
              <button className="library-row" aria-expanded={openId === e.id} onClick={() => setOpenId(openId === e.id ? null : e.id)}>
                <strong>{e.name}</strong> <span className="muted small">{e.kind}</span>
                <span className="small library-summary">{e.summary}</span>
              </button>
              {openId === e.id && <EntryDetail e={e} />}
            </li>
          ))}
          {!shown.length && <li className="muted small">Nothing matches.</li>}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

function EntryDetail({ e }: { e: LibraryEntry }) {
  return (
    <div className="library-detail small">
      {e.howTo && <p><b>How</b> {e.howTo}</p>}
      {e.goodFor?.length > 0 && <p><b>Good for</b> {e.goodFor.join(", ")}</p>}
      {e.origin && <p><b>Origin</b> {e.origin}</p>}
      {e.creator && <p><b>Creator</b> {e.creator}</p>}
      {e.culture && <p><b>Culture</b> {e.culture}</p>}
      {e.respect && <p className="respect"><b>With respect</b> {e.respect}</p>}
      {e.sources?.length > 0 && <p><b>Sources</b> {e.sources.map((s, i) => <span key={s.url ?? i}>{i > 0 && " · "}{s.url ? <a href={s.url} target="_blank" rel="noreferrer">{s.title || s.url}</a> : s.title}</span>)}</p>}
    </div>
  );
}
