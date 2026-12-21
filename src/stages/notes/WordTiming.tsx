import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { engine } from "../../lib/audio/engine";
import { hearWords, lineWords, MODEL_SIZE, partTexts, type HearProgress } from "../../lib/hearWords";
import { useProject } from "../../lib/store";
import type { Lyrics, Project, Source, WordTimes } from "../../lib/types";
import { formatTime, SPEEDS, speedLabel } from "../../lib/util";
import { timesFromTaps } from "../../lib/wordTiming";
import { changeLyrics, heardSongTime, linesInCut } from "./lyricActions";
import "./wordTiming.css";

// Karaoke word timing for one song, in the Lyrics panel. "Time the words" listens to the song (Whisper, in the
// browser) and finds when each word is sung; "Tap the words" does one line by hand, like Aegisub's karaoke timing:
// play the line slowed down and tap as each word (or syllable) starts.

type Run =
  | { kind: "running"; progress: HearProgress }
  | { kind: "done"; matched: number; tried: number; missed: number[] }
  | { kind: "error"; message: string };

const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

const timeLeft = (seconds: number | null | undefined) =>
  seconds == null || !isFinite(seconds) ? "" : seconds < 5 ? " · almost done" : ` · about ${seconds < 90 ? `${Math.ceil(seconds / 5) * 5} s` : `${Math.ceil(seconds / 60)} min`} left`;

// `began`: when the download started (ms) and how much was already there, for its time left.
function progressText(p: HearProgress, began: { at: number; loaded: number } | null) {
  if (p.phase === "download") {
    if (!p.total) return "Getting the recognizer ready…";
    const got = (p.loaded ?? 0) - (began?.loaded ?? 0);
    const rate = began && got > 0 ? got / ((performance.now() - began.at) / 1000) : 0;
    return `Downloading the recognizer (first time only): ${mb(p.loaded ?? 0)} of ${mb(p.total)}${rate ? timeLeft((p.total - (p.loaded ?? 0)) / rate) : ""}`;
  }
  return `Listening: part ${Math.min((p.done ?? 0) + 1, p.of ?? 1)} of ${p.of}${timeLeft(p.secondsLeft)}`;
}

function progressFraction(p: HearProgress) {
  if (p.phase === "download") return p.total ? (p.loaded ?? 0) / p.total : 0;
  return p.of ? (p.done ?? 0) / p.of : 0;
}

// Save word times for lines (by their place in lyrics.lines). A line whose text changed meanwhile is left alone, and
// lines tapped by hand keep their taps unless `over` is set.
function saveWords(sourceId: string, words: Map<number, WordTimes | null>, over = false) {
  changeLyrics(sourceId, (l) => ({
    ...l,
    lines: l.lines.map((line, i) => {
      if (!words.has(i)) return line;
      const w = words.get(i)!;
      if (!w) {
        const { words: _drop, ...rest } = line;
        return rest;
      }
      if (w.text !== line.text || (!over && line.words?.by === "tapped" && lineWords(line))) return line;
      return { ...line, words: w };
    }),
  }));
}

