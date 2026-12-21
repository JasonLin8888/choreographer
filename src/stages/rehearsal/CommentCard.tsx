import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { splitTags, tagQuery } from "../../lib/comments";
import type { Comment, Dancer, Reply } from "../../lib/types";
import { relativeDate } from "../../lib/util";
import { Avatar } from "../notes/NoteCard";
import { AiThinking } from "../../components/AiReply";

// A rehearsal comment: who wrote it, the frame and count it's on, the text with tagged dancers, a "fixed" check, and
// replies. Typing "@" suggests dancers from Blocking.

export function TaggedText({ text, dancers }: { text: string; dancers: Dancer[] }) {
  return (
    <>
      {splitTags(text, dancers).map((p, i) =>
        p.dancer ? <span key={i} className="tag" style={{ "--tag": p.dancer.color } as React.CSSProperties}>{p.text}</span> : <span key={i}>{p.text}</span>,
      )}
    </>
  );
}

interface InputProps {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  dancers: Dancer[];
  placeholder: string;
  rows?: number;
  autoFocus?: boolean;
}

export function TagInput({ value, onChange, onSubmit, onCancel, dancers, placeholder, rows = 2, autoFocus }: InputProps) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  const [closed, setClosed] = useState(false);
  const query = closed ? null : tagQuery(value, caret, dancers);

  useEffect(() => {
    if (!autoFocus || !area.current) return;
    area.current.focus();
    area.current.setSelectionRange(value.length, value.length);
  }, [autoFocus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  useEffect(() => setPick(0), [query?.query]);

  const insert = (dancer: Dancer) => {
    if (!query) return;
    const before = value.slice(0, query.at);
    const after = value.slice(caret).replace(/^\S*/, "");
    const text = `${before}@${dancer.name.trim()} ${after.replace(/^ /, "")}`;
    const at = before.length + dancer.name.trim().length + 2;
    onChange(text);
    requestAnimationFrame(() => {
      area.current?.setSelectionRange(at, at);
      setCaret(at);
    });
  };

  return (
    <div className="tag-input">
      <textarea
        ref={area}
        rows={rows}
        value={value}
        placeholder={placeholder}
        onChange={(e) => { onChange(e.target.value); setCaret(e.target.selectionStart); setClosed(false); }}
        onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (query) {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setPick((p) => (p + (e.key === "ArrowDown" ? 1 : -1) + query.matches.length) % query.matches.length);
              return;
            }
            if (e.key === "Enter" || e.key === "Tab") {
              e.preventDefault();
              insert(query.matches[pick] ?? query.matches[0]);
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setClosed(true);
              return;
            }
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />
      {query && (
        <ul className="tag-menu" role="listbox">
          {query.matches.slice(0, 8).map((d, i) => (
            <li key={d.id} role="option" aria-selected={i === pick} onMouseDown={(e) => { e.preventDefault(); insert(d); }} onMouseEnter={() => setPick(i)}>
              <span className="tag-dot" style={{ background: d.color }} />{d.name}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface CardProps {
  comment: Comment;
  anchor: string;
  dancers: Dancer[];
  author: string;
  selected: boolean;
  now: boolean;
  onSelect: () => void;
  onToggleFixed: () => void;
  onEdit: (text: string) => void;
  onDelete: () => void;
  onReply: (text: string) => void;
  onDeleteReply: (id: string) => void;
  // What this person may do (in a shared dance, it depends on their role and who wrote what).
  can?: { fix: boolean; change: boolean; reply: boolean; deleteReply: (reply: Reply) => boolean };
}

const EVERYTHING = { fix: true, change: true, reply: true, deleteReply: () => true };

export function CommentCard({ comment, anchor, dancers, author, selected, now, onSelect, onToggleFixed, onEdit, onDelete, onReply, onDeleteReply, can = EVERYTHING }: CardProps) {
  const [editing, setEditing] = useState<string | null>(null);
  const [reply, setReply] = useState("");
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selected) card.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selected]);

  const sendReply = () => {
    if (!reply.trim()) return;
    onReply(reply.trim());
    setReply("");
  };

  return (
    <article ref={card} className={`comment-card${selected ? " selected" : ""}${now ? " is-now" : ""}${comment.fixed ? " is-fixed" : ""}`} onClick={() => editing === null && onSelect()}>
      <header className="note-head">
        <Avatar name={comment.author} />
        <div className="note-who">
          <strong>{comment.author}</strong>
          <span className="muted small">{relativeDate(comment.createdAt)}</span>
        </div>
        <button
          disabled={!can.fix}
          className={`fixed-btn${comment.fixed ? " on" : ""}`}
          aria-pressed={comment.fixed}
          title={!can.fix ? (comment.fixed ? `Fixed${comment.fixedBy ? ` (checked by ${comment.fixedBy})` : ""}` : "Not fixed yet. The choreographer checks it off.") : comment.fixed ? `Fixed${comment.fixedBy ? ` (checked by ${comment.fixedBy})` : ""}. Click to reopen.` : "Mark as fixed"}
          onClick={(e) => { e.stopPropagation(); onToggleFixed(); }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
          {comment.fixed ? "Fixed" : "Fix"}
        </button>
      </header>
      <p className="note-anchor">
        {anchor}
        {comment.marks.length > 0 && <span className="note-tag">drawing</span>}
      </p>
      {editing !== null ? (
        <div onClick={(e) => e.stopPropagation()}>
          <TagInput value={editing} onChange={setEditing} dancers={dancers} placeholder="Edit the comment" autoFocus onSubmit={() => { if (editing.trim()) onEdit(editing.trim()); setEditing(null); }} onCancel={() => setEditing(null)} />
          <div className="note-editor-actions">
            <span className="muted small" />
            <button className="btn btn-sm btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-sm btn-primary" disabled={!editing.trim()} onClick={() => { onEdit(editing.trim()); setEditing(null); }}>Save</button>
          </div>
        </div>
      ) : (
        comment.text && <p className="note-text"><TaggedText text={comment.text} dancers={dancers} /></p>
      )}

      {comment.replies.length > 0 && (
        <ul className="replies">
          {comment.replies.map((r) => (
            <li key={r.id} className={`reply${r.ai ? " is-ai" : ""}`}>
              <Avatar name={r.author} />
              <div>
                <p className="small"><strong>{r.author}</strong>{r.ai && <span className="ai-badge" title="Written by Groovy's AI assistant choreographer"> AI</span>} <span className="muted">{relativeDate(r.createdAt)}</span></p>
                <p className="note-text"><TaggedText text={r.text} dancers={dancers} /></p>
              </div>
              {selected && can.deleteReply(r) && <button className="icon-btn reply-delete" title="Delete reply" aria-label="Delete reply" onClick={(e) => { e.stopPropagation(); onDeleteReply(r.id); }}><Icon name="x" size={13} /></button>}
            </li>
          ))}
        </ul>
      )}

      <AiThinking id={comment.id} />

      {selected && editing === null && (can.reply || can.change) && (
        <div className="comment-foot" onClick={(e) => e.stopPropagation()}>
          {can.reply && <TagInput value={reply} onChange={setReply} dancers={dancers} placeholder={`Reply as ${author}`} rows={1} onSubmit={sendReply} onCancel={() => setReply("")} />}
          <div className="note-editor-actions">
            {can.change && <button className="icon-btn" title="Edit" aria-label="Edit comment" onClick={() => setEditing(comment.text)}><Icon name="pencil" size={15} /></button>}
            {can.change && <button className="icon-btn" title="Delete" aria-label="Delete comment" onClick={onDelete}><Icon name="trash" size={15} /></button>}
            <span className="muted small" />
            {reply.trim() && <button className="btn btn-sm btn-primary" onClick={sendReply}>Reply</button>}
          </div>
        </div>
      )}
    </article>
  );
}
