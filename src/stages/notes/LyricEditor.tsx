import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { lineTime, removeLine, setLineText, splitLine } from "../../lib/lyrics";
import { useProject } from "../../lib/store";
import type { ScriptLine } from "../../lib/script";
import { formatTime } from "../../lib/util";
import { changeLyrics, countsFrom, heardSongTime, moveLine, nextCountOne, startPhraseAt } from "./lyricActions";

// One lyric line being edited in the script: its words, and where it starts. Lyrics often run across 8-counts, so a
// line can be split and the second part moved to the next 8-count, or a line can start at the playhead or a count
// earlier or later. Every change edits the song's lyrics, so it shows wherever the song is used.

export interface EditingLine {
  sourceId: string;
  index: number;
}

export function LyricEditor({ line, onMoved, onClose }: { line: ScriptLine; onMoved: (index: number) => void; onClose: () => void }) {
  const [text, setText] = useState(line.text);
  const [message, setMessage] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
  }, []);

  const project = () => useProject.getState().project!;
  const n = useProject((s) => s.project?.countsPerPhrase ?? 8);
  const lyrics = () => project().sources.find((s) => s.id === line.sourceId)?.lyrics;
  const start = () => {
    const l = lyrics();
    return l?.lines[line.index] ? lineTime(l, l.lines[line.index]) : line.songTime;
  };

  const saveText = () => {
    if (text !== lyrics()?.lines[line.index]?.text) changeLyrics(line.sourceId, (l) => setLineText(l, line.index, text));
  };
  const move = (songTime: number) => onMoved(moveLine(line.sourceId, line.index, songTime, text));

  const startHere = () => {
    const heard = heardSongTime(project(), line.sourceId);
    if (heard === null) {
      setMessage("Move the playhead to a part of this song first.");
      return;
    }
    setMessage(null);
    move(heard);
  };

  // Split at the cursor: the words after it become a new line, starting on the next count 1 (the next 8-count).
  const split = () => {
    const at = input.current?.selectionStart ?? text.length;
    if (at <= 0 || at >= text.length) {
      setMessage("Put the cursor where the line should split, then press Split.");
      return;
    }
    const startsAt = nextCountOne(project(), line.sourceId, start() + 0.05);
    let place = line.index;
    changeLyrics(line.sourceId, (l) => {
      const done = splitLine(setLineText(l, line.index, text), line.index, at, startsAt);
      place = done.index;
      return done.lyrics;
    });
    setMessage(null);
    onMoved(place);
    onClose();
  };

  return (
    <div className="lyric-editor" onClick={(e) => e.stopPropagation()}>
      <input
        ref={input}
        value={text}
        aria-label="Lyric line"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            saveText();
            onClose();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <div className="lyric-editor-row">
        <span className="muted small lyric-editor-start" title="Where the line starts in the song">Starts {formatTime(start())}</span>
        <button className="btn btn-sm" title="Start this line at the playhead" onClick={startHere}>Starts here</button>
        <span className="nudge-pair" role="group" aria-label="Move by a count">
          <button className="btn btn-sm" title="Start this line one count earlier" onClick={() => move(countsFrom(project(), line.sourceId, start(), -1))}>−1 count</button>
          <button className="btn btn-sm" title="Start this line one count later" onClick={() => move(countsFrom(project(), line.sourceId, start(), 1))}>+1 count</button>
        </span>
        <span className="nudge-pair" role="group" aria-label="Move by a tenth of a second">
          <button className="btn btn-sm" title="Start this line 0.1 seconds earlier" onClick={() => move(start() - 0.1)}>−0.1 s</button>
          <button className="btn btn-sm" title="Start this line 0.1 seconds later" onClick={() => move(start() + 0.1)}>+0.1 s</button>
        </span>
      </div>
      <div className="lyric-editor-row">
        <button className="btn btn-sm" title="Put the cursor in the words first. The rest moves to a new line on the next 8-count." onClick={split}><Icon name="scissors" size={13} /> Split at cursor</button>
        <Info>For a line that runs into the next 8-count: click in the words where the next 8-count starts, then Split. The words after the cursor become a new line on the next count 1.</Info>
        <button className="btn btn-sm" title={`Move this song's ${n}-counts so one starts on this line (the tempo stays the same)`} onClick={() => { saveText(); startPhraseAt(line.sourceId, start()); onClose(); }}>Start an {n}-count here</button>
        <Info>Counts off by a few beats? This moves the song's counts so a count 1 lands where this line starts. The tempo stays the same.</Info>
        <button className="btn btn-sm btn-ghost btn-danger" title="Delete this line" onClick={() => { changeLyrics(line.sourceId, (l) => removeLine(l, line.index)); onClose(); }}><Icon name="trash" size={13} /> Delete line</button>
        <span className="grow" />
        <span className="muted small">Enter to save · Esc to cancel</span>
        <button className="btn btn-sm btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-sm btn-primary" onClick={() => { saveText(); onClose(); }}>Save</button>
      </div>
      {message && <p className="hint error-text">{message}</p>}
    </div>
  );
}
