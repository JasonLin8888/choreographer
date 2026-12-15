import { useMemo } from "react";
import { blockAt, blockLabel, lineAt, placeNotes, type Block } from "../../lib/script";
import type { Note, Project } from "../../lib/types";

// The notes on screen while recording or watching a take, big enough to read from across the room: the 8-count and
// count, the lyric being sung and the next one, and the notes pinned to this 8-count and the next.

export function Prompter({ project, blocks, time, draft }: { project: Project; blocks: Block[]; time: number; draft?: React.ReactNode }) {
  const { placed } = useMemo(() => placeNotes(project, blocks), [project, blocks]);
  const block = blockAt(blocks, time);
  if (!block) return null;
  const index = blocks.indexOf(block);
  const next = blocks[index + 1];
  const beat = block.beats.reduce((found, b) => (b.time <= time + 0.03 ? b : found), block.beats[0]);
  const lines = blocks.flatMap((b) => b.lines);
  const line = lineAt(lines, time);
  const nextLine = lines.find((l) => l.time > time + 0.05 && l.text);
  const notesFor = (b: Block | undefined) => (b ? placed.filter((p) => p.blockKey === b.key && !p.repeat) : []);
  const now = notesFor(block);
  const upcoming = notesFor(next);
  const n = project.countsPerPhrase;

  const noteRow = (note: Note, time: number, soon: boolean) => (
    <li key={`${note.id}:${time}`} className={`prompter-note note-${note.on}${soon ? " soon" : ""}`}>
      <span className="prompter-note-where">{note.on === "lyric" ? "♪" : `${blockAt(blocks, time) === block ? "" : "next "}`}{note.on === "count" ? countOf(blocks, time) : ""}</span>
      {note.text}
    </li>
  );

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
      {(now.length > 0 || upcoming.length > 0) && (
        <ul className="prompter-notes">
          {now.map((p) => noteRow(p.note, p.time, false))}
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
