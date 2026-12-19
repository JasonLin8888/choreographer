import { Icon } from "../../components/Icon";
import { normalizeGainDb } from "../../lib/audio/analysis";
import { engine } from "../../lib/audio/engine";
import { EQ_LABELS, EQ_PRESETS, EQ_RANGE, presetGains } from "../../lib/audio/eq";
import { FADE_SHAPES, curvePoints } from "../../lib/audio/fades";
import { clipDuration, clipEnd, describeCount } from "../../lib/counts";
import { DEFAULT_LIMIT, cutLength, resizeSilence } from "../../lib/cut";
import { useProject } from "../../lib/store";
import type { Clip, FadeShape, Project, Source } from "../../lib/types";
import { formatPrecise, formatTime } from "../../lib/util";

// The panel beside the timeline, one for each step of the music cut.

function updateClip(id: string, patch: Partial<Clip> | ((clip: Clip) => Partial<Clip>)) {
  useProject.getState().commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...(typeof patch === "function" ? patch(c) : patch) } : c)) }));
}

// Volume, normalize and muffle: kept out of the way, under "More".
function MoreSound({ clip, source }: { clip: Clip; source: Source }) {
  const normDb = normalizeGainDb(source.rmsDb, source.peakDb);
  return (
    <details className="more">
      <summary>More: volume, normalize, muffle</summary>
      <label className="field">
        <span>Volume <output>{clip.gainDb > 0 ? "+" : ""}{clip.gainDb.toFixed(1)} dB</output></span>
        <input type="range" min={-24} max={12} step={0.5} value={clip.gainDb} onChange={(e) => updateClip(clip.id, { gainDb: Number(e.target.value) })} />
      </label>
      <label className="check">
        <input type="checkbox" checked={clip.normalize} onChange={(e) => updateClip(clip.id, { normalize: e.target.checked })} />
        <span>Normalize <span className="muted">({normDb > 0 ? "+" : ""}{normDb.toFixed(1)} dB, to match the other songs)</span></span>
      </label>
      <label className="check">
        <input type="checkbox" checked={clip.muffle} onChange={(e) => updateClip(clip.id, { muffle: e.target.checked })} />
        <span>Muffle <span className="muted">(like it's playing in the next room)</span></span>
      </label>
    </details>
  );
}

function SilencePanel({ clip, onDelete }: { clip: Clip; onDelete: () => void }) {
  const length = clipDuration(clip);
  const set = (seconds: number) => useProject.getState().commit((p) => resizeSilence(p, clip.id, seconds));
  return (
    <section className="panel">
      <h3>Silence</h3>
      <div className="presets">
        {[0.5, 1, 2, 3, 5].map((s) => <button key={s} className={`chip${Math.abs(length - s) < 0.01 ? " chip-on" : ""}`} onClick={() => set(s)}>{s} s</button>)}
      </div>
      <label className="field">
        <span>Length <output>{length.toFixed(1)} s</output></span>
        <input type="range" min={0.1} max={10} step={0.1} value={length} onChange={(e) => set(Number(e.target.value))} />
      </label>
      <p className="hint muted">Everything after it moves along when it gets longer or shorter.</p>
      <button className="btn btn-sm btn-danger" onClick={onDelete}><Icon name="trash" size={15} /> Remove the silence</button>
    </section>
  );
}

// Step 1: what's selected, where it starts and ends in its song.
export function ArrangePanel({ project, clip, source, onSplit, onDelete, position }: { project: Project; clip: Clip | null; source: Source | null; onSplit: () => void; onDelete: () => void; position: number }) {
  if (clip?.silence) return <SilencePanel clip={clip} onDelete={onDelete} />;
  if (!clip || !source) {
    return (
      <section className="panel">
        <h3>Arrange the songs</h3>
        <p className="hint muted">{project.clips.length ? "Click a block to see it. Drag a block to move it, or drag its ends to trim." : "Click a song at the top to add it to the cut. Each new song goes right after the last one."}</p>
        <ul className="hint muted tips">
          <li>Drag a block below the first row to overlap it with another song, like a sound effect over a song.</li>
          <li>To pick the part of a song, use Trim on the Music page.</li>
        </ul>
      </section>
    );
  }
  const n = project.countsPerPhrase;
  const inPlayhead = position > clip.start + 0.05 && position < clipEnd(clip) - 0.05;
  return (
    <section className="panel">
      <h3>{source.name}</h3>
      <dl className="facts">
        <dt>In the song</dt>
        <dd>{formatPrecise(clip.in)} – {formatPrecise(clip.out)}</dd>
        <dt>Length</dt>
        <dd>{formatPrecise(clipDuration(clip))}</dd>
        <dt>In the cut</dt>
        <dd>{formatPrecise(clip.start)} – {formatPrecise(clipEnd(clip))}</dd>
        <dt>Starts</dt>
        <dd>{describeCount(source, clip.in, n)}</dd>
      </dl>
      <div className="row">
        <button className="btn btn-sm" onClick={onSplit} disabled={!inPlayhead} title="Split at the playhead (S)"><Icon name="scissors" size={15} /> Split</button>
        <button className="btn btn-sm btn-danger" onClick={onDelete} title="Delete (⌫)"><Icon name="trash" size={15} /> Remove</button>
      </div>
      <MoreSound clip={clip} source={source} />
    </section>
  );
}

const LENGTHS = [0, 1, 2, 3, 5, 8];

function ShapeIcon({ shape, out }: { shape: FadeShape; out: boolean }) {
  return (
    <svg className="shape-icon" width={40} height={22} viewBox="-1 -1 42 24" aria-hidden="true">
      <polyline points={curvePoints(shape, out, 40, 22)} />
    </svg>
  );
}

function FadeSide({ clip, out }: { clip: Clip; out: boolean }) {
  const length = out ? clip.fadeOut : clip.fadeIn;
  const shape = (out ? clip.fadeOutShape : clip.fadeInShape) ?? "even";
  const other = out ? clip.fadeIn : clip.fadeOut;
  const max = Math.max(0, Math.min(15, clipDuration(clip) - other));
  const project = () => useProject.getState().project!;

  // Hear the fade, with a second before or after it so the whole fade is heard: a fade-out from 1 second before it
  // starts to the end, a fade-in from the start to 1 second after it ends.
  function preview(c: Clip = clip) {
    const p = project();
    const fresh = p.clips.find((x) => x.id === c.id) ?? c;
    if (out) {
      const end = clipEnd(fresh);
      void engine.play(p, Math.max(fresh.start, end - fresh.fadeOut - 1), end);
    } else {
      void engine.play(p, fresh.start, Math.min(clipEnd(fresh), fresh.start + fresh.fadeIn + 1));
    }
  }
  const setLength = (seconds: number) => updateClip(clip.id, out ? { fadeOut: Math.min(seconds, max) } : { fadeIn: Math.min(seconds, max) });
  const setShape = (s: FadeShape) => {
    updateClip(clip.id, out ? { fadeOutShape: s } : { fadeInShape: s });
    preview();
  };

  return (
    <section className="panel fade-side">
      <h3>{out ? "How it ends" : "How it starts"}</h3>
      <div className="field">
        <span>Fade length <output>{length ? `${length.toFixed(1)} s` : "none"}</output></span>
        <div className="presets">
          {LENGTHS.map((s) => (
            <button key={s} className={`chip${Math.abs(length - s) < 0.05 ? " chip-on" : ""}`} disabled={s > max} onClick={() => setLength(s)}>{s ? `${s} s` : "None"}</button>
          ))}
        </div>
        <input type="range" min={0} max={max} step={0.1} value={Math.min(length, max)} onChange={(e) => setLength(Number(e.target.value))} aria-label={out ? "Fade-out length" : "Fade-in length"} />
      </div>
      <div className="field">
        <span>Shape <span className="muted">· click one to hear it</span></span>
        <div className="shapes">
          {FADE_SHAPES.map((s) => (
            <button key={s.id} className={`shape${shape === s.id ? " shape-on" : ""}`} title={s.hint} disabled={!length} onClick={() => setShape(s.id)}>
              <ShapeIcon shape={s.id} out={out} />
              <span>{s.label}</span>
            </button>
          ))}
        </div>
        {!length && <p className="hint muted">{out ? "The song stops right on the sound. Pick a length to fade it out." : "The song starts right on the sound. Pick a length to fade it in."}</p>}
      </div>
      <button className="btn btn-sm" onClick={() => preview()}><Icon name="play" size={14} /> {out ? `Hear the end (last ${formatTime(length + 1)})` : "Hear the start"}</button>
    </section>
  );
}

// Step 2: how each song starts and ends.
export function FadePanel({ clip, source }: { clip: Clip | null; source: Source | null }) {
  if (!clip || !source || clip.silence) {
    return (
      <section className="panel">
        <h3>Starts and ends</h3>
        <p className="hint muted">Click a song on the timeline to choose how it starts and ends.</p>
      </section>
    );
  }
  return (
    <>
      <section className="panel panel-title"><h3>{source.name}</h3></section>
      <FadeSide clip={clip} out={false} />
      <FadeSide clip={clip} out />
    </>
  );
}

// Step 4: the cut's length against the limit, silences, the sound, and saving it.
export type CutDriveSave = { kind: "saving"; fraction: number } | { kind: "saved"; name: string; folder: string } | { kind: "error"; message: string } | null;

export function FinishPanel({ project, selected, onDelete, onExport, exporting, onSaveToDrive, driveSave }: { project: Project; selected: Clip | null; onDelete: () => void; onExport: () => void; exporting: boolean; onSaveToDrive?: () => void; driveSave: CutDriveSave }) {
  const { update, commit, checkpoint } = useProject.getState();
  const length = cutLength(project);
  const limit = project.cutLimit ?? DEFAULT_LIMIT;
  const over = length - limit;
  return (
    <>
      {selected?.silence && <SilencePanel clip={selected} onDelete={onDelete} />}
      <section className="panel">
        <h3>Length</h3>
        <div className={`length-bar${over > 0 ? " length-over" : ""}`}>
          <span style={{ width: `${Math.min(100, (length / limit) * 100)}%` }} />
        </div>
        <p className="hint"><strong>{formatTime(length)}</strong> of {formatTime(limit)}{over > 0 ? <span className="export-error"> · {formatTime(over)} too long</span> : <span className="muted"> · {formatTime(limit - length)} to spare</span>}</p>
        <div className="seg" role="group" aria-label="Time limit">
          <span className="seg-label">Limit</span>
          {[180, 300].map((s) => <button key={s} aria-pressed={limit === s} onClick={() => commit((p) => ({ ...p, cutLimit: s }))}>{formatTime(s)}</button>)}
        </div>
      </section>
      <section className="panel">
        <h3>Silence</h3>
        <p className="hint muted">Drag “Silence” from the top to the start (some players cut off the first second), between songs, or to the end for the bow. Click it to put it at the end.</p>
        {project.clips.filter((c) => c.silence).length > 0 && (
          <p className="hint">{project.clips.filter((c) => c.silence).sort((a, b) => a.start - b.start).map((c) => `${clipDuration(c).toFixed(1)} s at ${formatTime(c.start)}`).join(" · ")}</p>
        )}
      </section>
      <section className="panel">
        <h3>Save the cut</h3>
        {onSaveToDrive && (
          driveSave?.kind === "saving"
            ? <p className="muted small">Saving the cut to Drive… {Math.round(driveSave.fraction * 100)}%</p>
            : <button className="btn btn-primary full" onClick={onSaveToDrive} disabled={!project.clips.length || exporting} title="Saves the finished cut as a WAV in the dance's Drive folder, in “Music cut”"><Icon name="drive" size={16} /> Save the cut to Drive</button>
        )}
        {driveSave?.kind === "saved" && <p className="muted small">Saved “{driveSave.name}” to {driveSave.folder}.</p>}
        {driveSave?.kind === "error" && <p className="small export-error">Couldn't save to Drive: {driveSave.message}</p>}
        <button className={`btn full${onSaveToDrive ? "" : " btn-primary"}`} onClick={onExport} disabled={!project.clips.length || exporting}><Icon name="download" size={16} /> {exporting ? "Exporting…" : "Download the cut (WAV)"}</button>
        <details className="more">
          <summary>More: the sound of the whole cut (EQ, volume)</summary>
          <div className="presets">
            {EQ_PRESETS.map((preset) => (
              <button key={preset.id} className={`chip${project.eq.preset === preset.id ? " chip-on" : ""}`} title={preset.hint} onClick={() => {
                const gains = presetGains(preset.id);
                commit((p) => ({ ...p, eq: { preset: preset.id, gains } }));
                engine.setEq(gains);
              }}>{preset.label}</button>
            ))}
          </div>
          <div className="eq">
            {EQ_LABELS.map((label, i) => (
              <label key={label} className="eq-band">
                <output>{project.eq.gains[i] > 0 ? "+" : ""}{project.eq.gains[i]}</output>
                <input type="range" min={-EQ_RANGE} max={EQ_RANGE} step={1} value={project.eq.gains[i]} aria-label={`${label} Hz`} onPointerDown={checkpoint} onChange={(e) => {
                  const gains = project.eq.gains.map((g, j) => (j === i ? Number(e.target.value) : g));
                  update((p) => ({ ...p, eq: { preset: "custom", gains } }));
                  engine.setEq(gains);
                }} />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <label className="field">
            <span>Master volume <output>{project.masterGainDb > 0 ? "+" : ""}{project.masterGainDb.toFixed(1)} dB</output></span>
            <input type="range" min={-12} max={6} step={0.5} value={project.masterGainDb} onPointerDown={checkpoint} onChange={(e) => {
              const db = Number(e.target.value);
              update((p) => ({ ...p, masterGainDb: db }));
              engine.setMaster(db);
            }} />
          </label>
        </details>
      </section>
    </>
  );
}
