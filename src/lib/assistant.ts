import { library, type LibraryEntry } from "../data/danceLibrary";
import { dancerLabels, phaseAt, shownAt, stageSizeOf, timeFormations } from "./blocking";
import { activeClipAt } from "./counts";
import { getToken, useGoogle } from "./google/auth";
import { lyricImages, mapMusic, summarizeForAI } from "./musicMap";
import { partLabel, partOf, placeRipples, rippleSummary } from "./parts";
import { loadTrack, pointAt, type PoseTrack } from "./pose/track";
import { romanizeLines } from "./romanize";
import { blockAt, blockLabel, buildScript, momentLabel, placeNotes, type Block } from "./script";
import type { Project, Take } from "./types";
import { formatTime } from "./util";

// Groovy's assistant choreographer (the page's side): gathers what Claude should know about a moment in the dance,
// sends it to the server (api/assistant.js, which holds the key and calls Claude through the Claude API), and gives back
// ideas. Sources and history come only from the dance library (src/data/danceLibrary.ts); the server keeps the ids
// Claude cites and drops any it made up.

export const AI_AUTHOR = "Groovy (AI)";

export interface Suggestion {
  title: string;
  what: string;
  why: string;
  howTo: string;
  part?: string;
  libraryIds: string[];
  sourced: boolean;
  sources: { title: string; url: string }[];
}

export interface Answer {
  text: string;
  suggestions: Suggestion[];
}

export type Task = "ideas" | "record" | "blocking" | "reply";

export interface Frame {
  data: string; // base64 JPEG
  label: string;
  bytes: number;
}

// A stretch of the music cut, in timeline seconds.
export interface Span {
  from: number;
  to: number;
}

// The 8-counts from the one at `time` on (`count` of them), as a span.
export function spanAt(project: Project, time: number, count = 1, blocks = buildScript(project)): Span & { label: string } {
  const first = blockAt(blocks, time) ?? blocks[0];
  if (!first) return { from: time, to: time + 8, label: formatTime(time) };
  const i = blocks.indexOf(first);
  const last = blocks[Math.min(blocks.length - 1, i + count - 1)];
  return { from: first.start, to: last.end, label: spanLabel(project, first, last) };
}

function spanLabel(project: Project, first: Block, last: Block) {
  const n = project.countsPerPhrase;
  if (first === last) return blockLabel(first, n);
  return `${blockLabel(first, n)} to ${last.number ?? "pickup"} (${formatTime(first.start)}–${formatTime(last.end)})`;
}

const inSpan = (t: number, s: Span) => t >= s.from - 1e-3 && t < s.to;
const words = (text: string) => text.toLowerCase().match(/[\p{L}]{3,}/gu) ?? [];

// ---- the context ----

export interface Built {
  context: string;
  library: { id: string; text: string; sources: { title: string; url: string }[] }[];
}

