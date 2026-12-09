import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { engine } from "../../lib/audio/engine";
import { activeClipAt, toSongTime } from "../../lib/counts";
import { lyricsFromResult, parseLrc, searchLrclib, searchPhrase, type LrclibResult } from "../../lib/lyrics";
import { useProject } from "../../lib/store";
import type { Lyrics, Project, Source } from "../../lib/types";
import { formatTime } from "../../lib/util";

// Lyrics for each song: found on LRCLIB, pasted in, or timed by tapping along. A small offset lines LRCLIB's timing up
// with this particular file (a different release can start a moment earlier or later).

function status(source: Source) {
  const l = source.lyrics;
  if (l === undefined) return "Not looked up yet";
  if (l === null) return "No lyrics";
  if (l.instrumental) return "Instrumental";
  const from = l.origin === "lrclib" ? `LRCLIB${l.title ? `: ${l.title}${l.artist ? ` · ${l.artist}` : ""}` : ""}` : "pasted";
  return l.synced ? `Synced lyrics (${from})` : `${l.lines.length} lines without timing (${from})`;
}

type Mode = { kind: "search"; query: string; results: LrclibResult[] | null; error: string | null; busy: boolean } | { kind: "paste"; text: string } | { kind: "tap"; lines: { time: number; text: string }[]; next: number; warning: string | null };

function SongLyrics({ source, inCut }: { source: Source; inCut: boolean }) {
  const { commit } = useProject.getState();
  const [mode, setMode] = useState<Mode | null>(null);
  const lyrics = source.lyrics;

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

  // Moving the lyrics earlier or later moves the notes pinned to them too, so they stay on the same line.
  function nudge(delta: number) {
    if (!lyrics) return;
    commit((p) => ({
      ...p,
      sources: p.sources.map((s) => (s.id === source.id && s.lyrics ? { ...s, lyrics: { ...s.lyrics, offset: Math.round((s.lyrics.offset + delta) * 100) / 100 } } : s)),
      notes: p.notes.map((n) => (n.sourceId === source.id && n.on === "lyric" ? { ...n, songTime: n.songTime + delta } : n)),
    }));
  }

  // Tapping: each tap times the next line at the moment it's tapped.
  function tap(project: Project) {
    if (mode?.kind !== "tap") return;
    const at = engine.position();
    const clip = activeClipAt(project, at);
    if (!engine.playing || clip?.sourceId !== source.id) {
      setMode({ ...mode, warning: "Play a part of the cut that uses this song, then tap as each line starts." });
      return;
    }
    const lines = mode.lines.map((l, i) => (i === mode.next ? { ...l, time: toSongTime(clip, at) } : l));
    if (mode.next + 1 >= lines.length) {
      setLyrics({ ...(lyrics as Lyrics), lines, synced: true, offset: 0 });
      setMode(null);
    } else setMode({ ...mode, lines, next: mode.next + 1, warning: null });
  }

  useEffect(() => {
    if (mode?.kind !== "tap") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "t" && !(e.target instanceof Element && e.target.closest("input, textarea"))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        tap(useProject.getState().project!);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <li className="lyrics-song">
      <div className="lyrics-song-head">
        <strong>{source.name}</strong>
        {!inCut && <span className="note-tag">not in the cut</span>}
      </div>
      <p className="muted small">{status(source)}</p>

      {lyrics?.synced && !lyrics.instrumental && lyrics.lines.length > 0 && (
        <div className="row lyrics-offset">
          <span className="muted small grow">
            {lyrics.offset === 0 ? "Timing as found" : `Lyrics ${Math.abs(lyrics.offset).toFixed(2)} s ${lyrics.offset > 0 ? "later" : "earlier"}`}
          </span>
          <button className="btn btn-sm" title="Show the lyrics 0.1 s earlier" onClick={() => nudge(-0.1)}>−0.1 s</button>
          <button className="btn btn-sm" title="Show the lyrics 0.1 s later" onClick={() => nudge(0.1)}>+0.1 s</button>
        </div>
      )}

      {!mode && (
        <div className="row">
          <button className="btn btn-sm" onClick={() => void runSearch(lyrics?.title ? `${lyrics.title} ${lyrics.artist ?? ""}`.trim() : searchPhrase(source))}><Icon name="search" size={14} /> {lyrics ? "Find other lyrics" : "Find lyrics"}</button>
          <button className="btn btn-sm" onClick={() => setMode({ kind: "paste", text: "" })}>Paste</button>
          {lyrics && !lyrics.synced && lyrics.lines.length > 0 && (
            <button className="btn btn-sm btn-accent" onClick={() => setMode({ kind: "tap", lines: lyrics.lines.map((l) => ({ ...l })), next: 0, warning: null })}>Time them by tapping</button>
          )}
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
                      <span className={`small ${close ? "ok-text" : "muted"}`} title={close ? "About the same length as your file" : "A different length from your file"}>{formatTime(r.duration)}</span>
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

      {mode?.kind === "tap" && (
        <div className="lyrics-mode tap-mode">
          <p className="hint">Play the song and press <kbd>T</kbd> (or the button) as each line starts.</p>
          <p className="tap-next"><span className="muted small">Line {mode.next + 1} of {mode.lines.length}</span>{mode.lines[mode.next]?.text}</p>
          {mode.warning && <p className="hint error-text">{mode.warning}</p>}
          <div className="row">
            <button className="btn btn-sm btn-primary" onClick={() => tap(useProject.getState().project!)}>Tap (T)</button>
            <button className="btn btn-sm" disabled={mode.next === 0} onClick={() => setMode({ ...mode, next: mode.next - 1, warning: null })}>Back a line</button>
            <button className="btn btn-sm btn-ghost" onClick={() => setMode(null)}>Stop</button>
          </div>
        </div>
      )}
    </li>
  );
}

export function LyricsPanel({ project, lookup, onClose }: { project: Project; lookup: string | null; onClose: () => void }) {
  const used = new Set(project.clips.map((c) => c.sourceId));
  const sources = [...project.sources].sort((a, b) => Number(used.has(b.id)) - Number(used.has(a.id)));
  return (
    <aside className="lyrics-panel" aria-label="Lyrics">
      <header className="lyrics-panel-head">
        <h3>Lyrics</h3>
        <button className="icon-btn" aria-label="Close lyrics" onClick={onClose}><Icon name="x" /></button>
      </header>
      <p className="muted small lyrics-intro">Time-synced lyrics come from LRCLIB, a free lyrics library. They follow the music cut: only the lines you kept show up.</p>
      {lookup && <p className="hint working lyrics-intro">{lookup}</p>}
      <ul className="lyrics-songs">
        {sources.map((s) => <SongLyrics key={s.id} source={s} inCut={used.has(s.id)} />)}
      </ul>
    </aside>
  );
}
