import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AI_AUTHOR, askAssistant, buildContext, libraryEntry, spanAt, suggestionText, type Answer, type Frame, type Span, type Suggestion, type Task } from "../lib/assistant";
import { setAiReplies } from "../lib/aiReplies";
import { canEdit } from "../lib/cloud";
import { buildScript, songMomentAt } from "../lib/script";
import { useProject } from "../lib/store";
import type { Note, Part, Project } from "../lib/types";
import { uid } from "../lib/util";
import { Icon } from "./Icon";
import { Info } from "./Info";
import { usePlayhead } from "./Transport";
import { LibraryPanel } from "./LibraryPanel";
import "./assistant.css";

// "Ask Groovy": the assistant choreographer, on Notes, Record and Blocking. A button opens a panel at the side: the
// moment it's about (the 8-count at the playhead, or a few), quick questions or your own, and the ideas that come
// back as cards. Sourced ideas show their library entry's history and credit; the rest are marked as Groovy's idea.

export const WHAT_IT_SEES = "Your question, this part's music and lyrics, its notes, and the formation go to Claude (an AI) through Harvard's HUIT. On Record, a few still frames of the take and its body tracking go too. Nothing else from the dance is sent.";

interface Props {
  task: Task;
  at?: number; // timeline seconds: the moment being watched (the playhead when missing)
  prompts: string[];
  // Record: still frames for the span (and their sizes), and anything else to tell (body tracking).
  frames?: (span: Span) => Promise<Frame[]>;
  extra?: (span: Span) => Promise<string>;
  tour?: string;
}

const SPANS = [1, 2, 4];