export function WordTiming({ project, source, lyrics }: { project: Project; source: Source; lyrics: Lyrics }) {
  const [run, setRun] = useState<Run | null>(null);
  const [tapping, setTapping] = useState<number | null>(null); // the line being tapped (its place in lyrics.lines)
  const [listOpen, setListOpen] = useState(false);
  const stop = useRef(false);
  const download = useRef<{ at: number; loaded: number } | null>(null);
  const lines = linesInCut(project, source.id);
  // Each line once (a line heard twice in the cut is timed once).
  const unique = lines.filter((l, k) => lines.findIndex((m) => m.index === l.index) === k && lyrics.lines[l.index]);
  const timed = unique.filter((l) => lineWords(lyrics.lines[l.index]));

  async function start() {
    stop.current = false;
    download.current = null;
    setRun({ kind: "running", progress: { phase: "download" } });
    try {
      const result = await hearWords(useProject.getState().project!, source.id, (progress) => {
        if (progress.phase === "download" && progress.loaded && !download.current) download.current = { at: performance.now(), loaded: progress.loaded };
        setRun({ kind: "running", progress });
      }, () => stop.current);
      if (!result) {
        setRun(null);
        return;
      }
      saveWords(source.id, result.words);
      const missed = result.tried.filter((i) => !result.matched.includes(i));
      setRun({ kind: "done", matched: result.matched.length, tried: result.tried.length, missed });
      if (missed.length) setListOpen(true);
    } catch (e) {
      setRun({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }

  if (!unique.length) return null;
  const busy = run?.kind === "running";

  return (
    <div className="word-timing" data-tour="notes-words">
      <div className="word-timing-head">
        <strong className="small">Word timing</strong>
        <span className="muted small">{timed.length ? `${timed.length} of ${unique.length} lines timed word by word` : "Words light up by a guess"}</span>
      </div>
      {!busy && tapping === null && (
        <div className="row lyrics-actions">
          <button className="btn btn-sm btn-accent" onClick={() => void start()} title="Listen to the song and find when each word is sung">
            {timed.length ? "Time the words again" : "Time the words"}
          </button>
          <Info>Listens to the song and finds when each word is sung, so held words and pauses light up on time. It runs on this computer; the first time it downloads about {MODEL_SIZE}.</Info>
          <button className="btn btn-sm" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>{listOpen ? "Hide the lines" : "Tap the words…"}</button>
          <Info>Time one line by hand: play it slowed down and tap Space as each word starts. Handy for lines the listener missed.</Info>
        </div>
      )}
      {!busy && tapping === null && !run && !timed.length && (
        <p className="hint">Listens to the parts of this song in the cut and lights each word up as it's sung. It runs on this computer (the song isn't sent anywhere); the first time, it downloads the speech recognizer ({MODEL_SIZE}), which the browser keeps.</p>
      )}
      {run?.kind === "running" && (
        <div className="word-timing-run">
          <p className="small">{progressText(run.progress, download.current)}</p>
          <progress max={1} value={progressFraction(run.progress)} />
          <button className="btn btn-sm btn-ghost" onClick={() => { stop.current = true; setRun(null); }}>Cancel</button>
        </div>
      )}
      {run?.kind === "done" && (
        <p className={`hint ${run.matched ? "ok-text" : "error-text"}`}>
          {run.tried === 0 ? "No lines of this song are in the cut." : `Timed the words in ${run.matched} of ${run.tried} lines.`}
          {run.missed.length > 0 && ` ${run.missed.length === run.tried ? "It couldn't make out the words (loud music over the voice, or lyrics that don't match the recording)." : "The rest couldn't be made out:"} tap those below, or leave them to the guess.`}
        </p>
      )}
      {run?.kind === "error" && <p className="hint error-text">Couldn't time the words: {run.message}</p>}

      {tapping !== null && lyrics.lines[tapping] && (
        <TapWords project={project} source={source} lyrics={lyrics} index={tapping} onClose={() => setTapping(null)} />
      )}

      {listOpen && tapping === null && (
        <ol className="word-lines">
          {unique.map((l) => {
            const line = lyrics.lines[l.index];
            const has = lineWords(line);
            const missed = run?.kind === "done" && run.missed.includes(l.index);
            return (
              <li key={l.key} className={has ? "is-timed" : missed ? "is-next" : ""}>
                <span className="tap-time">{formatTime(l.time)}</span>
                <span className="word-line-text" title={line.text}>{line.text}</span>
                <span className="word-line-how muted small">{has ? (line.words!.by === "tapped" ? "tapped" : "heard") : missed ? "not heard" : "guess"}</span>
                <button className="btn btn-sm" onClick={() => setTapping(l.index)}>Tap</button>
                {has && <button className="btn btn-sm btn-ghost" title="Forget this line's word timing (back to the guess)" onClick={() => saveWords(source.id, new Map([[l.index, null]]), true)}>Clear</button>}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

// Tap the words of one line: play it (slowed down: 0.5× to start) and press Space or the big button as each word or
// syllable starts. Saved when every part has a tap. Nudging moves the line's word times a little.
function TapWords({ project, source, lyrics, index, onClose }: { project: Project; source: Source; lyrics: Lyrics; index: number; onClose: () => void }) {
  const line = lyrics.lines[index];
  const parts = partTexts(line.text);
  // Spaces and punctuation on their own aren't tapped: they go along with the word before or after.
  const tappable = parts.map((p, i) => (/[\p{L}\p{N}]/u.test(p) ? i : -1)).filter((i) => i >= 0);
  const [taps, setTaps] = useState<number[]>([]);
  const [warning, setWarning] = useState<string | null>(null);
  const [rate, setRate] = useState(0.5);
  const scriptLine = linesInCut(project, source.id).find((l) => l.index === index);
  const next = useProject((s) => s.project?.sources.find((x) => x.id === source.id)?.lyrics?.lines)?.[index + 1];
  const existing = lineWords(line);

  const play = () => {
    if (!scriptLine) return;
    setTaps([]);
    setWarning(null);
    const p = useProject.getState().project!;
    engine.setRate(p, rate);
    const end = next && next.time >= 0 ? scriptLine.time + (next.time - line.time) + 0.5 : scriptLine.end + 0.5;
    engine.play(p, Math.max(0, scriptLine.time - 1.5), end);
  };

  const tap = () => {
    const p = useProject.getState().project!;
    const heard = engine.playing ? heardSongTime(p, source.id) : null;
    if (heard === null) {
      setWarning("Press “Play the line”, then tap as each word starts.");
      return;
    }
    const at = heard - lyrics.offset;
    const now = [...taps, at];
    setTaps(now);
    if (now.length < tappable.length) return;
    // Every part gets the time of the next tapped one at or after it (a leading space), or the last (a final comma).
    const tapFor = (i: number) => {
      const k = tappable.findIndex((t) => t >= i);
      return now[k === -1 ? tappable.length - 1 : k];
    };
    const nextLine = next && next.time >= 0 ? next.time : Infinity;
    // The last word lasts about a second, or until the next line.
    const times = timesFromTaps(parts.map((_, i) => tapFor(i)), Math.min(nextLine, at + 1));
    saveWords(source.id, new Map([[index, { text: line.text, times, by: "tapped" }]]), true);
    setWarning(null);
  };

  // Space (or T) taps while this is open; typing in a box doesn't.
  const latest = useRef(tap);
  latest.current = tap;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== " " && e.key.toLowerCase() !== "t") || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  // Back to the speed it was at before.
  useEffect(() => {
    const before = engine.rate;
    return () => engine.setRate(useProject.getState().project!, before);
  }, []);

  const nudge = (d: number) => {
    if (!existing) return;
    saveWords(source.id, new Map([[index, { ...line.words!, times: existing.map(([a, b]) => [Math.round((a + d) * 1000) / 1000, Math.round((b + d) * 1000) / 1000] as [number, number]) }]]), true);
  };

  const done = taps.length >= tappable.length;
  return (
    <div className="lyrics-mode tap-words">
      <p className="hint">Play the line and press <kbd>Space</kbd> (or Tap) as each word starts. Slower is easier: the taps are timed to the song, whatever the speed.</p>
      <p className="tap-next tap-words-line">
        {parts.map((p, i) => {
          const k = tappable.indexOf(i);
          return <span key={i} className={k >= 0 && k < taps.length ? "is-tapped" : k === taps.length ? "is-next" : ""}>{p}</span>;
        })}
      </p>
      {warning && <p className="hint error-text">{warning}</p>}
      {done && <p className="hint ok-text">Saved. Play it to check, or play it again to redo.</p>}
      <div className="row lyrics-actions">
        <button className="btn btn-sm" onClick={play} disabled={!scriptLine}><Icon name="play" size={13} /> {taps.length ? "Play it again" : "Play the line"}</button>
        <span className="speed-pick" role="group" aria-label="Speed">
          {SPEEDS.filter((s) => s <= 1).map((s) => <button key={s} className="btn btn-sm" aria-pressed={rate === s} onClick={() => setRate(s)}>{speedLabel(s)}</button>)}
        </span>
      </div>
      <button className="btn btn-primary tap-words-big" onMouseDown={(e) => e.preventDefault()} onClick={tap} disabled={done}>
        {done ? "All tapped" : `Tap: “${parts[tappable[taps.length]]?.trim()}”`} <kbd>Space</kbd>
      </button>
      <div className="row lyrics-actions">
        {existing && (
          <span className="nudge-pair" role="group" aria-label="Move this line's words earlier or later">
            <button className="btn btn-sm" title="All of this line's words 0.05 seconds earlier" onClick={() => nudge(-0.05)}>Earlier −0.05 s</button>
            <button className="btn btn-sm" title="All of this line's words 0.05 seconds later" onClick={() => nudge(0.05)}>Later +0.05 s</button>
          </span>
        )}
        <button className="btn btn-sm btn-ghost" onClick={() => { engine.pause(); onClose(); }}>Done</button>
      </div>
    </div>
  );
}
