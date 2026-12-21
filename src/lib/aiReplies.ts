import { useEffect } from "react";
import { create } from "zustand";
import { AI_AUTHOR, AssistantError, askAssistant, buildContext, captureFrames, libraryEntry, poseMeasures, spanAt, type Answer, type Frame } from "./assistant";
import { taggedIds, taggables } from "./comments";
import { useGoogle } from "./google/auth";
import { loadFile } from "./storage";
import { buildScript, momentLabel, occurrences } from "./script";
import { useProject } from "./store";
import type { Comment, Note, Project, Reply, Take } from "./types";
import { formatTime, uid } from "./util";

// Groovy (AI) replies to every new comment (Rehearsal) and note (Notes, Record), with an idea that answers it. Only the
// dance's owner's browser writes the replies (a dance that isn't shared is its owner's), so a shared dance doesn't get
// one reply per person who has it open; each comment gets one reply, once. Only comments and notes made after Groovy
// started replying get one (not the whole backlog), and it can be turned off per dance (Project.aiReplies).

// What's being answered now (by comment or note id), or why it couldn't be.
export const useAiThinking = create<{ busy: Record<string, true>; failed: Record<string, string> }>(() => ({ busy: {}, failed: {} }));

const WAIT = 3000; // after a comment is made, in case it's edited right away
const tried = new Set<string>();
let running = false;

const isOwner = (p: Project) => !p.share || p.share.role === "owner";
const hasAiReply = (replies: Reply[] | undefined) => (replies ?? []).some((r) => r.ai);

export function useAiReplies() {
  const project = useProject((s) => s.project);
  useEffect(() => {
    if (!project || !isOwner(project) || project.aiReplies === false) return;
    if (project.aiSince === undefined) {
      useProject.getState().update((p) => (p.id === project.id ? { ...p, aiSince: Date.now() } : p));
      return;
    }
    const timer = window.setTimeout(() => void work(), WAIT);
    return () => window.clearTimeout(timer);
  }, [project]);
}

type Job = { kind: "comment"; item: Comment } | { kind: "note"; item: Note };

function nextJob(p: Project): Job | null {
  const since = p.aiSince ?? Infinity;
  const fresh = Date.now() - WAIT;
  for (const c of p.comments) if (c.createdAt > since && c.createdAt < fresh && !tried.has(c.id) && c.text.trim() && !hasAiReply(c.replies)) return { kind: "comment", item: c };
  for (const n of p.notes) if (n.createdAt > since && n.createdAt < fresh && !tried.has(n.id) && !n.ai && n.author !== AI_AUTHOR && n.text.trim() && !hasAiReply(n.replies)) return { kind: "note", item: n };
  return null;
}

async function work() {
  if (running) return;
  running = true;
  try {
    for (;;) {
      const p = useProject.getState().project;
      if (!p || !isOwner(p) || p.aiReplies === false) return;
      const job = nextJob(p);
      if (!job) return;
      tried.add(job.item.id);
      useAiThinking.setState((s) => ({ busy: { ...s.busy, [job.item.id]: true } }));
      try {
        const answer = await answerFor(p, job);
        writeReply(p.id, job, replyText(answer));
      } catch (e) {
        if (e instanceof AssistantError && e.status === 429) {
          // Asked too often: try this one again in a minute.
          window.setTimeout(() => { tried.delete(job.item.id); void work(); }, 60_000);
          continue;
        }
        useAiThinking.setState((s) => ({ failed: { ...s.failed, [job.item.id]: e instanceof Error ? e.message : String(e) } }));
      } finally {
        useAiThinking.setState((s) => {
          const busy = { ...s.busy };
          delete busy[job.item.id];
          return { busy };
        });
      }
    }
  } finally {
    running = false;
  }
}

