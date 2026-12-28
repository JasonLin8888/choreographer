import { useMemo } from "react";
import { blockAt, blockLabel, lineAt, placeNotes, type Block } from "../../lib/script";
import type { Note, Project } from "../../lib/types";
import { partColor, partHas, partLabel, partOf, placeRipples, rippleCounts } from "../../lib/parts";
import { useMyDancer } from "../../lib/me";
import { inLayer, useCurrentLayer } from "../../lib/layers";
import "../notes/parts.css";

// The notes on screen while recording or watching a take, big enough to read from across the room: the 8-count and
// count, the lyric being sung and the next one, and the notes pinned to this 8-count and the next.

// takeId: watching a take, so its own notes (not pinned to the plan yet) show too. While recording, only the plan's.
export function Prompter({ project, blocks, time, draft, takeId }: { project: Project; blocks: Block[]; time: number; draft?: React.ReactNode; takeId?: string }) {
  // With layers: the notes of the take's layer (or the layer being recorded), plus the ones for every layer.
  const [current] = useCurrentLayer();
  const layer = (takeId ? project.takes.find((t) => t.id === takeId)?.layerId : undefined) ?? current;
  const { placed } = useMemo(() => {
    const p = layer ? { ...project, notes: project.notes.filter((n) => inLayer(layer, n)) } : project;
    return placeNotes(p, blocks, takeId ? { takeId } : "none");
  }, [project, blocks, takeId, layer]);
  const ripples = useMemo(() => placeRipples(project, blocks).placed, [project, blocks]);
  const [me] = useMyDancer();
  const block = blockAt(blocks, time);
  if (!block) return null;
  const musicEnd = blocks[blocks.length - 1].end;
  if (time > musicEnd + 0.05) {
    // The recording kept going after the music ended.
    return (
      <aside className="prompter" aria-live="off">
        <div className="prompter-where"><span className="prompter-block">After the music</span><span className="prompter-count">+{Math.floor(time - musicEnd)}s</span></div>
        {draft}
      </aside>
    );
  }
  const index = blocks.indexOf(block);
  const next = blocks[index + 1];
  const beat = block.beats.reduce((found, b) => (b.time <= time + 0.03 ? b : found), block.beats[0]);
  const lines = blocks.flatMap((b) => b.lines);
  const line = lineAt(lines, time);
  const nextLine = lines.find((l) => l.time > time + 0.05 && l.text);
  // A note on a stretch of the music shows from its start to its end (marked "…" after its first 8-count).
  const notesFor = (b: Block | undefined) => (b ? placed.filter((p) => !p.repeat && (p.blockKey === b.key || (p.end !== undefined && p.time < b.start && p.end > b.start + 0.05))) : []);
  const now = notesFor(block);
  const upcoming = notesFor(next);
  const n = project.countsPerPhrase;

  // A note for a part says whose it is; with "Which dancer are you?" answered, your own parts stand out.
  const noteRow = (note: Note, time: number, soon: boolean) => {
    const part = partOf(note, project);
    const mine = me && part ? (partHas(part, me, project) ? " is-mine" : " not-mine") : "";
    return (
      <li key={`${note.id}:${time}`} className={`prompter-note note-${note.on}${soon ? " soon" : ""}${part ? " has-part" : ""}${mine}`} style={part ? ({ "--part": partColor(part, project) } as React.CSSProperties) : undefined}>
        <span className="prompter-note-where">{time < (soon ? next?.start ?? 0 : block.start) - 0.05 ? "…" : <>{note.on === "lyric" ? "♪" : `${blockAt(blocks, time) === block ? "" : "next "}`}{note.on === "count" ? countOf(blocks, time) : ""}</>}</span>
        {part && <span className="prompter-part">{partLabel(part, project)}:</span>}
        {note.text}
      </li>
    );
  };
  const rippleRows = (b: Block | undefined, soon: boolean) =>
    ripples.filter((r) => b && r.blockKey === b.key && !r.repeat).map((r) => {
      const counts = rippleCounts(r.ripple, project);
      const mine = me ? counts.find((c) => c.dancer.id === me) : undefined;
      return (
        <li key={`${r.ripple.id}:${r.time}`} className={`prompter-note prompter-ripple${soon ? " soon" : ""}${me ? (mine ? " is-mine" : " not-mine") : ""}`} style={{ "--part": "#ff8a8a" } as React.CSSProperties}>
          <span className="prompter-part">{soon ? "Next: ripple" : "Ripple"}:</span>
          {r.ripple.text}
          {mine && <span className="prompter-you">You: {mine.count}</span>}
          <span className="prompter-ripple-order"> ({counts.map((c) => `${c.dancer.name.trim() || "?"} ${c.count}`).join(", ")})</span>
        </li>
      );
    });
  const rippleNow = rippleRows(block, false);
  const rippleNext = rippleRows(next, true);

  return (
    <aside className="prompter" aria-live="off">
      <div className="prompter-where">
        <span className="prompter-block">{blockLabel(block, n)}</span>
        <span className="prompter-count">{beat ? beat.count : ""}</span>
      </div>
      <div className="prompter-counts" style={{ gridTemplateColumns: `repeat(${Math.max(n, block.beats.length)}, 1fr)` }}>
        {block.beats.map((b, i) => <span key={i} className={`${b === beat ? "is-now" : ""}${b.count === 1 ? " one" : ""}`}>{b.count}</span>)}
      </div>
      <p className={`prompter-lyric${line?.text ? "" : " quiet"}`}>{line?.text || "♪"}</p>
      {nextLine && <p className="prompter-next">{nextLine.text}</p>}
      {draft}
      {(now.length > 0 || upcoming.length > 0 || rippleNow.length > 0 || rippleNext.length > 0) && (
        <ul className="prompter-notes">
          {rippleNow}
          {now.map((p) => noteRow(p.note, p.time, false))}
          {rippleNext}
          {upcoming.map((p) => noteRow(p.note, p.time, true))}
        </ul>
      )}
    </aside>
  );
}

function countOf(blocks: Block[], time: number) {
  const block = blockAt(blocks, time);
  if (!block?.beats.length) return "";
  const beat = block.beats.reduce((best, b) => (Math.abs(b.time - time) < Math.abs(best.time - time) ? b : best));
  return String(beat.count);
}