// What Claude is told about a stretch of the dance: the counts, the music, lyrics, notes (with their parts), ripples,
// the formation and cast, plus the ~8 library entries that fit best (by the music's tags, the lyrics' images and the
// question's words).
export async function buildContext(project: Project, span: Span, question = "", extra = ""): Promise<Built> {
  const blocks = buildScript(project);
  const n = project.countsPerPhrase;
  const inRange = blocks.filter((b) => b.end > span.from + 1e-3 && b.start < span.to - 1e-3);
  const out: string[] = [];
  out.push(`Dance: "${project.name}". Counting in ${n}s. ${blocks.filter((b) => b.number !== null).length} ${n}-counts in the whole cut.`);
  const first = inRange[0];
  const last = inRange[inRange.length - 1];
  if (first && last) out.push(`This moment: ${spanLabel(project, first, last)}, ${formatTime(span.from)}–${formatTime(span.to)} into the cut.`);
  const clip = activeClipAt(project, span.from + 1e-3);
  const source = clip && project.sources.find((s) => s.id === clip.sourceId);
  if (source) out.push(`Song: ${source.lyrics?.title ? `"${source.lyrics.title}"${source.lyrics.artist ? ` by ${source.lyrics.artist}` : ""}` : source.name}, ${Math.round(source.bpm)} BPM.`);

  // The music (energy, builds, quiet parts, where there's singing).
  let musicTags: string[] = [];
  try {
    const infos = await mapMusic(project);
    const here = infos.filter((i) => i.end > span.from + 1e-3 && i.start < span.to - 1e-3);
    if (here.length) {
      // A little before and after too, so Claude hears what it builds from and into.
      const range = { from: here[0].number - 1, to: here[here.length - 1].number + 1 };
      const summary = summarizeForAI(infos, range, project);
      if (summary) out.push(`Music (the ${n}-counts around this moment):\n${summary}`);
    }
    musicTags = here.flatMap((i) => [...i.tags, ...i.ideas.map((d) => d.kind)]);
  } catch {
    // no music reading; the rest still helps
  }

  // Lyrics, with a romanization and translation where there is one.
  const lines = inRange.flatMap((b) => b.lines.map((l) => ({ ...l, block: b }))).filter((l) => l.text.trim());
  const imageTags: string[] = [];
  if (lines.length) {
    let roman: (string | null)[] = [];
    try {
      roman = await romanizeLines(lines.map((l) => l.text), false);
    } catch {
      // shown without
    }
    out.push(`Lyrics:\n${lines.map((l, i) => {
      const src = project.sources.find((s) => s.id === l.sourceId);
      const trans = src?.lyrics?.translation?.[l.index];
      const images = safeImages(l.text + (trans ? ` ${trans}` : ""));
      imageTags.push(...images);
      return `- ${momentLabel(blocks, n, l.time + 0.01)}: "${l.text}"${roman[i] ? ` (romanized: ${roman[i]})` : ""}${trans ? ` (translation: ${trans})` : ""}${images.length ? ` [images: ${images.join(", ")}]` : ""}`;
    }).join("\n")}`);
  } else out.push("Lyrics: none sung here.");

  // Notes and ripples already here.
  const { placed } = placeNotes(project, blocks);
  const notes = placed.filter((p) => inSpan(p.time, span));
  if (notes.length) out.push(`Notes already written here:\n${notes.slice(0, 30).map((p) => `- ${momentLabel(blocks, n, p.time + 0.01)}${p.note.on === "lyric" ? " (on a lyric)" : ""}, for ${partLabel(partOf(p.note, project), project)}: ${p.note.text}${p.note.ai ? " (Groovy's idea)" : ""}`).join("\n")}`);
  else out.push("Notes here: none yet.");
  const ripples = placeRipples(project, blocks).placed.filter((r) => inSpan(r.time, span));
  if (ripples.length) out.push(`Ripples here:\n${ripples.map((r) => `- ${momentLabel(blocks, n, r.time + 0.01)}: "${r.ripple.text}", ${rippleSummary(r.ripple, project)}`).join("\n")}`);

  // The cast, groups and the formation.
  if (project.dancers.length) {
    out.push(`Cast (${project.dancers.length}): ${project.dancers.slice(0, 40).map((d) => d.name.trim() || "?").join(", ")}.`);
    const groups = (project.groups ?? []).filter((g) => g.name.trim());
    if (groups.length) out.push(`Groups: ${groups.map((g) => `${g.name} (${g.dancerIds.map((id) => project.dancers.find((d) => d.id === id)?.name).filter(Boolean).join(", ")})`).join("; ")}.`);
    out.push(formationText(project, span, blocks));
  } else out.push("No dancers added in Blocking yet.");
  if (extra) out.push(extra);

  // The library entries that fit best.
  const want = new Set([...musicTags, ...imageTags, ...words(question)].map((t) => t.toLowerCase()));
  const scored = library.map((e) => {
    let score = 0;
    for (const tag of e.goodFor ?? []) if (want.has(tag.toLowerCase())) score += 2;
    const hay = `${e.name} ${e.kind} ${e.summary} ${(e.goodFor ?? []).join(" ")}`.toLowerCase();
    for (const w of words(question)) if (w.length > 3 && hay.includes(w)) score += 1;
    return { e, score };
  });
  scored.sort((a, b) => b.score - a.score);
  const chosen = scored.slice(0, 8).map((s) => s.e);
  return { context: out.join("\n\n"), library: chosen.map(compactEntry) };
}

function safeImages(text: string): string[] {
  try {
    return lyricImages(text).map((f) => f.image).slice(0, 4);
  } catch {
    return [];
  }
}

function compactEntry(e: LibraryEntry) {
  const bits = [
    `${e.name} (${e.kind}): ${e.summary}`,
    e.howTo && `How: ${e.howTo}`,
    e.origin && `Origin: ${e.origin}`,
    e.creator && `Creator: ${e.creator}`,
    e.culture && `Culture: ${e.culture}`,
    e.respect && `Respect: ${e.respect}`,
    e.goodFor?.length ? `Good for: ${e.goodFor.join(", ")}` : "",
  ].filter(Boolean);
  return { id: e.id, text: bits.join(" ").slice(0, 1400), sources: (e.sources ?? []).filter((s) => s.url).map((s) => ({ title: s.title, url: s.url })) };
}

