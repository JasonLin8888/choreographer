import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import type { DriveFile } from "../../lib/google/drive";
import { formatTime, relativeDate } from "../../lib/util";

// Picking rehearsal videos from the dance's Drive folder: everything in it (and in its folders) that isn't in Rehearsal
// yet, grouped by folder, newest first. Videos come from Drive so everyone the dance is shared with can watch them.

interface Props {
  folderName: string;
  files: DriveFile[];
  onAdd: (files: DriveFile[]) => void;
  onClose: () => void;
  single?: boolean; // pick one video (the final recording)
  where?: string; // where the videos go, for the hints
}

export function DrivePicker({ folderName, files, onAdd, onClose, single = false, where = "Rehearsal" }: Props) {
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const groups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const byFolder = new Map<string, DriveFile[]>();
    for (const f of files) {
      if (q && !`${f.folder ?? ""} ${f.name}`.toLowerCase().includes(q)) continue;
      const key = f.folder ?? "";
      byFolder.set(key, [...(byFolder.get(key) ?? []), f]);
    }
    return [...byFolder].map(([folder, list]) => ({ folder, list }));
  }, [files, search]);

  const toggle = (ids: string[], on: boolean) => setPicked((p) => {
    const next = new Set(single ? [] : p);
    for (const id of ids) if (on) next.add(id); else next.delete(id);
    return next;
  });

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal picker" role="dialog" aria-label="Add videos from Drive">
        <header className="modal-head">
          <h2>{single ? "Pick a video from Drive" : "Add videos from Drive"}</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        <p className="muted small"><Icon name="drive" size={13} /> {folderName}: {files.length ? `${files.length} video${files.length > 1 ? "s" : ""} not in ${where} yet` : `every video is already in ${where}`}</p>
        {files.length > 0 && <input className="picker-search" placeholder="Search by name or folder" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />}
        <div className="picker-list">
          {groups.map(({ folder, list }) => {
            const all = list.every((f) => picked.has(f.id));
            return (
              <section key={folder}>
                <label className="picker-folder">
                  {!single && <input type="checkbox" checked={all} onChange={() => toggle(list.map((f) => f.id), !all)} />}
                  <strong>{folder || folderName}</strong>
                  <span className="muted small">{list.length}</span>
                </label>
                <ul>
                  {list.map((f) => (
                    <li key={f.id}>
                      <label className="picker-file">
                        <input type={single ? "radio" : "checkbox"} name="drive-pick" checked={picked.has(f.id)} onChange={(e) => toggle([f.id], e.target.checked)} />
                        <span className="grow">{f.name.replace(/\.[^.]+$/, "")}</span>
                        <span className="muted small">{f.duration ? formatTime(f.duration) : ""}</span>
                        <span className="muted small picker-date">{f.modifiedTime ? relativeDate(Date.parse(f.modifiedTime)) : ""}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          {files.length > 0 && !groups.length && <p className="muted small">No videos match.</p>}
        </div>
        <footer className="picker-foot">
          <span className="muted small grow">Videos on this computer: use “Upload from device” instead; they're saved to this folder.</span>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!picked.size} onClick={() => onAdd(files.filter((f) => picked.has(f.id)))}>{single ? "Use this video" : `Add ${picked.size || ""} video${picked.size === 1 ? "" : "s"}`}</button>
        </footer>
      </div>
    </div>
  );
}
