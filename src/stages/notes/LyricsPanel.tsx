import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { engine } from "../../lib/audio/engine";
import { lyricsFromResult, parseEdited, parseLrc, searchLrclib, searchPhrase, toLrc, untimedCount, type LrclibResult } from "../../lib/lyrics";
import { useProject } from "../../lib/store";
import type { Lyrics, Project, Source } from "../../lib/types";
import { formatTime } from "../../lib/util";
import { changeLyrics, heardSongTime, linesInCut, playFrom, shiftLyrics } from "./lyricActions";
import { PhraseSuggestion } from "./PhraseSuggestion";
import { WordTiming } from "./WordTiming";
import { Info } from "../../components/Info";

// Lyrics for each song: found on LRCLIB, pasted in, or timed by tapping along. A small offset lines LRCLIB's timing up
// with this particular file (a different release, or a music video's intro, can start a moment earlier or later).
// Lyrics are in the song's own time, so trimming the song in the music cut doesn't change when they're sung.

export type LyricsMode = "search" | "paste" | "tap" | "lineup" | "edit" | "translate";
export interface LyricsFocus {
  sourceId: string;
  mode: LyricsMode;
  n: number; // changes on every request, so asking twice opens it again
}

function status(source: Source) {
  const l = source.lyrics;
  if (l === undefined) return "Not looked up yet";
  if (l === null) return "No lyrics";
  if (l.instrumental) return "Instrumental";
  const from = l.origin === "lrclib" ? `LRCLIB${l.title ? `: ${l.title}${l.artist ? ` · ${l.artist}` : ""}` : ""}` : "pasted";
  const untimed = untimedCount(l);
  if (untimed === l.lines.length) return `${l.lines.length} lines without timing (${from})`;
  if (untimed) return `${l.lines.length - untimed} of ${l.lines.length} lines timed (${from})`;
  return `Synced lyrics (${from})${l.translation?.some(Boolean) ? " · with a translation" : ""}`;
}

type Mode =
  | { kind: "search"; query: string; results: LrclibResult[] | null; error: string | null; busy: boolean }
  | { kind: "paste"; text: string }
  | { kind: "edit"; text: string }
  | { kind: "translate"; text: string }
  | { kind: "tap"; next: number; warning: string | null; done: number }
  | { kind: "lineup"; line: number; warning: string | null; moved: number | null };

// Moving all of a song's lyrics (and the karaoke with them), in paired steps: earlier next to later, by size. Labeled
// as what happens to the lyrics, since "earlier" alone didn't say what moves (Jason found it confusing).
export function OffsetNudges({ sourceId, compact }: { sourceId: string; compact?: boolean }) {
  return (
    <div className="offset-nudges" data-tour="notes-offset" role="group" aria-label="Move the lyrics and karaoke earlier or later">
      <span className="offset-nudges-label">Move the lyrics{compact ? "" : " and karaoke"} <Info>Moves every line of this song, and the words lighting up with them. If the words light up after you hear them, move them earlier; before, move them later.</Info></span>
      <div className="nudge-pairs">
        <span className="nudge-pair">
          <button className="btn btn-sm" title="The words light up 1 second sooner" onClick={() => shiftLyrics(sourceId, -1)}>1 s earlier</button>
          <button className="btn btn-sm" title="The words light up 1 second later" onClick={() => shiftLyrics(sourceId, 1)}>1 s later</button>
        </span>
        <span className="nudge-pair">
          <button className="btn btn-sm" title="The words light up 0.1 seconds sooner" onClick={() => shiftLyrics(sourceId, -0.1)}>0.1 s earlier</button>
          <button className="btn btn-sm" title="The words light up 0.1 seconds later" onClick={() => shiftLyrics(sourceId, 0.1)}>0.1 s later</button>
        </span>
      </div>
      {!compact && <span className="hint">Words light up after they're sung? Move them earlier.</span>}
    </div>
  );
}

export function offsetLabel(lyrics: Lyrics) {
  return Math.abs(lyrics.offset) < 0.005 ? "Timing as found" : `Lyrics moved ${Math.abs(lyrics.offset).toFixed(2)} s ${lyrics.offset > 0 ? "later" : "earlier"}`;
}

// Hold T for tapping while a mode that taps is open. Typing in a box doesn't tap.
function useTapKey(active: boolean, onTap: () => void) {
  const latest = useRef(onTap);
  latest.current = onTap;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "t" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.target instanceof Element && e.target.closest("input, textarea, select")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);
}

