import { useCallback, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { Info } from "../../components/Info";
import { NumberField } from "../../components/NumberField";
import { engine } from "../../lib/audio/engine";
import { activeClipAt, clipEnd, numberTicks, timelineTicks, toSongTime, type Tick } from "../../lib/counts";
import { useProject } from "../../lib/store";
import type { Clip, CountsPerPhrase, Project, Source } from "../../lib/types";
import { SPEEDS, speedLabel } from "../../lib/util";

// Step 3: the counts. Groovy finds each song's beat on upload; here the choreographer can play the cut with the
// counts on screen, fix them, or tap them in by hand.

function updateSource(id: string, patch: Partial<Source>, live = false) {
  const { commit, update } = useProject.getState();
  (live ? update : commit)((p) => ({ ...p, sources: p.sources.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));
}

// The count heard at a moment, from the ticks of the whole cut.
export function countAtTime(ticks: Tick[], time: number) {
  let lo = 0;
  let hi = ticks.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ticks[mid].time <= time + 0.03) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found >= 0 ? ticks[found] : null;
}

// The big count on screen while the cut plays.
export function CountDisplay({ project, position }: { project: Project; position: number }) {
  const ticks = useMemo(() => numberTicks(timelineTicks(project, 0, Math.max(0, ...project.clips.map(clipEnd)))), [project]);
  const tick = countAtTime(ticks, position);
  const clip = activeClipAt(project, position);
  const silent = !clip;
  const intro = !silent && (!tick || tick.clipId !== clip.id || tick.eight <= 0);
  return (
    <div className="count-display" aria-live="off">
      {silent ? <span className="count-quiet">Silence</span> : intro ? <span className="count-quiet">Intro, not counted</span> : (
        <>
          <span className="count-big">{tick!.count}</span>
          <span className="count-eight">{project.countsPerPhrase}-count {tick!.number}</span>
        </>
      )}
    </div>
  );
}

// Tapping the counts in: the first tap is the 1 of the first 8-count, and every tap after it is the next count. The
// tempo is the straight line that best fits the taps, so each tap after the first few only fine-tunes it.
export interface Tapping {
  clipId: string;
  sourceId: string;
  taps: number[]; // song seconds
  before: Pick<Source, "bpm" | "count1" | "bpmSource">;
}

function fit(taps: number[]) {
  if (taps.length < 2) return null;
  // Allow for a missed tap: number each tap by how many beats it is after the first.
  const gaps = taps.slice(1).map((t, i) => t - taps[i]).sort((a, b) => a - b);
  const period = gaps[Math.floor(gaps.length / 2)];
  if (!(period > 0.2 && period < 1.6)) return null;
  const xs = taps.map((t) => Math.round((t - taps[0]) / period));
  const n = taps.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = taps.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (xs[i] - mx) * (taps[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  if (!den) return null;
  const slope = num / den;
  const bpm = 60 / slope;
  if (bpm < 40 || bpm > 240) return null;
  return { bpm: Math.round(bpm * 10) / 10, count1: my - slope * mx };
}

export function useTapping() {
  const [tapping, setTapping] = useState<Tapping | null>(null);
  const ref = useRef<Tapping | null>(null);
  const set = (next: Tapping | null) => {
    ref.current = next;
    setTapping(next);
  };

  const start = useCallback((project: Project, clip: Clip) => {
    const source = project.sources.find((s) => s.id === clip.sourceId);
    if (!source) return;
    useProject.getState().checkpoint();
    set({ clipId: clip.id, sourceId: source.id, taps: [], before: { bpm: source.bpm, count1: source.count1, bpmSource: source.bpmSource } });
    engine.play(project, clip.start, clipEnd(clip));
  }, []);

  const tap = useCallback(() => {
    const t = ref.current;
    const project = useProject.getState().project;
    const clip = project?.clips.find((c) => c.id === t?.clipId);
    if (!t || !clip || !engine.playing) return;
    // What the dancer heard was played a moment ago.
    const songTime = toSongTime(clip, engine.position() - engine.latency());
    const taps = [...t.taps, songTime];
    set({ ...t, taps });
    const result = fit(taps);
    if (taps.length === 1) updateSource(t.sourceId, { count1: songTime, bpmSource: "tapped" }, true);
    else if (result) updateSource(t.sourceId, { ...result, bpmSource: "tapped" }, true);
  }, []);

  const startOver = useCallback(() => {
    const t = ref.current;
    const project = useProject.getState().project;
    const clip = project?.clips.find((c) => c.id === t?.clipId);
    if (!t || !project || !clip) return;
    updateSource(t.sourceId, t.before, true);
    set({ ...t, taps: [] });
    engine.play(useProject.getState().project!, clip.start, clipEnd(clip));
  }, []);

  const stop = useCallback(() => {
    if (engine.playing) engine.pause();
    set(null);
  }, []);

  return { tapping, start, tap, startOver, stop };
}

// The song whose counts the panel shows: while the cut plays, the clip that started most recently (a new clip coming in
// takes over, even over one still playing); when stopped, the clicked one, else the one at the playhead.
export function CountsPanel({ project, clip, position, playing, rate, tapper }: { project: Project; clip: Clip | null; position: number; playing: boolean; rate: number; tapper: ReturnType<typeof useTapping> }) {
  const { tapping } = tapper;
  const songClips = project.clips.filter((c) => !c.silence).sort((a, b) => a.start - b.start);
  const atPlayhead = activeClipAt(project, position);
  const chosen = (playing ? atPlayhead : null) ?? (clip && !clip.silence ? clip : null) ?? atPlayhead ?? songClips[0] ?? null;
  const source = chosen ? project.sources.find((s) => s.id === chosen.sourceId) ?? null : null;
  const { commit } = useProject.getState();

  if (tapping) {
    const tapSource = project.sources.find((s) => s.id === tapping.sourceId);
    return (
      <>
        <section className="panel"><CountDisplay project={project} position={position} /></section>
        <section className="panel tap-panel">
          <h3>Tap the counts <span className="muted">· {tapSource?.name}</span></h3>
          <p className="hint">Press the <kbd>space bar</kbd> on every count: the first press is the 1, then 2, 3, 4… After a few presses Groovy knows the tempo and fills in the counts ahead.</p>
          <button className="tap-button" onPointerDown={(e) => { e.preventDefault(); tapper.tap(); }}>Tap</button>
          <p className="hint muted">{tapping.taps.length ? `${tapping.taps.length} tap${tapping.taps.length > 1 ? "s" : ""} · ${tapSource?.bpm} BPM` : "Waiting for the first count 1…"}</p>
          <div className="row">
            <button className="btn btn-sm" onClick={tapper.startOver}><Icon name="undo" size={14} /> Start over</button>
            <button className="btn btn-sm btn-primary" onClick={tapper.stop}>Done</button>
          </div>
        </section>
      </>
    );
  }

  const n = project.countsPerPhrase;
  const inClip = chosen && activeClipAt(project, position)?.id === chosen.id;
  return (
    <>
      <section className="panel"><CountDisplay project={project} position={position} /></section>
      <section className="panel">
        <h3>Check the counts</h3>
        <p className="hint muted">Play the cut and count along with the big number. The long lines on the timeline are the 1s.</p>
        <div className="row">
          <button className="btn btn-sm" onClick={() => engine.play(project, 0)}><Icon name="play" size={14} /> Play from the start</button>
        </div>
        <div className="seg speed" role="group" aria-label="Speed">
          <span className="seg-label">Speed</span>
          {SPEEDS.map((s) => <button key={s} aria-pressed={rate === s} onClick={() => engine.setRate(project, s)}>{speedLabel(s)}</button>)}
        </div>
        <div className="row" style={{ alignItems: "center" }}>
          <div className="seg" role="group" aria-label="Count in">
            <span className="seg-label">Count in</span>
            {([8, 6, 4] as CountsPerPhrase[]).map((c) => <button key={c} aria-pressed={n === c} onClick={() => commit((p) => ({ ...p, countsPerPhrase: c }))}>{c}s</button>)}
          </div>
          <Info side="right">How the counts are grouped. Most dance music is counted in 8s; pick 6s for a waltz feel or 4s for short phrases. Notes and Blocking use this too.</Info>
        </div>
      </section>
      {chosen && source && (
        <section className="panel">
          <h3>{source.name} <span className="muted">· {source.bpm} BPM{source.bpmSource === "tapped" ? ", tapped" : source.bpmSource === "detected" ? ", found by Groovy" : ""}</span></h3>
          {songClips.length > 1 && <p className="hint muted">Each song has its own counts. While the cut plays, this follows the song that came in last; when it’s stopped, click a song to fix that one.</p>}
          <button className="btn btn-accent" onClick={() => tapper.start(project, chosen)}>Tap them myself</button>
          <p className="hint muted">Or fix them while it plays:</p>
          <div className="row">
            <button className="btn btn-sm" disabled={!inClip} title={inClip ? "Makes the moment playing now a count 1" : "Play this song first"} onClick={() => updateSource(source.id, { count1: toSongTime(chosen, engine.position() - engine.latency()) })}>Tap 1 here</button>
            <Info side="right">While this song plays, press it right on a 1 you hear. That moment becomes a count 1 and the tempo stays the same. Handy when the counts are a beat or two off.</Info>
          </div>
          <h4 className="panel-sub">Tempo <Info side="right">If the big number goes by twice as fast as you'd count, press Counts too fast. If it's half as fast, press Counts too slow. Or type the BPM.</Info></h4>
          <div className="row wrap">
            <NumberField value={source.bpm} min={40} max={240} step={0.1} unit="BPM" label="Tempo in beats per minute" onChange={(bpm) => updateSource(source.id, { bpm: Math.round(bpm * 10) / 10, bpmSource: "manual" })} />
            <button className="btn btn-sm" title="The counts go by twice as fast as the music: halve the tempo" onClick={() => updateSource(source.id, { bpm: Math.round(source.bpm * 5) / 10, bpmSource: "manual" })}>Counts too fast</button>
            <button className="btn btn-sm" title="The counts go by half as fast as the music: double the tempo" onClick={() => updateSource(source.id, { bpm: Math.round(source.bpm * 20) / 10, bpmSource: "manual" })}>Counts too slow</button>
          </div>
          <h4 className="panel-sub">Timing <Info side="right">If each 1 lands a little before or after the beat you hear, move all of this song's counts a tiny bit at a time until they line up.</Info></h4>
          <div className="row">
            <span className="nudge-pair">
              <button className="btn btn-sm" title="Move every count 0.02 seconds earlier" onClick={() => updateSource(source.id, { count1: source.count1 - 0.02 })}>Counts earlier (−0.02 s)</button>
              <button className="btn btn-sm" title="Move every count 0.02 seconds later" onClick={() => updateSource(source.id, { count1: source.count1 + 0.02 })}>Counts later (+0.02 s)</button>
            </span>
          </div>
        </section>
      )}
    </>
  );
}
