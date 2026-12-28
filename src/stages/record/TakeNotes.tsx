import { useState } from "react";
import { Icon } from "../../components/Icon";
import { occurrences, momentLabel, songMomentAt, type Block } from "../../lib/script";
import { useProject } from "../../lib/store";
import type { Note, Project, Take } from "../../lib/types";
import { formatTime } from "../../lib/util";
import { NoteEditor } from "../notes/NoteCard";

// The notes written while watching a take, under it in the takes list. A take's notes stay on it until pinned: Pin puts
// one in the plan (Notes, and the prompter while recording), with a link back here. "Ends here" makes a note cover a
// stretch of the music, from its count to the moment you're watching.

// Where a note falls in the take (its own seconds), for sorting and jumping.
export function noteTakeTime(project: Project, note: Note, take: Take) {
  if (note.takeTime !== undefined) return note.takeTime;
  const times = occurrences(project, note.sourceId, note.songTime);
  const t = times.find((x) => x >= take.start - 0.05 && x <= take.start + take.duration + 0.05) ?? times[0];
  return t === undefined ? null : t - take.start;
}

export function TakeNotes({ project, take, blocks, now, onSeek, onNotice }: { project: Project; take: Take; blocks: Block[]; now: number; onSeek: (videoTime: number) => void; onNotice: (text: string) => void }) {
  const { commit } = useProject.getState();
  const [editing, setEditing] = useState<string | null>(null);
  const n = project.countsPerPhrase;
  const musicEnd = blocks.length ? blocks[blocks.length - 1].end : 0;
  const notes = project.notes
    .filter((x) => x.takeId === take.id)
    .map((note) => ({ note, at: noteTakeTime(project, note, take) }))
    .sort((a, b) => (a.at ?? 1e9) - (b.at ?? 1e9));
  if (!notes.length) return <p className="muted small">Press N while watching to note a count. Notes stay on this take until you pin them to the plan.</p>;

  const change = (id: string, fn: (note: Note) => Note) => commit((p) => ({ ...p, notes: p.notes.map((x) => (x.id === id ? { ...fn(x), updatedAt: Date.now() } : x)) }));
  const label = (note: Note, at: number | null) => {
    if (note.takeTime !== undefined) return `After the music, ${formatTime(Math.max(0, take.start + note.takeTime - musicEnd))}`;
    if (at === null) return "Not in the cut anymore";
    const start = momentLabel(blocks, n, take.start + at);
    if (note.endSongTime === undefined) return note.on === "lyric" ? `♪ ${start}` : start;
    const end = occurrences(project, note.sourceId, note.endSongTime).find((t) => t > take.start + at);
    return end === undefined ? start : `${start} → ${momentLabel(blocks, n, end)}`;
  };
  const endHere = (note: Note, at: number | null) => {
    const moment = songMomentAt(project, take.start + now);
    if (at === null || !moment || moment.sourceId !== note.sourceId || moment.songTime <= note.songTime + 0.05)
      return onNotice("Play or move the video to where this note's stretch ends (later in the same song), then press Ends here.");
    change(note.id, (x) => ({ ...x, endSongTime: moment.songTime }));
  };

  return (
    <ul className="take-notes" data-tour="take-notes">
      {notes.map(({ note, at }) => {
        const pinned = !note.takeOnly && note.takeTime === undefined;
        return (
          <li key={note.id} className={`take-note${pinned ? " is-pinned" : ""}`}>
            <button className="take-note-where link" title="Go to this moment" disabled={at === null} onClick={() => at !== null && onSeek(at)}>{label(note, at)}</button>
            {editing === note.id ? (
              <NoteEditor initial={note.text} placeholder="Edit the note" onSave={(text) => { change(note.id, (x) => ({ ...x, text })); setEditing(null); }} onCancel={() => setEditing(null)} />
            ) : (
              <p className="take-note-text" onDoubleClick={() => setEditing(note.id)}>{note.text}</p>
            )}
            <div className="take-note-actions">
              <button
                className={`btn btn-sm${pinned ? " btn-primary" : " btn-ghost"}`}
                aria-pressed={pinned}
                disabled={note.takeTime !== undefined}
                title={note.takeTime !== undefined ? "After the music there's no count to pin it to" : pinned ? "In the plan: shows in Notes and while recording. Click to keep it on this take only." : "Pin to the plan: it shows in Notes and on the prompter while recording"}
                onClick={() => change(note.id, (x) => ({ ...x, takeOnly: pinned ? true : undefined }))}
              >
                <Icon name="pin" size={13} /> {pinned ? "Pinned" : "Pin"}
              </button>
              {note.takeTime === undefined && (note.endSongTime === undefined
                ? <button className="btn btn-sm btn-ghost" title="Make this note cover the music up to the moment you're watching" onClick={() => endHere(note, at)}>Ends here</button>
                : <button className="btn btn-sm btn-ghost" title="Back to a note on one count" onClick={() => change(note.id, (x) => ({ ...x, endSongTime: undefined }))}>One count</button>)}
              <button className="icon-btn" title="Edit" aria-label="Edit note" onClick={() => setEditing(note.id)}><Icon name="pencil" size={14} /></button>
              <button className="icon-btn" title="Delete" aria-label="Delete note" onClick={() => commit((p) => ({ ...p, notes: p.notes.filter((x) => x.id !== note.id) }))}><Icon name="trash" size={14} /></button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