async function framesFrom(take: Take | undefined, at: number): Promise<Frame[]> {
  if (!take) return [];
  const blob = await loadFile(take.fileKey).catch(() => undefined); // only a copy already on this computer
  if (!blob) return [];
  const url = URL.createObjectURL(blob);
  try {
    return await captureFrames(url, at < 0.4 ? [at, at + 0.4, at + 0.8] : [at - 0.4, at, at + 0.4], (t) => `${take.name} at ${t.toFixed(1)} s`);
  } catch {
    return [];
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function answerFor(p: Project, job: Job): Promise<Answer> {
  const blocks = buildScript(p);
  if (job.kind === "comment") {
    const c = job.item;
    const take = p.takes.find((t) => t.id === c.takeId);
    const time = (take?.start ?? 0) + c.time;
    const span = spanAt(p, time, 1, blocks);
    const tagged = taggedIds(c.text, taggables(p)).map((id) => taggables(p).find((d) => d.id === id)?.name).filter(Boolean);
    const extra = [
      `This is a ${take?.kind === "final" ? "final recording" : take?.kind === "rehearsal" ? "rehearsal" : "practice"} video comment by ${c.author}, on "${take?.name ?? "a video"}" at ${formatTime(c.time)} into it (${momentLabel(blocks, p.countsPerPhrase, time) || "not lined up with the music"}).`,
      tagged.length ? `It tags: ${tagged.join(", ")}.` : "",
      c.marks.length ? `They drew ${c.marks.length} mark${c.marks.length > 1 ? "s" : ""} on the frame (${c.marks.map((m) => m.tool).join(", ")}).` : "",
      take ? await poseMeasures(p, take, span).catch(() => "") : "",
    ].filter(Boolean).join("\n");
    const built = await buildContext(p, span, c.text, extra);
    const images = await framesFrom(take, c.time);
    return askAssistant({ task: "reply", question: c.text, context: built.context, library: built.library, images });
  }
  const n = job.item;
  const [time] = occurrences(p, n.sourceId, n.songTime);
  const span = spanAt(p, time ?? 0, 1, blocks);
  const take = n.takeId ? p.takes.find((t) => t.id === n.takeId) : undefined;
  const extra = [
    `This is a note by ${n.author} on ${n.on === "lyric" ? "a lyric" : "a count"} at ${time === undefined ? "a part no longer in the cut" : momentLabel(blocks, p.countsPerPhrase, time)}${take ? `, written while watching the video "${take.name}"` : ""}.`,
    take && time !== undefined ? await poseMeasures(p, take, span).catch(() => "") : "",
  ].filter(Boolean).join("\n");
  const built = await buildContext(p, span, n.text, extra);
  const images = take && time !== undefined ? await framesFrom(take, time - take.start) : [];
  return askAssistant({ task: "reply", question: n.text, context: built.context, library: built.library, images });
}

// The reply: Groovy's answer, then its ideas in a line each, credited where they come from the library.
function replyText(a: Answer) {
  const ideas = a.suggestions.slice(0, 2).map((s) => {
    const credit = s.sourced ? ` (from the library: ${s.libraryIds.map((id) => libraryEntry(id)?.name ?? id).join(", ")})` : " (Groovy's idea)";
    return `• ${s.title}: ${s.what}${credit}`;
  });
  return [a.text.trim(), ...ideas].filter(Boolean).join("\n");
}

function writeReply(projectId: string, job: Job, text: string) {
  if (!text.trim()) return;
  const email = useGoogle.getState().session?.user.email.toLowerCase();
  const reply: Reply = { id: uid(), text, author: AI_AUTHOR, ...(email ? { authorEmail: email } : {}), createdAt: Date.now(), ai: true };
  // Not an undo step: undoing your own edit shouldn't take Groovy's reply away.
  useProject.getState().update((p) => {
    if (p.id !== projectId) return p;
    if (job.kind === "comment") return { ...p, comments: p.comments.map((c) => (c.id === job.item.id && !hasAiReply(c.replies) ? { ...c, replies: [...c.replies, reply] } : c)) };
    return { ...p, notes: p.notes.map((n) => (n.id === job.item.id && !hasAiReply(n.replies) ? { ...n, replies: [...(n.replies ?? []), reply] } : n)) };
  });
}

// Turn Groovy's replies on or off for this dance. Turning them on again starts from now (no backlog).
export function setAiReplies(on: boolean) {
  useProject.getState().commit((p) => ({ ...p, aiReplies: on, ...(on ? { aiSince: Date.now() } : {}) }));
}
