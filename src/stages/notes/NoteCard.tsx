import { useEffect, useRef, useState } from "react";
import { authorHue, initials } from "../../lib/author";
import type { Dancer, Layer, Note, Part, Project } from "../../lib/types";
import { PartPicker } from "./PartPicker";
import { partOf } from "../../lib/parts";
import { TaggedText } from "../rehearsal/CommentCard";
import { relativeDate } from "../../lib/util";
import { editedLabel } from "../../components/HistoryPanel";
import { lastEditOf, useSync } from "../../lib/cloud";
import { Icon } from "../../components/Icon";
import { NoteReplies } from "../../components/AiReply";

// A note in the margin, like a comment in Google Docs: who wrote it, where it's pinned, and the note itself.

export function Avatar({ name }: { name: string }) {
  return <span className="avatar" style={{ "--hue": authorHue(name) } as React.CSSProperties} title={name}>{initials(name)}</span>;
}

export function NoteEditor({ initial = "", placeholder, onSave, onCancel }: { initial?: string; placeholder: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const area = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, []);
  // Grow with the text.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    if (save && text.trim()) onSave(text.trim());
    else onCancel();
  };

  return (
    <div className="note-editor">
      <textarea
        ref={area}
        rows={2}
        value={text}
        placeholder={placeholder}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            finish(true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish(false);
          }
          e.stopPropagation();
        }}
        onBlur={() => finish(true)}
      />
      <div className="note-editor-actions">
        <span className="muted small">Enter to save · Shift+Enter for a new line</span>
        <button className="btn btn-sm btn-ghost" onMouseDown={(e) => e.preventDefault()} onClick={() => finish(false)}>Cancel</button>
        <button className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => finish(true)} disabled={!text.trim()}>Save</button>
      </div>
    </div>
  );
}

interface CardProps {
  note: Note;
  anchor: string;
  repeat: boolean;
  from?: string;
  active: boolean;
  editing: boolean;
  onSeek: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSave: (text: string, part?: Part | null) => void;
  onCancel: () => void;
  canChange: boolean; // edit and delete it
  cast?: Pick<Project, "dancers" | "groups">; // to choose who the note is for (its part), when there are dancers
  tags?: Dancer[]; // who can be tagged (@Name, @Group, @everyone), to show tags in the text
  onApprove?: () => void; // a suggestion, for an editor: approve it (turning it down deletes it)
  onFrom?: () => void; // a note written on a take: open that take at the moment
  until?: string; // a note on a stretch of the music: where it ends
  onPin?: () => void; // a note written on a take: pin it to the plan, or keep it on the take only
  layers?: Layer[]; // with layers: which one the note is for (a tag; a menu for someone who can change it)
  onLayer?: (layerId: string | undefined) => void;
}

