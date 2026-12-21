import { useState } from "react";
import { useAiThinking } from "../lib/aiReplies";
import type { Reply } from "../lib/types";
import { relativeDate } from "../lib/util";
import { Icon } from "./Icon";
import "./assistant.css";

// Replies under a note (Notes, Record), with Groovy's AI replies marked as AI, and "Groovy is thinking…" while one is
// on its way.
export function NoteReplies({ id, replies }: { id: string; replies?: Reply[] }) {
  const busy = useAiThinking((s) => Boolean(s.busy[id]));
  const failed = useAiThinking((s) => s.failed[id]);
  if (!replies?.length && !busy && !failed) return null;
  return (
    <div className="note-replies" onClick={(e) => e.stopPropagation()}>
      {(replies ?? []).map((r) => <ReplyView key={r.id} reply={r} />)}
      <AiThinking id={id} />
    </div>
  );
}

export function ReplyView({ reply }: { reply: Reply }) {
  const [more, setMore] = useState(false);
  const long = reply.text.length > 220;
  return (
    <div className={reply.ai ? "ai-reply" : "human-reply"}>
      <span className="ai-who">{reply.ai && <Icon name="sparkle" size={12} />}{reply.author}{reply.ai && " · AI"} <span className="muted small">{relativeDate(reply.createdAt)}</span></span>
      <p>{long && !more ? `${reply.text.slice(0, 200).trimEnd()}…` : reply.text}</p>
      {long && <button className="link small" onClick={() => setMore(!more)}>{more ? "Less" : "More"}</button>}
    </div>
  );
}

// "Groovy is thinking…" for a comment or note being answered (or why it couldn't be).
export function AiThinking({ id }: { id: string }) {
  const busy = useAiThinking((s) => Boolean(s.busy[id]));
  const failed = useAiThinking((s) => s.failed[id]);
  if (busy) return <p className="ai-thinking"><Icon name="sparkle" size={12} /> Groovy is thinking…</p>;
  if (failed) return <p className="ai-thinking muted" title={failed}>Groovy couldn't reply: {failed}</p>;
  return null;
}