export function AskGroovy({ task, at, prompts, frames, extra, tour }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn btn-sm ask-btn${open ? " btn-accent" : ""}`} data-tour={tour} aria-expanded={open} onClick={() => setOpen(!open)} title="Ideas from Groovy's AI assistant choreographer">
        <Icon name="sparkle" size={15} /> Ask Groovy
      </button>
      {open && createPortal(<AskPanel task={task} at={at} prompts={prompts} frames={frames} extra={extra} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function AskPanel({ task, at: given, prompts, frames, extra, onClose }: Omit<Props, "tour"> & { onClose: () => void }) {
  const project = useProject((s) => s.project)!;
  const { position } = usePlayhead();
  const at = given ?? position;
  const [count, setCount] = useState(1);
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<(Answer & { span: Span & { label: string }; asked: string; sent?: string }) | null>(null);
  const [gone, setGone] = useState(new Set<number>());
  const [liked, setLiked] = useState(new Set<number>());
  const [added, setAdded] = useState(new Set<number>());
  const [libraryOpen, setLibraryOpen] = useState<string | null | false>(false);
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const span = spanAt(project, at, count, blocks);
  const editor = canEdit(project.share?.role);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);

  async function ask(q: string) {
    if (busy) return;
    setError(null);
    setBusy("Reading the music and notes…");
    const asked = span;
    try {
      const more = extra ? await extra(asked).catch(() => "") : "";
      const built = await buildContext(project, asked, q, more);
      let images: Frame[] = [];
      if (frames) {
        setBusy("Taking a few still frames…");
        images = await frames(asked).catch(() => []);
      }
      setBusy("Groovy is thinking…");
      const result = await askAssistant({ task, question: q, context: built.context, library: built.library, images });
      if (!live.current) return;
      const kb = images.reduce((sum, f) => sum + f.bytes, 0) / 1024;
      setAnswer({ ...result, span: asked, asked: q, sent: images.length ? `${images.length} still frame${images.length > 1 ? "s" : ""} (${Math.round(kb)} KB)` : undefined });
      setGone(new Set());
      setLiked(new Set());
      setAdded(new Set());
    } catch (e) {
      if (live.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (live.current) setBusy(null);
    }
  }

  function addNote(s: Suggestion, i: number) {
    if (!answer) return;
    const moment = songMomentAt(project, answer.span.from + 1e-3);
    if (!moment) return;
    const now = Date.now();
    const part = partFrom(s.part, project);
    const note: Note = { id: uid(), ...moment, on: "count", text: suggestionText(s, true), author: AI_AUTHOR, createdAt: now, updatedAt: now, ai: true, ...(part ? { part } : {}) };
    useProject.getState().commit((p) => ({ ...p, notes: [...p.notes, note] }));
    setAdded(new Set(added).add(i));
  }

  return (
    <aside className="ask-panel" role="dialog" aria-label="Ask Groovy">
      <header className="ask-head">
        <Icon name="sparkle" size={17} />
        <strong>Ask Groovy</strong>
        <span className="ai-badge">AI</span>
        <Info side="bottom" label="What Groovy sees">{WHAT_IT_SEES}</Info>
        <span className="grow" />
        <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" size={16} /></button>
      </header>
      <p className="muted small ask-intro">An assistant choreographer: ideas for moves, formations, dynamics and textures. Ideas from the dance library come with their history and sources; the rest are marked as Groovy's own.</p>

      <div className="ask-span">
        <span className="small">About <strong>{span.label}</strong></span>
        {task !== "record" && (
          <div className="seg" role="group" aria-label="How much of the dance">
            <span className="seg-label">{project.countsPerPhrase}-counts</span>
            {SPANS.map((c) => <button key={c} aria-pressed={count === c} title={c === 1 ? "Just this one" : `This one and the next ${c - 1}`} onClick={() => setCount(c)}>{c}</button>)}
          </div>
        )}
      </div>

      <div className="ask-prompts">
        {prompts.map((p) => <button key={p} className="chip" disabled={Boolean(busy)} onClick={() => { setQuestion(p); void ask(p); }}>{p}</button>)}
      </div>
      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); if (question.trim()) void ask(question.trim()); }}>
        <textarea rows={2} value={question} placeholder="Ask anything: “I'm too high here, how can I change levels?”" onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (question.trim()) void ask(question.trim()); } }} />
        <button className="btn btn-sm btn-primary" disabled={!question.trim() || Boolean(busy)}>Ask</button>
      </form>

      {busy && <p className="ask-busy working small"><span className="dots" /> {busy}</p>}
      {error && <p className="ask-error small">{error}</p>}

      {answer && (
        <div className="ask-answer">
          <p className="ask-text"><span className="muted small">“{answer.asked}” · {answer.span.label}{answer.sent ? ` · sent ${answer.sent}` : ""}</span><br />{answer.text}</p>
          {answer.suggestions.map((s, i) => !gone.has(i) && (
            <SuggestionCard
              key={i}
              s={s}
              liked={liked.has(i)}
              added={added.has(i)}
              canAdd={editor}
              onAdd={() => addNote(s, i)}
              onLike={() => setLiked(new Set(liked).add(i))}
              onDismiss={() => setGone(new Set(gone).add(i))}
              onLibrary={(id) => setLibraryOpen(id)}
            />
          ))}
          {answer.suggestions.length > 0 && answer.suggestions.every((_, i) => gone.has(i)) && <p className="muted small">All dismissed. Ask again for more.</p>}
        </div>
      )}

      <footer className="ask-foot">
        <AiRepliesSwitch />
        <button className="link small" onClick={() => setLibraryOpen(null)}><Icon name="book" size={14} /> Browse the dance library</button>
        <span className="muted small">Ideas by AI: check them with your eyes and your dancers' bodies.</span>
      </footer>
      {libraryOpen !== false && <LibraryPanel focus={libraryOpen} onClose={() => setLibraryOpen(false)} />}
    </aside>
  );
}

export function SuggestionCard({ s, liked, added, canAdd, onAdd, onLike, onDismiss, onLibrary }: { s: Suggestion; liked?: boolean; added?: boolean; canAdd: boolean; onAdd?: () => void; onLike?: () => void; onDismiss?: () => void; onLibrary?: (id: string) => void }) {
  const [copied, setCopied] = useState(false);
  const entries = s.libraryIds.map(libraryEntry).filter((e): e is NonNullable<typeof e> => Boolean(e));
  return (
    <article className="suggestion-card">
      <header>
        <strong>{s.title}</strong>
        {s.sourced ? <span className="src-badge sourced">Sourced</span> : <span className="src-badge idea">Groovy's idea</span>}
      </header>
      {s.part && <p className="small muted">For: {s.part}</p>}
      <p><b>What</b> {s.what}</p>
      {s.why && <p><b>Why here</b> {s.why}</p>}
      {s.howTo && <p><b>How</b> {s.howTo}</p>}
      {s.sources.length > 0 && (
        <p className="small sources">Sources: {s.sources.map((x, i) => <span key={x.url}>{i > 0 && " · "}<a href={x.url} target="_blank" rel="noreferrer">{x.title || x.url}</a></span>)}</p>
      )}
      {entries.length > 0 && (
        <details className="history">
          <summary>History and credit</summary>
          {entries.map((e) => (
            <div key={e.id} className="history-entry">
              <strong>{e.name}</strong> <span className="muted small">{e.kind}</span>
              {e.origin && <p><b>Origin</b> {e.origin}</p>}
              {e.creator && <p><b>Creator</b> {e.creator}</p>}
              {e.culture && <p><b>Culture</b> {e.culture}</p>}
              {e.respect && <p className="respect"><b>With respect</b> {e.respect}</p>}
              {onLibrary && <button className="link small" onClick={() => onLibrary(e.id)}>Open in the library</button>}
            </div>
          ))}
        </details>
      )}
      <div className="suggestion-actions">
        {canAdd && onAdd && <button className="btn btn-sm" disabled={added} onClick={onAdd}>{added ? "Added" : "Add as a note"}</button>}
        <button className="btn btn-sm btn-ghost" onClick={() => { void navigator.clipboard.writeText(suggestionText(s, true)); setCopied(true); setTimeout(() => setCopied(false), 1500); }}><Icon name="copy" size={14} /> {copied ? "Copied" : "Copy"}</button>
        <span className="grow" />
        {onLike && <button className={`icon-btn${liked ? " is-on" : ""}`} title="Useful" aria-label="Useful" aria-pressed={liked} onClick={onLike}><Icon name="thumbUp" size={15} /></button>}
        {onDismiss && <button className="icon-btn" title="Not useful: dismiss" aria-label="Not useful: dismiss" onClick={onDismiss}><Icon name="thumbDown" size={15} /></button>}
      </div>
    </article>
  );
}

// "Front line", "Ana & Cal", "Ana, Cal": groups and dancers named in the suggestion's part.
export function partFrom(text: string | undefined, project: Pick<Project, "dancers" | "groups">): Part | null {
  if (!text || /^\s*everyone\s*$/i.test(text)) return null;
  const t = text.toLowerCase();
  const groupIds = (project.groups ?? []).filter((g) => g.name.trim() && t.includes(g.name.trim().toLowerCase())).map((g) => g.id);
  const dancerIds = project.dancers.filter((d) => d.name.trim() && t.includes(d.name.trim().toLowerCase())).map((d) => d.id);
  if (!groupIds.length && (!dancerIds.length || dancerIds.length === project.dancers.length)) return null; // everyone
  return { groupIds, dancerIds };
}

// The per-dance switch for Groovy's replies to new comments and notes. Only the dance's owner sees it (their browser is
// the one that writes the replies).
export function AiRepliesSwitch() {
  const project = useProject((s) => s.project);
  if (!project || (project.share && project.share.role !== "owner")) return null;
  const on = project.aiReplies !== false;
  return (
    <span className="row-tight ai-replies-switch">
      <label className="small"><input type="checkbox" checked={on} onChange={(e) => setAiReplies(e.target.checked)} /> Groovy replies to comments</label>
      <Info>When someone adds a note or a rehearsal comment, Groovy (AI) replies with an idea, marked as AI. It sees the comment, that part's music, lyrics, notes and formation, and a few still frames of the video when the comment is on one. Only new comments get a reply.</Info>
    </span>
  );
}