// Line up the lyrics with one tap: play from just before a line and tap the moment it's sung. All the lyrics move by
// the difference.
export function LineUp({ project, source, line, onLine, onDone, warning, setWarning }: { project: Project; source: Source; line: number; onLine: (line: number) => void; onDone: (moved: number) => void; warning: string | null; setWarning: (w: string | null) => void }) {
  const lines = linesInCut(project, source.id);
  const chosen = lines[Math.min(line, lines.length - 1)];
  const tap = () => {
    if (!chosen) return;
    const p = useProject.getState().project!;
    const heard = engine.playing ? heardSongTime(p, source.id) : null;
    if (heard === null) {
      setWarning("Press “Play from just before it”, then tap as the line starts.");
      return;
    }
    const delta = Math.round((heard - chosen.songTime) * 100) / 100;
    shiftLyrics(source.id, delta);
    changeLyrics(source.id, (l) => ({ ...l, checked: true }));
    setWarning(null);
    onDone(delta);
  };
  useTapKey(true, tap);
  if (!chosen) return <p className="muted small">None of this song's lines are in the cut.</p>;
  return (
    <div className="lineup">
      <p className="hint">Play from just before this line and press <strong>Now</strong> (or <kbd>T</kbd>) the moment you hear it start. All the lyrics move to match.</p>
      <label className="lineup-pick">
        <span className="muted small">Line</span>
        <select value={lines.indexOf(chosen)} onChange={(e) => onLine(Number(e.target.value))}>
          {lines.map((l, i) => <option key={l.key} value={i}>{formatTime(l.time)} · {l.text.length > 40 ? `${l.text.slice(0, 38)}…` : l.text}</option>)}
        </select>
      </label>
      <p className="tap-next">{chosen.text}</p>
      {warning && <p className="hint error-text">{warning}</p>}
      <div className="row">
        <button className="btn btn-sm" onClick={() => { setWarning(null); playFrom(project, chosen, 3); }}><Icon name="play" size={13} /> Play from just before it</button>
        <button className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={tap} title="Tap the moment the line starts (T)">Now <kbd>T</kbd></button>
      </div>
    </div>
  );
}

