import { useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { importSongs, removeSource, totalSourceSeconds } from "../lib/project";
import { useProject } from "../lib/store";
import { MAX_TOTAL_SECONDS } from "../lib/types";
import { formatTime } from "../lib/util";
import { songFromYouTube } from "../lib/youtube";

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
    if (result.sources.length) commit((p) => ({ ...p, sources: [...p.sources, ...result.sources] }));
  }

  // A song from a YouTube link: downloaded through Groovy's server, then added like an upload.
  const [link, setLink] = useState("");
  const [fetching, setFetching] = useState<{ title: string; fraction: number } | null>(null);
  async function addFromLink() {
    if (!link.trim() || fetching) return;
    setErrors([]);
    setFetching({ title: "", fraction: 0 });
    try {
      const file = await songFromYouTube(link.trim(), (fraction, title) => setFetching({ title: title ?? "", fraction }));
      setFetching(null);
      setLink("");
      await add([file]);
    } catch (e) {
      setFetching(null);
      setErrors([e instanceof Error ? e.message : String(e)]);
    }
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

      <form className="link-import" onSubmit={(e) => { e.preventDefault(); void addFromLink(); }}>
        <span className="link-icon"><Icon name="link" /></span>
        <input value={link} onChange={(e) => setLink(e.target.value)} disabled={Boolean(fetching)} placeholder="Or paste a YouTube link" aria-label="YouTube link" />
        <button className="btn btn-sm" disabled={!link.trim() || Boolean(fetching) || Boolean(working)}>Add song</button>
        {fetching
          ? <p className="muted small">{fetching.title ? `Downloading “${fetching.title}”… ${Math.round(fetching.fraction * 100)}%` : "Finding the song…"}</p>
          : <p className="muted small">The sound is downloaded from YouTube, like an upload. Use it for your own rehearsals.</p>}
      </form>

      {errors.length > 0 && <ul className="errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}

      {project.sources.length > 0 && (
        <section className="song-list" aria-label="Your songs">
          <header>
            <h2>Songs</h2>
            <span className="muted">{formatTime(total)} of {formatTime(MAX_TOTAL_SECONDS)}</span>
          </header>
          <ul>
            {project.sources.map((source) => (
              <li key={source.id} className="song-row">
                <span className="song-icon"><Icon name="music" /></span>
                <span className="song-name">{source.name}</span>
                <span className="muted">{formatTime(source.duration)}</span>
                <span className="muted">{source.bpm} BPM{source.bpmSource === "detected" ? "" : " (set it in the cut)"}</span>
                <button className="icon-btn" aria-label={`Remove ${source.name}`} title="Remove" onClick={() => void remove(source.id)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="stage-footer">
        <button className="btn btn-primary" disabled={!project.sources.length} onClick={onNext}>Next: cut the music <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