export function NoteCard({ note, anchor, repeat, from, active, editing, onSeek, onEdit, onDelete, onSave, onCancel, canChange, onApprove, onFrom, until, onPin, layers, onLayer, tags = [], cast }: CardProps) {
  const layer = layers?.find((l) => l.id === note.layerId);
  const [part, setPart] = useState<Part | null>(null);
  useEffect(() => { if (editing) setPart(cast ? partOf(note, cast) : null); }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggestion = Boolean(note.suggestedBy);
  const edit = useSync((s) => lastEditOf(s.history, note.id));
  const editedByOther = edit && edit.by.name !== note.author;
  return (
    <article className={`note-card note-${note.on}${active ? " is-now" : ""}${repeat ? " is-repeat" : ""}${suggestion ? " is-suggestion" : ""}${note.takeOnly ? " is-take-only" : ""}`} onClick={() => !editing && onSeek()}>
      <header className="note-head">
        <Avatar name={note.author} />
        <div className="note-who">
          <strong>{note.author}</strong>
          <span className="muted small" title={editedLabel(edit)}>{relativeDate(note.updatedAt)}{editedByOther && ` · edited by ${edit.by.name}`}</span>
        </div>
        {!editing && canChange && (
          <div className="note-actions">
            {onPin && <button className={`icon-btn${note.takeOnly ? "" : " is-on"}`} title={note.takeOnly ? "Pin to the plan (shows while recording too)" : "Unpin: keep it on its take only"} aria-label={note.takeOnly ? "Pin to the plan" : "Unpin"} aria-pressed={!note.takeOnly} onClick={(e) => { e.stopPropagation(); onPin(); }}><Icon name="pin" size={15} /></button>}
            <button className="icon-btn" title="Edit" aria-label="Edit note" onClick={(e) => { e.stopPropagation(); onEdit(); }}><Icon name="pencil" size={15} /></button>
            <button className="icon-btn" title="Delete" aria-label="Delete note" onClick={(e) => { e.stopPropagation(); onDelete(); }}><Icon name="trash" size={15} /></button>
          </div>
        )}
      </header>
      <p className="note-anchor">{suggestion && <span className="note-tag suggestion-tag">suggestion</span>}{anchor}{until && <> → {until}</>}{repeat && <span className="note-tag">repeat</span>}{from && (onFrom ? <button className="note-tag note-tag-link" title="Watch that moment in Record" onClick={(e) => { e.stopPropagation(); onFrom(); }}>from {from}</button> : <span className="note-tag">from {from}</span>)}{note.takeOnly && <span className="note-tag">not pinned</span>}{layers && layers.length > 0 && (onLayer && canChange ? (
        <select className="note-tag note-layer-pick" style={layer ? ({ "--layer": layer.color } as React.CSSProperties) : undefined} value={note.layerId ?? ""} aria-label="Layer" title="Which layer (choreography) this note is for" onClick={(e) => e.stopPropagation()} onChange={(e) => onLayer(e.target.value || undefined)}>
          <option value="">every layer</option>
          {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      ) : layer && <span className="layer-tag" style={{ "--layer": layer.color } as React.CSSProperties}>{layer.name}</span>)}</p>
      {editing && cast && note.on === "count" && <PartPicker cast={cast} value={part} onChange={setPart} />}
      {editing ? <NoteEditor initial={note.text} placeholder="Edit the note (type @Name to tag a dancer, a group, or @everyone)" onSave={(text) => onSave(text, cast && note.on === "count" ? part : undefined)} onCancel={onCancel} /> : <p className="note-text"><TaggedText text={note.text} dancers={tags} /></p>}
      {!editing && <NoteReplies id={note.id} replies={note.replies} />}
      {onApprove && !editing && (
        <div className="suggestion-actions" onClick={(e) => e.stopPropagation()}>
          <button className="btn btn-sm btn-primary" onClick={onApprove}>Approve</button>
          <button className="btn btn-sm btn-ghost" onClick={onDelete}>Turn down</button>
        </div>
      )}
      {suggestion && !onApprove && !editing && <p className="muted small suggestion-wait">Waiting for the choreographer to approve</p>}
    </article>
  );
}

export function DraftCard({ author, anchor, on, suggest, onSave, onCancel, cast }: { author: string; anchor: string; on: Note["on"]; suggest?: boolean; onSave: (text: string, part?: Part | null) => void; onCancel: () => void; cast?: Pick<Project, "dancers" | "groups"> }) {
  const [part, setPart] = useState<Part | null>(null);
  return (
    <article className={`note-card note-${on} note-draft${suggest ? " is-suggestion" : ""}`}>
      <header className="note-head">
        <Avatar name={author} />
        <div className="note-who"><strong>{author}</strong></div>
      </header>
      <p className="note-anchor">{suggest && <span className="note-tag suggestion-tag">suggestion</span>}{anchor}</p>
      {cast && on === "count" && <PartPicker cast={cast} value={part} onChange={setPart} />}
      <NoteEditor placeholder={on === "count" ? "e.g. hit the arms out on 5, body roll 6-7-8" : "e.g. point to the crowd on this lyric"} onSave={(text) => onSave(text, part)} onCancel={onCancel} />
    </article>
  );
}
