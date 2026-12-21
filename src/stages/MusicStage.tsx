import { useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { importSongs, removeSource, totalSourceSeconds } from "../lib/project";
import { useProject } from "../lib/store";
import { MAX_TOTAL_SECONDS } from "../lib/types";
import { formatTime } from "../lib/util";
import { Trimmer } from "./music/Trimmer";
import { songTrim } from "../lib/project";
import type { Source } from "../lib/types";

// Stage 1: bring in the songs for the cut.
export default function MusicStage({ onNext }: { onNext: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [working, setWorking] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const total = totalSourceSeconds(project);

  async function add(files: File[]) {
    const audio = files.filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|aac|ogg|flac|aiff?)$/i.test(f.name));
    if (!audio.length) return setErrors(["Those files aren't audio. Try an MP3, M4A, or WAV."]);
    setErrors([]);
    const result = await importSongs(audio, totalSourceSeconds(useProject.getState().project!), (name) => setWorking(name));
    setWorking("");
    setErrors(result.errors);
    if (result.sources.length) {
      commit((p) => ({ ...p, sources: [...p.sources, ...result.sources] }));
      // Trim each new song right away.
      setTrimming((list) => [...list, ...result.sources.map((s) => s.id)]);
    }
  }

  // Songs waiting for the trimmer, first one open.
  const [trimming, setTrimming] = useState<string[]>([]);
  const [showHelp, setShowHelp] = useState(false);
  const trimSource = project.sources.find((s) => s.id === trimming[0]) ?? null;

  // Save a song's trim. Clips in the cut still using the old trim follow it.
  function saveTrim(source: Source, trimIn: number, trimOut: number) {
    const old = songTrim(source);
    const whole = trimIn <= 0.01 && trimOut >= source.duration - 0.01;
    commit((p) => ({
      ...p,
      sources: p.sources.map((s) => (s.id === source.id ? { ...s, trimIn: whole ? undefined : trimIn, trimOut: whole ? undefined : trimOut } : s)),
      clips: p.clips.map((c) => {
        if (c.sourceId !== source.id) return c;
        const next = { ...c };
        if (Math.abs(c.in - old.trimIn) < 0.01) next.in = trimIn;
        if (Math.abs(c.out - old.trimOut) < 0.01) next.out = trimOut;
        return next.out - next.in > 0.5 ? next : c;
      }),
    }));
    setTrimming((list) => list.filter((id) => id !== source.id));
  }

  async function remove(sourceId: string) {
    const used = project.clips.some((c) => c.sourceId === sourceId);
    if (used && !window.confirm("This song is in your music cut. Remove it and its clips?")) return;
    const next = await removeSource(project, sourceId);
    commit(() => next);
  }

  return (
    <main className="stage music-stage">
      <div className="stage-intro">
        <h1>Add your music</h1>
        <p className="muted">Upload the songs you want to cut together. Each one is checked for its tempo so the cut can follow the counts.</p>
      </div>

      <div
        className={`dropzone${dragging ? " dropzone-active" : ""}`}
        data-tour="music-upload"
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); void add([...e.dataTransfer.files]); }}
      >
        <span className="dropzone-icon"><Icon name="cloud" size={40} /></span>
        <p><strong>Drag songs here</strong> or</p>
        <button className="btn btn-primary" onClick={() => input.current?.click()} disabled={Boolean(working)}>Upload</button>
        <p className="muted small">MP3, M4A, WAV · up to {formatTime(MAX_TOTAL_SECONDS)} in all</p>
        <input ref={input} type="file" accept="audio/*" multiple hidden onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        {working && <p className="working">Reading {working}…</p>}
      </div>

      <section className="get-songs">
        <button className="get-songs-toggle" data-tour="music-help" aria-expanded={showHelp} onClick={() => setShowHelp(!showHelp)}>
          <Icon name="link" size={16} /> Song on Spotify, Apple Music or YouTube? Here's how to get the file
        </button>
        {showHelp && (
          <div className="get-songs-body">
            <p>Groovy needs each song as a file (MP3, M4A or WAV). Spotify and Apple Music lock their songs inside their own apps, and YouTube blocks other websites from downloading, so Groovy can't take a link. Get the file one of these ways, then upload it above:</p>
            <ol>
              <li><strong>Buy it.</strong> The iTunes Store, Amazon Music and Bandcamp sell songs as files you keep, usually about $1.29 each.</li>
              <li><strong>Use a file you have.</strong> One on your computer, or one a teammate sent you.</li>
              <li><strong>From a YouTube or Spotify link.</strong> Downloader websites turn a link into an MP3:
                <ol type="a">
                  <li>Copy the link (in Spotify: ⋯ → Share → Copy song link).</li>
                  <li>Search the web for “YouTube to MP3” or “Spotify to MP3” and open one of the sites.</li>
                  <li>Paste the link, download the MP3, and drag it into the box above.</li>
                </ol>
                These sites are full of ads, and they come and go. Don't click “Allow notifications” or install anything they offer. Downloading this way also goes against YouTube's and Spotify's terms, so it's up to you; keep the files to your team's rehearsals.
              </li>
            </ol>
          </div>
        )}
      </section>

      {errors.length > 0 && <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      {project.sources.length > 0 && (
        <section className="song-list" aria-label="Your songs" data-tour="music-songs">
          <header>
            <h2>Songs <Info side="right">Each song shows its length (or the part you kept) and its tempo in BPM. If the counts feel off, fix them in the Music cut's Counts step.</Info></h2>
            <span className="muted">{formatTime(total)} of {formatTime(MAX_TOTAL_SECONDS)}</span>
          </header>
          <ul>
            {project.sources.map((source) => (
              <li key={source.id} className="song-row">
                <span className="song-icon"><Icon name="music" /></span>
                <span className="song-name">{source.name}</span>
                <span className="muted">{source.trimIn !== undefined || source.trimOut !== undefined ? `${formatTime(songTrim(source).trimIn)}–${formatTime(songTrim(source).trimOut)} of ${formatTime(source.duration)}` : formatTime(source.duration)}</span>
                <span className="muted">{source.bpm} BPM{source.bpmSource === "tapped" ? " (tapped)" : source.bpmSource === "manual" ? " (check it in the cut)" : ""}</span>
                <button className="btn btn-sm" data-tour="music-trim" onClick={() => setTrimming([source.id])}><Icon name="scissors" size={14} /> Trim</button>
                <button className="icon-btn" aria-label={`Remove ${source.name}`} title="Remove" onClick={() => void remove(source.id)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {trimSource && <Trimmer key={trimSource.id} source={trimSource} queued={trimming.length - 1} onSave={(a, b) => saveTrim(trimSource, a, b)} onClose={() => setTrimming((list) => list.slice(1))} />}

      <footer className="stage-footer">
        <button className="btn btn-primary" data-tour="music-next" disabled={!project.sources.length} onClick={onNext}>Next: cut the music <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