function SongLyrics({ source, inCut, focus }: { source: Source; inCut: boolean; focus: LyricsFocus | null }) {
  const { commit } = useProject.getState();
  const project = useProject((s) => s.project)!;
  const [mode, setMode] = useState<Mode | null>(null);
  const lyrics = source.lyrics;
  const box = useRef<HTMLLIElement>(null);

  const setLyrics = (next: Lyrics | null) => commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === source.id ? { ...s, lyrics: next } : s)) }));

  async function runSearch(query: string) {
    setMode({ kind: "search", query, results: null, error: null, busy: true });
    try {
      const results = await searchLrclib(query);
      setMode({ kind: "search", query, results, error: null, busy: false });
    } catch {
      setMode({ kind: "search", query, results: null, error: "Couldn't reach LRCLIB. Check the connection, or paste the lyrics instead.", busy: false });
    }
  }

  const firstUntimed = (l: Lyrics | null | undefined) => Math.max(0, l?.lines.findIndex((x) => x.time < 0) ?? 0);

  function open(kind: LyricsMode) {
    const l = useProject.getState().project?.sources.find((s) => s.id === source.id)?.lyrics;
    if (kind === "search") void runSearch(l?.title ? `${l.title} ${l.artist ?? ""}`.trim() : searchPhrase(source));
    else if (kind === "paste") setMode({ kind: "paste", text: "" });
    else if (kind === "edit") setMode({ kind: "edit", text: l ? toLrc(l) : "" });
    else if (kind === "translate") setMode({ kind: "translate", text: (l?.translation ?? []).join("\n") });
    else if (kind === "tap") setMode({ kind: "tap", next: firstUntimed(l), warning: null, done: 0 });
    else setMode({ kind: "lineup", line: 0, warning: null, moved: null });
  }

  // Opened from elsewhere (the "Check the lyrics" pop-up).
  useEffect(() => {
    if (!focus || focus.sourceId !== source.id) return;
    open(focus.mode);
    box.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focus?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tapping: each tap times the next line at the moment it's heard, and is saved right away, so stopping part way
  // (or reaching the end of the part of the song that's in the cut) keeps the lines tapped so far.
  function tap() {
    if (mode?.kind !== "tap") return;
    const p = useProject.getState().project!;
    const current = p.sources.find((s) => s.id === source.id)?.lyrics;
    if (!current?.lines[mode.next]) return;
    const heard = engine.playing ? heardSongTime(p, source.id) : null;
    if (heard === null) {
      setMode({ ...mode, warning: "Play a part of the cut that uses this song, then tap as each line starts." });
      return;
    }
    const time = Math.max(0, Math.round((heard - current.offset) * 1000) / 1000);
    const lines = current.lines.map((l, i) => (i === mode.next ? { ...l, time } : l));
    const untimed = lines.filter((l) => l.time < 0).length;
    // Once every line has a time, they're kept in time order.
    const order = untimed ? null : lines.map((_, i) => i).sort((a, b) => lines[a].time - lines[b].time || a - b);
    const next: Lyrics = order
      ? { ...current, lines: order.map((i) => lines[i]), synced: true, ...(current.translation ? { translation: order.map((i) => current.translation![i] ?? "") } : {}) }
      : { ...current, lines, synced: false };
    setLyrics(next);
    if (mode.next + 1 >= lines.length) setMode(null);
    else setMode({ ...mode, next: mode.next + 1, warning: null, done: mode.done + 1 });
  }
  useTapKey(mode?.kind === "tap", tap);

  const timed = lyrics ? lyrics.lines.length - untimedCount(lyrics) : 0;
  const tapLines = mode?.kind === "tap" && lyrics ? lyrics.lines : [];

  return (
    <li className="lyrics-song" ref={box}>
      <div className="lyrics-song-head">
        <strong>{source.name}</strong>
        {!inCut && <span className="note-tag">not in the cut</span>}
        {lyrics?.checked && <span className="note-tag ok-text" title="You checked the timing">checked</span>}
      </div>
      <p className="muted small">{status(source)}</p>

      {lyrics && !lyrics.instrumental && timed > 0 && (
        <div className="lyrics-offset">
          <span className="muted small">{offsetLabel(lyrics)}</span>
          <OffsetNudges sourceId={source.id} />
        </div>
      )}
      {lyrics && !lyrics.instrumental && timed > 0 && !mode && <PhraseSuggestion source={source} />}
      {lyrics && !lyrics.instrumental && timed > 0 && inCut && !mode && <WordTiming project={project} source={source} lyrics={lyrics} />}

      {!mode && (
        <div className="row lyrics-actions">
          <button className="btn btn-sm" onClick={() => open("search")}><Icon name="search" size={14} /> {lyrics ? "Find other lyrics" : "Find lyrics"}</button>
          <button className="btn btn-sm" onClick={() => open("paste")}>Paste</button>
          {lyrics && !lyrics.instrumental && lyrics.lines.length > 0 && <>
            {timed > 0 && inCut && <button className="btn btn-sm" title="Tap once when a line starts, and all the lyrics move to match" onClick={() => open("lineup")}>Line up by tapping</button>}
            <button className={`btn btn-sm${timed < lyrics.lines.length ? " btn-accent" : ""}`} onClick={() => open("tap")}>
              {timed === 0 ? "Time them by tapping" : timed < lyrics.lines.length ? `Keep tapping (${lyrics.lines.length - timed} left)` : "Retime by tapping"}
            </button>
            <Info>{timed > 0 && inCut ? "Line up by tapping: tap once as one line starts, and all the lines move together. Fastest when the lyrics are just a bit early or late. " : ""}{timed === 0 ? "Time them by tapping" : timed < lyrics.lines.length ? "Keep tapping" : "Retime by tapping"}: play the song and tap T as each line starts, to time every line yourself.</Info>
            <button className="btn btn-sm" title="Change the words, or copy and paste lines" onClick={() => open("edit")}>Edit the words</button>
            <button className="btn btn-sm" title="Paste a translation, one line per lyric line" onClick={() => open("translate")}>{lyrics.translation?.some(Boolean) ? "Edit translation" : "Add translation"}</button>
          </>}
          {lyrics && <button className="btn btn-sm btn-ghost btn-danger" onClick={() => setLyrics(null)}>Remove</button>}
        </div>
      )}

      {mode?.kind === "search" && (
        <div className="lyrics-mode">
          <form className="row" onSubmit={(e) => { e.preventDefault(); void runSearch(mode.query); }}>
            <input className="grow" aria-label="Search LRCLIB" value={mode.query} onChange={(e) => setMode({ ...mode, query: e.target.value })} placeholder="Song title and artist" />
            <button className="btn btn-sm" disabled={mode.busy || !mode.query.trim()}>Search</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Close</button>
          </form>
          {mode.busy && <p className="muted small">Searching…</p>}
          {mode.error && <p className="hint error-text">{mode.error}</p>}
          {mode.results && !mode.results.length && <p className="muted small">Nothing found. Try the title and artist, or paste the lyrics.</p>}
          {mode.results && mode.results.length > 0 && (
            <ul className="lyrics-results">
              {mode.results.slice(0, 8).map((r) => {
                const close = Math.abs(r.duration - source.duration) <= 4;
                return (
                  <li key={r.id}>
                    <button onClick={() => { setLyrics(lyricsFromResult(r)); setMode(null); }}>
                      <span className="grow">
                        <strong>{r.trackName}</strong>
                        <span className="muted small"> · {r.artistName}</span>
                      </span>
                      <span className={`small ${close ? "ok-text" : "muted"}`} title={close ? "About the same length as your file" : "A different length from your file, so the timing may be off"}>{formatTime(r.duration)}</span>
                      <span className="note-tag">{r.instrumental ? "instrumental" : r.syncedLyrics ? "synced" : "no timing"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {mode?.kind === "paste" && (
        <div className="lyrics-mode">
          <textarea
            className="lyrics-paste"
            rows={7}
            value={mode.text}
            onChange={(e) => setMode({ ...mode, text: e.target.value })}
            placeholder={"Paste plain lyrics, one line per line, or LRC:\n[00:12.30] first line\n[00:15.80] second line"}
          />
          <div className="row">
            <button className="btn btn-sm btn-primary" disabled={!mode.text.trim()} onClick={() => { setLyrics({ ...parseLrc(mode.text), origin: "pasted", offset: 0 }); setMode(null); }}>Save lyrics</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      )}

      {mode?.kind === "edit" && lyrics && (
        <div className="lyrics-mode">
          <p className="hint">One line per lyric line. The time in brackets is when it starts; copy and paste words between lines, or add a line with its own time.</p>
          <textarea className="lyrics-paste" rows={12} value={mode.text} onChange={(e) => setMode({ ...mode, text: e.target.value })} />
          <div className="row">
            <button
              className="btn btn-sm btn-primary"
              disabled={!mode.text.trim()}
              onClick={() => {
                const parsed = parseEdited(mode.text);
                // A line without a time is kept untimed, so it can be tapped in.
                // Lines whose words didn't change keep their word timing (moved by the offset, now worked into the times).
                const kept = new Map(lyrics.lines.filter((l) => l.words?.text === l.text).map((l) => [l.text, l.words!] as const));
                const lines = parsed.lines.map((l) => {
                  const w = kept.get(l.text);
                  return w ? { ...l, words: { ...w, times: w.times.map(([a, b]) => [a + lyrics.offset, b + lyrics.offset] as [number, number]) } } : l;
                });
                setLyrics({ ...lyrics, lines, synced: parsed.synced, offset: 0 });
                setMode(null);
              }}
            >
              Save
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Cancel</button>
          </div>
        </div>
      )}

      {mode?.kind === "translate" && lyrics && (() => {
        const count = mode.text.replace(/\n+$/, "").split("\n").length;
        return (
          <div className="lyrics-mode">
            <p className="hint">Paste a translation, one line for each lyric line, in the same order. A blank line skips a lyric line.</p>
            <textarea className="lyrics-paste" rows={10} value={mode.text} onChange={(e) => setMode({ ...mode, text: e.target.value })} placeholder={lyrics.lines.slice(0, 3).map((l) => `(translation of “${l.text}”)`).join("\n")} />
            <p className={`small ${mode.text.trim() && count !== lyrics.lines.length ? "error-text" : "muted"}`}>{mode.text.trim() ? `${count} lines for ${lyrics.lines.length} lyric lines` : `${lyrics.lines.length} lyric lines`}</p>
            <div className="row">
              <button className="btn btn-sm btn-primary" onClick={() => { const lines = mode.text.replace(/\n+$/, "").split("\n").map((l) => l.trim()); setLyrics({ ...lyrics, translation: lines.some(Boolean) ? lines : undefined }); setMode(null); }}>Save translation</button>
              <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Cancel</button>
            </div>
          </div>
        );
      })()}

      {mode?.kind === "tap" && lyrics && (
        <div className="lyrics-mode tap-mode">
          <p className="hint">Play the song and press <kbd>T</kbd> (or Tap) as each line starts. Each tap is saved right away, so you can stop at any time. Lines from parts of the song that aren't in the cut can be skipped.</p>
          <p className="tap-next"><span className="muted small">Line {mode.next + 1} of {tapLines.length}</span>{tapLines[mode.next]?.text}</p>
          {mode.warning && <p className="hint error-text">{mode.warning}</p>}
          <div className="row">
            <button className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={tap} title="Time this line now (T)">Tap <kbd>T</kbd></button>
            <span className="nudge-pair">
              <button className="btn btn-sm" disabled={mode.next === 0} onClick={() => setMode({ ...mode, next: mode.next - 1, warning: null })}>Back a line</button>
              <button className="btn btn-sm" disabled={mode.next + 1 >= tapLines.length} onClick={() => setMode({ ...mode, next: mode.next + 1, warning: null })} title="Leave this line as it is">Skip a line</button>
            </span>
            <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Done</button>
          </div>
          <ol className="tap-lines">
            {tapLines.map((l, i) => (
              <li key={i} className={`${i === mode.next ? "is-next" : ""}${l.time >= 0 ? " is-timed" : ""}`}>
                <button onClick={() => setMode({ ...mode, next: i, warning: null })} title="Tap this line next">
                  <span className="tap-time">{l.time >= 0 ? formatTime(l.time + lyrics.offset) : "–"}</span>
                  <span className="grow">{l.text || "♪"}</span>
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}

      {mode?.kind === "lineup" && (
        <div className="lyrics-mode">
          {mode.moved !== null ? (
            <>
              <p className="hint ok-text">{Math.abs(mode.moved) < 0.005 ? "They were already on time." : `Moved the lyrics ${Math.abs(mode.moved).toFixed(2)} s ${mode.moved > 0 ? "later" : "earlier"}.`} Play it to check.</p>
              <div className="row">
                <button className="btn btn-sm" onClick={() => setMode({ ...mode, moved: null })}>Tap again</button>
                <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Done</button>
              </div>
            </>
          ) : (
            <>
              <LineUp project={project} source={source} line={mode.line} onLine={(line) => setMode({ ...mode, line })} onDone={(moved) => setMode({ ...mode, moved })} warning={mode.warning} setWarning={(warning) => setMode({ ...mode, warning })} />
              <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Cancel</button>
            </>
          )}
        </div>
      )}
    </li>
  );
}

export function LyricsPanel({ project, lookup, focus, onClose }: { project: Project; lookup: string | null; focus: LyricsFocus | null; onClose: () => void }) {
  const used = new Set(project.clips.map((c) => c.sourceId));
  const sources = [...project.sources].sort((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)));
  return (
    <aside className="lyrics-panel" aria-label="Lyrics">
      <header className="lyrics-panel-head">
        <h3>Lyrics</h3>
        <button className="icon-btn" aria-label="Close lyrics" title="Close" onClick={onClose}><Icon name="x" /></button>
      </header>
      <p className="muted small lyrics-intro">Time-synced lyrics come from LRCLIB, a free lyrics library. They follow the music cut: only the lines you kept show up. To change one line, use the pencil beside it in the script.</p>
      {lookup && <p className="hint working lyrics-intro">{lookup}</p>}
      <ul className="lyrics-songs">
        {sources.map((s) => <SongLyrics key={s.id} source={s} inCut={used.has(s.id)} focus={focus} />)}
      </ul>
    </aside>
  );
}
