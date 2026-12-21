import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { NumberField } from "../../components/NumberField";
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
      <summary>More: volume, normalize, muffle <Info side="right">Volume makes this clip louder or softer. Normalize brings a quiet or loud song to the same level as the others. Muffle makes it sound like it's in the next room.</Info></summary>
      <div className="field">
        <span>Volume</span>
        <div className="slider-row">
          <input type="range" min={-24} max={12} step={0.5} value={clip.gainDb} aria-label="Volume" onChange={(e) => updateClip(clip.id, { gainDb: Number(e.target.value) })} />
          <NumberField value={clip.gainDb} min={-24} max={12} step={0.5} unit="dB" label="Volume in dB" onChange={(v) => updateClip(clip.id, { gainDb: v })} />
        </div>
      </div>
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
      <div className="field">
        <span>Length</span>
        <div className="slider-row">
          <input type="range" min={0.1} max={10} step={0.1} value={Math.min(length, 10)} aria-label="Silence length" onChange={(e) => set(Number(e.target.value))} />
          <NumberField value={length} min={0.1} max={30} step={0.1} unit="s" label="Silence length in seconds" onChange={set} />
        </div>
      </div>
      <p className="hint muted">Everything after it moves along when it gets longer or shorter.</p>
      <button className="btn btn-sm btn-danger" onClick={onDelete}><Icon name="trash" size={15} /> Remove the silence</button>
    </section>
  );
}

// Step 1: the selected clip: where it is, how it starts and ends, and its sound. With nothing selected, tips.
export function ArrangePanel({ project, clip, source, onSplit, onDelete, onDuplicate, onCopy, position }: { project: Project; clip: Clip | null; source: Source | null; onSplit: () => void; onDelete: () => void; onDuplicate: () => void; onCopy: () => void; position: number }) {
  if (clip?.silence) return <><SilencePanel clip={clip} onDelete={onDelete} /><KeysPanel /></>;
  if (!clip || !source) {
    return (
      <>
        <section className="panel">
          <h3>Arrange the songs</h3>
          <p className="hint muted">{project.clips.length ? "Click a clip to choose how it starts and ends. Drag a clip to move it (the clips after it make room), or drag its ends to trim." : "Click a song at the top to add it to the cut. Each new song goes right after the last one."}</p>
          <ul className="hint muted tips">
            <li>To play two clips at the same time (a sound effect over a song, or one song fading into the next), drag one onto the empty row under the others.</li>
            <li>Drag “Silence” from the top to the start (some players cut off the first second), between songs, or to the end for the bow.</li>
            <li>To pick the part of a song, use Trim on the Music page.</li>
          </ul>
        </section>
        <KeysPanel />
      </>
    );
  }
  const n = project.countsPerPhrase;
  const inPlayhead = position > clip.start + 0.05 && position < clipEnd(clip) - 0.05;
  return (
    <>
      <section className="panel">
        <h3>{source.name}</h3>
        <dl className="facts">
          <dt>In the song</dt>
          <dd>{formatPrecise(clip.in)} – {formatPrecise(clip.out)}</dd>
          <dt>In the cut</dt>
          <dd>{formatPrecise(clip.start)} – {formatPrecise(clipEnd(clip))} ({formatPrecise(clipDuration(clip))})</dd>
          <dt>Starts</dt>
          <dd>{describeCount(source, clip.in, n)}</dd>
        </dl>
        <div className="row wrap">
          <button className="btn btn-sm" onClick={onSplit} disabled={!inPlayhead} title="Split at the playhead (S)"><Icon name="scissors" size={15} /> Split <kbd>S</kbd></button>
          <button className="btn btn-sm" onClick={onDuplicate} title="Duplicate: a copy right after it (⌘D)"><Icon name="copy" size={15} /> Duplicate <kbd>⌘D</kbd></button>
          <button className="btn btn-sm" onClick={onCopy} title="Copy (⌘C), then paste at the playhead (⌘V)">Copy <kbd>⌘C</kbd></button>
          <button className="btn btn-sm btn-danger" onClick={onDelete} title="Remove (⌫)"><Icon name="trash" size={15} /> Remove <kbd>⌫</kbd></button>
        </div>
      </section>
      <FadeSide clip={clip} out={false} />
      <FadeSide clip={clip} out />
      <section className="panel"><MoreSound clip={clip} source={source} /></section>
      <KeysPanel />
    </>
  );
}

function KeysPanel() {
  return (
    <section className="panel" data-tour="cut-keys">
      <p className="keys-hint muted small">Keys: <kbd>Space</kbd> play/pause · <kbd>S</kbd> split · <kbd>⌘C</kbd> copy · <kbd>⌘V</kbd> paste at the playhead · <kbd>⌘D</kbd> duplicate · <kbd>⌫</kbd> remove · <kbd>⌘Z</kbd> undo · hold <kbd>Shift</kbd> while dragging to turn off sticking</p>
    </section>
  );
}

const LENGTHS = [0, 1, 2, 3, 5, 8];

