import { useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { normalizeGainDb } from "../../lib/audio/analysis";
import { engine } from "../../lib/audio/engine";
import { EQ_LABELS, EQ_PRESETS, EQ_RANGE, presetGains } from "../../lib/audio/eq";
import { beatLength, clipDuration, clipEnd, describeCount, snapSongTime, toSongTime } from "../../lib/counts";
import { useProject } from "../../lib/store";
import type { Clip, Project, Source } from "../../lib/types";
import { formatPrecise } from "../../lib/util";

const FADES: { label: string; beats: number }[] = [
  { label: "None", beats: 0 },
  { label: "1 count", beats: 1 },
  { label: "2 counts", beats: 2 },
  { label: "4 counts", beats: 4 },
  { label: "8 counts", beats: 8 },
];

function updateClip(id: string, patch: Partial<Clip> | ((clip: Clip) => Partial<Clip>)) {
  useProject.getState().commit((p) => ({ ...p, clips: p.clips.map((c) => (c.id === id ? { ...c, ...(typeof patch === "function" ? patch(c) : patch) } : c)) }));
}

function updateSource(id: string, patch: Partial<Source>) {
  useProject.getState().commit((p) => ({ ...p, sources: p.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
}

function FadeSelect({ label, value, beat, onChange }: { label: string; value: number; beat: number; onChange: (seconds: number) => void }) {
  const match = FADES.find((f) => Math.abs(f.beats * beat - value) < 0.01);
  return (
    <label className="field">
      <span>{label}</span>
      <select value={match ? match.beats : "custom"} onChange={(e) => onChange(Number(e.target.value) * beat)}>
        {FADES.map((f) => <option key={f.beats} value={f.beats}>{f.label}</option>)}
        {!match && <option value="custom">{value.toFixed(2)} s (dragged)</option>}
      </select>
    </label>
  );
}

// Clip settings: where it starts and ends in the counts, volume, fades, muffle.
function ClipPanel({ project, clip, source, position, onSplit, onDelete }: { project: Project; clip: Clip; source: Source; position: number; onSplit: () => void; onDelete: () => void }) {
  const n = project.countsPerPhrase;
  const beat = beatLength(source);
  const normDb = normalizeGainDb(source.rmsDb, source.peakDb);

  function startOnCount1() {
    const snapped = snapSongTime(source, clip.in, n, true);
    const songIn = snapped < 0 ? snapped + n * beat : snapped;
    updateClip(clip.id, (c) => ({ in: Math.min(songIn, c.out - beat) }));
  }
  function endOnCount1() {
    let snapped = snapSongTime(source, clip.out, n, true);
    if (snapped > source.duration) snapped -= n * beat;
    updateClip(clip.id, (c) => ({ out: Math.max(snapped, c.in + beat) }));
  }

  const inPlayhead = position > clip.start && position < clipEnd(clip);
  return (
    <section className="panel">
      <h3>Clip <span className="muted">· {source.name}</span></h3>
      <dl className="facts">
        <dt>Starts</dt>
        <dd>{describeCount(source, clip.in, n)}</dd>
        <dt>Ends</dt>
        <dd>{describeCount(source, clip.out, n)}</dd>
        <dt>In the song</dt>
        <dd>{formatPrecise(clip.in)} – {formatPrecise(clip.out)}</dd>
        <dt>On the cut</dt>
        <dd>{formatPrecise(clip.start)} – {formatPrecise(clipEnd(clip))}</dd>
      </dl>
      <div className="row">
        <button className="btn btn-sm" onClick={startOnCount1}>Start on a count 1</button>
        <button className="btn btn-sm" onClick={endOnCount1}>End on a count 1</button>
      </div>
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
      <div className="row two">
        <FadeSelect label="Fade in" value={clip.fadeIn} beat={beat} onChange={(s) => updateClip(clip.id, { fadeIn: Math.min(s, clipDuration(clip) - clip.fadeOut) })} />
        <FadeSelect label="Fade out" value={clip.fadeOut} beat={beat} onChange={(s) => updateClip(clip.id, { fadeOut: Math.min(s, clipDuration(clip) - clip.fadeIn) })} />
      </div>
      <div className="row">
        <button className="btn btn-sm" onClick={onSplit} disabled={!inPlayhead} title="Split at the playhead (S)"><Icon name="scissors" size={15} /> Split</button>
        <button className="btn btn-sm btn-danger" onClick={onDelete} title="Delete (⌫)"><Icon name="trash" size={15} /> Delete</button>
      </div>
    </section>
  );
}

// The song's beat grid: its tempo, and where count 1 is.
function SongPanel({ project, clip, source, position }: { project: Project; clip: Clip | null; source: Source; position: number }) {
  const taps = useRef<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);
  const n = project.countsPerPhrase;
  const inClip = clip && position >= clip.start && position < clipEnd(clip);

  function tap() {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 3000), now].slice(-8);
    if (taps.current.length >= 4) {
      const gaps = taps.current.slice(1).map((t, i) => t - taps.current[i]);
      const bpm = Math.round((60000 / (gaps.reduce((a, b) => a + b, 0) / gaps.length)) * 10) / 10;
      setTapBpm(bpm);
    }
  }

  function setCount1Here() {
    if (!clip || !inClip) return;
    updateSource(source.id, { count1: toSongTime(clip, engine.position()) });
  }

  return (
    <section className="panel">
      <h3>Song counts <span className="muted">· {source.name}</span></h3>
      <div className="row bpm-row">
        <label className="field grow">
          <span>Tempo (BPM){source.bpmSource === "detected" ? <span className="muted"> · detected</span> : null}</span>
          <input type="number" min={40} max={240} step={0.1} value={source.bpm} onChange={(e) => Number(e.target.value) >= 40 && updateSource(source.id, { bpm: Number(e.target.value), bpmSource: "manual" })} />
        </label>
        <button className="btn btn-sm" title="Half as fast" onClick={() => updateSource(source.id, { bpm: Math.round(source.bpm * 5) / 10, bpmSource: "manual" })}>÷2</button>
        <button className="btn btn-sm" title="Twice as fast" onClick={() => updateSource(source.id, { bpm: Math.round(source.bpm * 20) / 10, bpmSource: "manual" })}>×2</button>
      </div>
      <div className="row">
        <button className="btn btn-sm" onClick={tap}>Tap tempo</button>
        {tapBpm && <button className="btn btn-sm btn-accent" onClick={() => { updateSource(source.id, { bpm: tapBpm, bpmSource: "manual" }); setTapBpm(null); taps.current = []; }}>Use {tapBpm} BPM</button>}
      </div>
      <p className="hint">Count 1 is at {formatPrecise(source.count1)} in the song. Play the cut, and press the button on a count 1 you hear.</p>
      <div className="row">
        <button className="btn btn-sm btn-accent" disabled={!inClip} onClick={setCount1Here} title={inClip ? "" : "Move the playhead into this clip first"}>Count 1 is here</button>
        <button className="btn btn-sm" title="Nudge count 1 earlier" onClick={() => updateSource(source.id, { count1: source.count1 - 0.01 })}>← 10 ms</button>
        <button className="btn btn-sm" title="Nudge count 1 later" onClick={() => updateSource(source.id, { count1: source.count1 + 0.01 })}>10 ms →</button>
      </div>
      <p className="hint muted">Counting in {n}s. Each long line on the clip is a count 1.</p>
    </section>
  );
}

// The master EQ, volume, and export.
export type CutDriveSave = { kind: "saving"; fraction: number } | { kind: "saved"; name: string; folder: string } | { kind: "error"; message: string } | null;

function MasterPanel({ project, onExport, exporting, onSaveToDrive, driveSave }: { project: Project; onExport: () => void; exporting: boolean; onSaveToDrive?: () => void; driveSave: CutDriveSave }) {
  const { update, commit, checkpoint } = useProject.getState();
  return (
    <section className="panel">
      <h3>Sound</h3>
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
            <input
              type="range"
              min={-EQ_RANGE}
              max={EQ_RANGE}
              step={1}
              value={project.eq.gains[i]}
              aria-label={`${label} Hz`}
              onPointerDown={checkpoint}
              onChange={(e) => {
                const gains = project.eq.gains.map((g, j) => (j === i ? Number(e.target.value) : g));
                update((p) => ({ ...p, eq: { preset: "custom", gains } }));
                engine.setEq(gains);
              }}
            />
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
      <button className="btn btn-primary full" onClick={onExport} disabled={!project.clips.length || exporting}><Icon name="download" size={16} /> {exporting ? "Exporting…" : "Export the cut (WAV)"}</button>
      {onSaveToDrive && (
        driveSave?.kind === "saving"
          ? <p className="muted small">Saving the cut to Drive… {Math.round(driveSave.fraction * 100)}%</p>
          : <button className="btn full" onClick={onSaveToDrive} disabled={!project.clips.length || exporting} title="Saves the finished cut as a WAV in the dance's Drive folder, in “Music cut”"><Icon name="drive" size={16} /> Save the cut to Drive</button>
      )}
      {driveSave?.kind === "saved" && <p className="muted small">Saved “{driveSave.name}” to {driveSave.folder}.</p>}
      {driveSave?.kind === "error" && <p className="small export-error">Couldn't save to Drive: {driveSave.message}</p>}
    </section>
  );
}

export function Inspector(props: { project: Project; selected: Clip | null; position: number; onSplit: () => void; onDelete: () => void; onExport: () => void; exporting: boolean; onSaveToDrive?: () => void; driveSave: CutDriveSave }) {
  const { project, selected, position } = props;
  const source = selected ? project.sources.find((s) => s.id === selected.sourceId) ?? null : null;
  return (
    <aside className="inspector">
      {selected && source ? (
        <>
          <ClipPanel project={project} clip={selected} source={source} position={position} onSplit={props.onSplit} onDelete={props.onDelete} />
          <SongPanel project={project} clip={selected} source={source} position={position} />
        </>
      ) : (
        <section className="panel">
          <h3>Clip</h3>
          <p className="hint muted">{project.clips.length ? "Click a clip to edit it." : "Drag a song from the top onto a track to start the cut."}</p>
        </section>
      )}
      <MasterPanel project={project} onExport={props.onExport} exporting={props.exporting} onSaveToDrive={props.onSaveToDrive} driveSave={props.driveSave} />
    </aside>
  );
}