// Where everyone stands at the start of the span, and the next formation change. Stage units: x from center (the
// audience's left negative), y from the front edge.
function formationText(project: Project, span: Span, blocks: Block[]) {
  const { timed } = timeFormations(project);
  if (!timed.length) return "Formation: none set in Blocking yet.";
  const size = stageSizeOf(project.stageSize);
  const at = span.from + 0.3; // a formation set right at the start counts as this one
  const shown = shownAt(project.dancers, timed, phaseAt(project, timed, at), undefined, size);
  const labels = dancerLabels(project.dancers);
  const on: string[] = [];
  const off: string[] = [];
  for (const d of project.dancers) {
    const s = shown.get(d.id);
    if (!s) continue;
    const name = d.name.trim() || labels.get(d.id) || "?";
    if (s.onstage) on.push(`${name} (${s.x.toFixed(1)}, ${s.y.toFixed(1)})`);
    else off.push(name);
  }
  const current = [...timed].reverse().find((t) => t.time <= at);
  const next = timed.find((t) => t.time > at);
  return [
    `Stage: ${size.halfWidth * 2} squares wide, ${size.depth} deep; x from center (audience's left is negative), y from the front edge (0) toward the back.`,
    `Formation${current ? ` "${current.formation.name}"` : ""} here: ${on.join(", ") || "nobody onstage"}${off.length ? `; offstage: ${off.join(", ")}` : ""}.`,
    next ? `Next formation change: "${next.formation.name}" at ${momentLabel(blocks, project.countsPerPhrase, next.time)}.` : "No formation change after this.",
  ].join("\n");
}

// ---- body tracking (Record) ----

// Rough measures from the pose cache (if the poses were found for this video in the final edit): level (hip height),
// how big and how fast the movement is, and how still, per 8-count in the span.
export async function poseMeasures(project: Project, take: Take, span: Span): Promise<string> {
  const track = await loadTrack(take.fileKey).catch(() => null);
  if (!track) return "";
  const blocks = buildScript(project).filter((b) => b.end > span.from && b.start < span.to);
  const rows: string[] = [];
  for (const b of blocks) {
    const m = measure(track, b.start - take.start, b.end - take.start);
    if (m) rows.push(`- ${blockLabel(b, project.countsPerPhrase)}: ${m}`);
  }
  return rows.length ? `Body tracking from the video (rough; ${track.width > track.height ? "landscape" : "portrait"} video):\n${rows.join("\n")}` : "";
}

const MOVERS = [15, 16, 27, 28]; // wrists and ankles
function measure(track: PoseTrack, from: number, to: number): string | null {
  const a = Math.max(0, Math.floor(from * track.fps));
  const b = Math.min(track.count - 1, Math.ceil(to * track.fps));
  if (b - a < 3) return null;
  let levelSum = 0, levelN = 0, floor = 0, sizeSum = 0, speedSum = 0, speedN = 0, still = 0, people = 0;
  for (let i = a; i <= b; i++) {
    for (let slot = 0; slot < 6; slot++) {
      const nose = pointAt(track, i, slot, 0);
      const hipL = pointAt(track, i, slot, 23), hipR = pointAt(track, i, slot, 24);
      const ankL = pointAt(track, i, slot, 27), ankR = pointAt(track, i, slot, 28);
      if (!nose || !hipL || !hipR || !ankL || !ankR) continue;
      people++;
      const hip = (hipL[1] + hipR[1]) / 2, ank = Math.max(ankL[1], ankR[1]);
      const height = Math.max(1e-3, ank - nose[1]);
      const xs = [nose[0], hipL[0], hipR[0], ankL[0], ankR[0]];
      const wide = (Math.max(...xs) - Math.min(...xs)) * (track.width / track.height);
      if (wide > height * 1.2) floor++;
      levelSum += (ank - hip) / height;
      levelN++;
      // The reach: how far hands and feet are from the hips, by body height.
      let reach = 0;
      for (const lm of MOVERS) {
        const p = pointAt(track, i, slot, lm);
        if (p) reach = Math.max(reach, Math.hypot(p[0] - (hipL[0] + hipR[0]) / 2, p[1] - hip) / height);
      }
      sizeSum += reach;
      let move = 0;
      for (const lm of MOVERS) {
        const p = pointAt(track, i, slot, lm), q = pointAt(track, i - 1, slot, lm);
        if (p && q) move += Math.hypot(p[0] - q[0], p[1] - q[1]) / height;
      }
      const speed = (move / MOVERS.length) * track.fps;
      speedSum += speed;
      speedN++;
      if (speed < 0.15) still++;
    }
  }
  if (!levelN) return null;
  const level = levelSum / levelN;
  const levelWord = floor / levelN > 0.3 ? "floor" : level > 0.42 ? "high (standing)" : level > 0.3 ? "middle (bent knees)" : "low (deep squat or kneeling)";
  const speed = speedSum / Math.max(1, speedN);
  return `level ${levelWord}; movement size ${(sizeSum / levelN).toFixed(2)} body-heights (${sizeSum / levelN > 0.75 ? "big" : sizeSum / levelN > 0.5 ? "medium" : "small"}); speed ${speed.toFixed(2)} (${speed > 1.2 ? "fast" : speed > 0.5 ? "medium" : "slow"}); still ${Math.round((still / Math.max(1, speedN)) * 100)}% of the time; about ${Math.round(people / (b - a + 1))} dancer(s) seen.`;
}

