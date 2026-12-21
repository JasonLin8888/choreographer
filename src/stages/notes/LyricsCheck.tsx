import { useEffect, useState } from "react";
import { Icon } from "../../components/Icon";
import { engine } from "../../lib/audio/engine";
import { untimedCount } from "../../lib/lyrics";
import type { Project, Source } from "../../lib/types";
import { changeLyrics, linesInCut, playFrom } from "./lyricActions";
import { LineUp, OffsetNudges, offsetLabel } from "./LyricsPanel";
import { PhraseSuggestion } from "./PhraseSuggestion";

// "Check the lyrics": shown when the Notes page opens and a song in the cut has no lyrics, or lyrics nobody has
// checked yet. Lyrics found online are usually right, but their timing can be off for a different release of the
// song, so each found song can be played to see the lines light up on time. Skip puts it away for this dance.

export function songsToCheck(project: Project) {
  const used = new Set(project.clips.filter((c) => !c.silence).map((c) => c.sourceId));
  return project.sources.filter((s) => used.has(s.id));
}

export const needsCheck = (s: Source) => s.lyrics === null || s.lyrics === undefined || (!s.lyrics.instrumental && (!s.lyrics.checked || untimedCount(s.lyrics) > 0));

function songStatus(s: Source) {
  const l = s.lyrics;
  if (l === undefined) return { text: "Not looked up (couldn't reach LRCLIB)", ok: false };
  if (l === null) return { text: "No lyrics found", ok: false };
  if (l.instrumental) return { text: "Instrumental", ok: true };
  const untimed = untimedCount(l);
  if (untimed === l.lines.length) return { text: "Lyrics found, but without timing", ok: false };
  if (untimed) return { text: `${l.lines.length - untimed} of ${l.lines.length} lines timed`, ok: false };
  if (l.checked) return { text: "Lyrics checked", ok: true };
  return { text: `Lyrics found${l.title ? `: ${l.title}${l.artist ? ` · ${l.artist}` : ""}` : ""}`, ok: false };
}

interface Props {
  project: Project;
  onOpen: (sourceId: string, mode: "search" | "paste" | "tap") => void;
  onClose: (forGood: boolean) => void;
  onChecking: (sourceId: string | null) => void;
}

export function LyricsCheck({ project, onOpen, onClose, onChecking }: Props) {
  const [checking, setChecking] = useState<string | null>(null);
  const [lineUp, setLineUp] = useState<{ line: number; warning: string | null; moved: number | null } | null>(null);
  // Esc closes the list (like Skip); while a song is being checked, its own bar handles the keys.
  useEffect(() => {
    if (checking) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [checking, onClose]);
  const songs = songsToCheck(project);
  const allDone = songs.every((s) => !needsCheck(s));

  const check = (id: string | null) => {
    setChecking(id);
    setLineUp(null);
    onChecking(id);
    if (id) playFrom(project, linesInCut(project, id)[0]);
    else engine.pause();
  };

  const source = checking ? project.sources.find((s) => s.id === checking) : undefined;
  if (source?.lyrics) {
    const lyrics = source.lyrics;
    const lines = linesInCut(project, source.id);
    return (
      <div className="lyrics-check-bar" role="dialog" aria-label={`Checking the lyrics of ${source.name}`}>
        <div className="lyrics-check-bar-head">
          <strong>Checking “{source.name}”</strong>
          <span className="muted small">Do the lines light up as they're sung? {offsetLabel(lyrics)}.</span>
        </div>
        {lineUp ? (
          lineUp.moved !== null ? (
            <div className="row">
              <span className="hint ok-text grow">{Math.abs(lineUp.moved) < 0.005 ? "They were already on time." : `Moved the lyrics ${Math.abs(lineUp.moved).toFixed(2)} s ${lineUp.moved > 0 ? "later" : "earlier"}.`}</span>
              <button className="btn btn-sm" onClick={() => playFrom(project, lines[lineUp.line])}><Icon name="play" size={13} /> Play it again</button>
              <button className="btn btn-sm" onClick={() => setLineUp(null)}>Back</button>
            </div>
          ) : (
            <>
              <LineUp project={project} source={source} line={lineUp.line} onLine={(line) => setLineUp({ ...lineUp, line })} onDone={(moved) => setLineUp({ ...lineUp, moved })} warning={lineUp.warning} setWarning={(warning) => setLineUp({ ...lineUp, warning })} />
              <button className="btn btn-sm btn-ghost" onClick={() => setLineUp(null)}>Cancel</button>
            </>
          )
        ) : (
          <div className="row lyrics-check-actions">
            <button className="btn btn-sm" onClick={() => playFrom(project, lines[0])}><Icon name="play" size={13} /> Play from the first line</button>
            <OffsetNudges sourceId={source.id} />
            <button className="btn btn-sm" title="Tap once when a line starts, and all the lyrics move to match" onClick={() => setLineUp({ line: 0, warning: null, moved: null })}>Line up by tapping</button>
          </div>
        )}
        {!lineUp && <PhraseSuggestion source={source} />}
        <div className="row lyrics-check-foot">
          <button className="btn btn-sm btn-ghost" onClick={() => check(null)}>Back to the list</button>
          <span className="grow" />
          <button className="btn btn-sm btn-primary" onClick={() => { changeLyrics(source.id, (l) => ({ ...l, checked: true })); check(null); }}>✓ Looks right</button>
        </div>
      </div>
    );
  }

  return (
    <div className="modal-backdrop" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal lyrics-check" role="dialog" aria-modal="true" aria-label="Check the lyrics">
        <header className="modal-head">
          <h2>Check the lyrics</h2>
          <button className="icon-btn" aria-label="Close for now" title="Close for now" onClick={() => onClose(false)}><Icon name="x" /></button>
        </header>
        <p className="muted small">Lyrics are looked up online for each song in your cut. Check that they light up on time, or add them where none were found. Don't need lyrics? Skip this.</p>
        <ul className="lyrics-check-songs">
          {songs.map((s) => {
            const st = songStatus(s);
            const l = s.lyrics;
            const timed = l && !l.instrumental && l.lines.length > untimedCount(l);
            return (
              <li key={s.id}>
                <div className="grow">
                  <strong>{s.name}</strong>
                  <span className={`small ${st.ok ? "ok-text" : "muted"}`}>{st.ok ? "✓ " : ""}{st.text}</span>
                  {timed && <PhraseSuggestion source={s} />}
                </div>
                <div className="row">
                  {timed && <button className={`btn btn-sm${l.checked ? "" : " btn-primary"}`} onClick={() => check(s.id)}><Icon name="play" size={13} /> Check timing</button>}
                  {l && !l.instrumental && untimedCount(l) > 0 && <button className="btn btn-sm" onClick={() => onOpen(s.id, "tap")}>Time by tapping</button>}
                  {!timed && <>
                    <button className="btn btn-sm" onClick={() => onOpen(s.id, "search")}><Icon name="search" size={13} /> Search</button>
                    <button className="btn btn-sm" onClick={() => onOpen(s.id, "paste")}>Paste</button>
                  </>}
                </div>
              </li>
            );
          })}
        </ul>
        <div className="row lyrics-check-foot">
          <button className="btn btn-sm btn-ghost" onClick={() => onClose(true)} title="Don't ask again for this dance">Skip</button>
          <span className="grow" />
          <button className={`btn btn-sm${allDone ? " btn-primary" : ""}`} onClick={() => onClose(true)}>Done</button>
        </div>
      </div>
    </div>
  );
}
