import { useMemo } from "react";
import { timedLines } from "../../lib/lyrics";
import { guessPhrase, phraseScore, worthSuggesting } from "../../lib/phrase";
import { useProject } from "../../lib/store";
import { Info } from "../../components/Info";
import type { Source } from "../../lib/types";
import { formatTime } from "../../lib/util";

// "The lyrics suggest the 8-counts start here": shown when a song's lyric lines fit the counts clearly better with a
// different count 1 (or double or half the tempo). Never changed without asking, since the choreographer may have set
// the counts on purpose. One undo step.

export function PhraseSuggestion({ source }: { source: Source }) {
  const n = useProject((s) => s.project?.countsPerPhrase ?? 8);
  const lyrics = source.lyrics;
  const guess = useMemo(() => {
    if (!lyrics || lyrics.instrumental) return null;
    const lines = timedLines(lyrics).filter((l) => l.line.text.trim());
    const g = guessPhrase(lines.map((l) => l.songTime), source.bpm, source.count1, n, source.duration);
    // A line that would start an 8-count, to show where: easier to picture than a time.
    const first = g ? lines.find((l) => phraseScore([l.songTime], g.bpm, g.count1, n) === 1) : undefined;
    return g && { ...g, first };
  }, [lyrics, source.bpm, source.count1, source.duration, n]);
  // The counts now and the suggested ones: "Not now" is saved with the song against this, so it stays hidden until
  // either changes.
  const key = guess ? `${source.bpm}:${source.count1.toFixed(3)}>${guess.bpm}:${guess.count1.toFixed(3)}` : null;
  if (!guess || !worthSuggesting(guess) || source.phraseDeclined === key) return null;
  const decline = () =>
    useProject.getState().commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === source.id ? { ...s, phraseDeclined: key! } : s)) }));

  const apply = () =>
    useProject.getState().commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === source.id ? { ...s, bpm: guess.bpm, count1: guess.count1 } : s)) }));
  const percent = (x: number) => `${Math.round(x * 100)}%`;
  return (
    <div className="hint phrase-suggestion" role="status">
      <p>
        The lyrics suggest this song's {n}-counts start {guess.first ? <>on “{guess.first.line.text.length > 40 ? `${guess.first.line.text.slice(0, 38)}…` : guess.first.line.text}” ({formatTime(guess.first.songTime)})</> : <>at {formatTime(guess.count1)}</>}
        {guess.tempoChanged ? <> and the tempo is {guess.bpm}, not {source.bpm}</> : null}.
        {" "}<Info>Lyric lines usually start on a count 1. Groovy looked at where this song's lines start and found counts that fit them better. Use it to move the counts; nothing changes unless you do.</Info>
        {" "}<span className="muted small">How well the lines fit the counts: {percent(guess.current)} now, {percent(guess.score)} after.</span>
      </p>
      <div className="row">
        <button className="btn btn-sm btn-primary" onClick={apply}>Use it</button>
        <button className="btn btn-sm btn-ghost" onClick={decline}>Not now</button>
      </div>
    </div>
  );
}