// ---- still frames ----

// Still frames from a video file at some of its own times, as small JPEGs (≤512 px) for Claude to look at. Uses its
// own hidden video element, so the one being watched doesn't jump.
export async function captureFrames(src: string, times: number[], label: (t: number) => string): Promise<Frame[]> {
  const v = document.createElement("video");
  v.muted = true;
  v.playsInline = true;
  v.preload = "auto";
  v.src = src;
  await new Promise<void>((resolve, reject) => {
    v.onloadeddata = () => resolve();
    v.onerror = () => reject(new Error("Couldn't open the video for still frames."));
    setTimeout(() => reject(new Error("The video took too long to open.")), 15_000);
  });
  const frames: Frame[] = [];
  const scale = Math.min(1, 512 / Math.max(v.videoWidth, v.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
  canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
  const ctx = canvas.getContext("2d")!;
  for (const t of times) {
    const at = Math.min(Math.max(0, t), Math.max(0, (v.duration || t) - 0.05));
    await new Promise<void>((resolve) => {
      const done = () => resolve();
      v.onseeked = done;
      setTimeout(done, 4000);
      v.currentTime = at;
    });
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL("image/jpeg", 0.72).split(",")[1] ?? "";
    if (data) frames.push({ data, label: label(at), bytes: Math.round((data.length * 3) / 4) });
  }
  v.removeAttribute("src");
  v.load();
  return frames;
}

// ---- asking ----

export class AssistantError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

export async function askAssistant(req: { task: Task; question?: string; context: string; library: Built["library"]; images?: Frame[] }, timeoutMs = 60_000): Promise<Answer> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const session = useGoogle.getState().session;
  if (session && !session.fake) {
    try {
      await getToken(); // renews the sign-in (and its ID token) if it's about to run out
    } catch {
      // the server will say
    }
    const idToken = useGoogle.getState().session?.idToken;
    if (idToken) headers.Authorization = `Bearer ${idToken}`;
  }
  let res: Response;
  try {
    res = await fetch("/api/assistant", {
      method: "POST",
      headers,
      credentials: "same-origin",
      body: JSON.stringify({ task: req.task, question: req.question, context: req.context, library: req.library, images: (req.images ?? []).map((f) => ({ data: f.data, label: f.label })) }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    throw new AssistantError((e as Error).name === "TimeoutError" ? "Groovy took too long to answer. Try again." : "Couldn't reach Groovy's assistant. Check the internet connection.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new AssistantError(body.error || `Groovy's assistant said ${res.status}.`, res.status);
  return { text: body.text ?? "", suggestions: body.suggestions ?? [] };
}

// The library entries by id, for showing history and credit on a suggestion.
export const libraryEntry = (id: string) => library.find((e) => e.id === id);

// Plain text of a suggestion, for copying or adding as a note.
export function suggestionText(s: Suggestion, withSources = false) {
  const parts = [`${s.title}: ${s.what}`, s.howTo && `How: ${s.howTo}`];
  if (withSources && s.sources.length) parts.push(`Sources: ${s.sources.map((x) => `${x.title} (${x.url})`).join("; ")}`);
  return parts.filter(Boolean).join("\n");
}