function ShapeIcon({ shape, out, level }: { shape: FadeShape; out: boolean; level: number }) {
  return (
    <svg className="shape-icon" width={40} height={22} viewBox="-1 -1 42 24" aria-hidden="true">
      <polyline points={curvePoints(shape, out, 40, 22, 24, level)} />
    </svg>
  );
}

function FadeSide({ clip, out }: { clip: Clip; out: boolean }) {
  const length = out ? clip.fadeOut : clip.fadeIn;
  const shape = (out ? clip.fadeOutShape : clip.fadeInShape) ?? "even";
  const level = (out ? clip.fadeOutTo : clip.fadeInFrom) ?? 0;
  const setLevel = (v: number) => updateClip(clip.id, out ? { fadeOutTo: Math.min(0.95, Math.max(0, v)) } : { fadeInFrom: Math.min(0.95, Math.max(0, v)) });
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
        <div className="slider-row">
          <input type="range" min={0} max={max} step={0.1} value={Math.min(length, max)} onChange={(e) => setLength(Number(e.target.value))} aria-label={out ? "Fade-out length" : "Fade-in length"} />
          <NumberField value={length} min={0} max={max} step={0.1} unit="s" label={out ? "Fade-out length in seconds" : "Fade-in length in seconds"} onChange={setLength} />
        </div>
      </div>
      {length > 0 && (
        <div className="field">
          <span>{out ? "Fades down to" : "Starts at"} <span className="muted">· of full volume</span> <Info side="right">{out ? "The song can end at part volume instead of silence, so it keeps playing softly under what comes next." : "The song can start at part volume instead of silence, so it comes in softly under what was playing."} You can also drag the dot on the clip up or down.</Info></span>
          <div className="slider-row">
            <input type="range" min={0} max={95} step={5} value={Math.round(level * 100)} aria-label={out ? "Volume it fades down to" : "Volume it starts at"} onChange={(e) => setLevel(Number(e.target.value) / 100)} />
            <NumberField value={Math.round(level * 100)} min={0} max={95} step={5} digits={0} unit="%" label={out ? "Volume it fades down to, in percent" : "Volume it starts at, in percent"} onChange={(v) => setLevel(v / 100)} />
          </div>
          <div className="presets">
            {[0, 25, 50, 75].map((v) => <button key={v} className={`chip${Math.round(level * 100) === v ? " chip-on" : ""}`} onClick={() => setLevel(v / 100)}>{v === 0 ? "Silent" : `${v}%`}</button>)}
          </div>
        </div>
      )}
      <div className="field">
        <span>Shape <span className="muted">· click one to hear it</span> <Info side="right">How the volume changes during the fade. Even is steady, Smooth is gentle at both ends, Quick changes right away, Late waits and changes at the end.</Info></span>
        <div className="shapes">
          {FADE_SHAPES.map((s) => (
            <button key={s.id} className={`shape${shape === s.id ? " shape-on" : ""}`} title={s.hint} disabled={!length} onClick={() => setShape(s.id)}>
              <ShapeIcon shape={s.id} out={out} level={level} />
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

// Step 3: the cut's length against the limit, the sound, and saving it.
export type CutDriveSave = { kind: "saving"; fraction: number } | { kind: "saved"; name: string; folder: string } | { kind: "error"; message: string } | null;

export function FinishPanel({ project, selected, onDelete, onExport, exporting, onSaveToDrive, driveSave }: { project: Project; selected: Clip | null; onDelete: () => void; onExport: () => void; exporting: boolean; onSaveToDrive?: () => void; driveSave: CutDriveSave }) {
  const { update, commit, checkpoint } = useProject.getState();
  const length = cutLength(project);
  const limit = project.cutLimit ?? DEFAULT_LIMIT; // 0: no limit
  const over = limit ? length - limit : 0;
  return (
    <>
      {selected?.silence && <SilencePanel clip={selected} onDelete={onDelete} />}
      <section className="panel">
        <h3>Length <Info side="right">Competitions and showcases often cap a piece at 3 or 5 minutes. Pick your limit to see how much time you have left, or how much to cut.</Info></h3>
        {limit > 0 && (
          <div className={`length-bar${over > 0 ? " length-over" : ""}`}>
            <span style={{ width: `${Math.min(100, (length / limit) * 100)}%` }} />
          </div>
        )}
        <p className="hint"><strong>{formatTime(length)}</strong>{limit > 0 ? <> of {formatTime(limit)}{over > 0 ? <span className="export-error"> · {formatTime(over)} too long</span> : <span className="muted"> · {formatTime(limit - length)} to spare</span>}</> : <span className="muted"> long</span>}</p>
        <div className="seg" role="group" aria-label="Time limit">
          <span className="seg-label">Limit</span>
          {[180, 300, 0].map((s) => <button key={s} aria-pressed={limit === s} onClick={() => commit((p) => ({ ...p, cutLimit: s }))}>{s ? formatTime(s) : "No limit"}</button>)}
        </div>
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
          <summary>More: the sound of the whole cut (EQ, volume) <Info side="right">EQ changes the sound of the whole cut, like more bass or clearer vocals. Master volume makes all of it louder or softer. Both go into the saved file.</Info></summary>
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
