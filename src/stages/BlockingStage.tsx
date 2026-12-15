import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Transport, usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { PALETTE, arrangeRows, clampToStage, dancerLabels, nextColor, phaseAt, shownAt, timeFormations, transitionTooLong } from "../lib/blocking";
import { timelineDuration } from "../lib/counts";
import { buildScript, momentLabel, snapToCount, songMomentAt } from "../lib/script";
import { useProject } from "../lib/store";
import type { Dancer, Formation, Project, Spot } from "../lib/types";
import { formatTime, uid } from "../lib/util";
import { DancersPanel } from "./blocking/DancersPanel";
import { FormationBar } from "./blocking/FormationBar";
import { StageView } from "./blocking/StageView";

// Stage 5: blocking. Formations are set at moments in the music (snapped to a count 1 or any count), and dancers move
// into each one over a number of counts just before it. Between formations they move in straight lines for now.

const TRANSITIONS = [2, 4, 8, 16];
const SPEEDS = [0.5, 0.75, 1];

function useEngineRate() {
  const [, bump] = useState(0);
  useEffect(() => {
    const unsubscribe = engine.subscribe(() => bump((n) => n + 1));
    return () => { unsubscribe(); };
  }, []);
  return { rate: engine.rate, preparing: engine.preparing };
}

const updateFormation = (p: Project, id: string, change: (f: Formation) => Formation) => ({ ...p, formations: p.formations.map((f) => (f.id === id ? change(f) : f)) });

export default function BlockingStage({ onNext, onEditCut }: { onNext: () => void; onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const { position, playing } = usePlayhead();
  const { rate, preparing } = useEngineRate();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [snapStep, setSnapStep] = useState(0.5);
  const [onCountOne, setOnCountOne] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const latest = useRef(project);
  latest.current = project;
  const duration = timelineDuration(project);
  const n = project.countsPerPhrase;

  useEffect(() => {
    project.sources.forEach((s) => void engine.load(s));
    return () => engine.setRate(latest.current, 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const labels = useMemo(() => dancerLabels(project.dancers), [project.dancers]);
  const { timed, outside } = useMemo(() => timeFormations(project), [project]);
  const phase = phaseAt(project, timed, position);
  const shown = shownAt(project.dancers, timed, phase);
  const holding = phase.kind === "hold" ? timed[phase.index] : null;
  const target = phase.kind === "move" ? timed[phase.to] : holding;
  const targetIndex = phase.kind === "move" ? phase.to : phase.kind === "hold" ? phase.index : -1;
  const editable = !playing && !!holding;
  const onstage = new Set(project.dancers.filter((d) => shown.get(d.id)?.onstage).map((d) => d.id));

  const seek = useCallback((time: number) => engine.seek(latest.current, time), []);
  const goTo = useCallback((index: number) => {
    const t = timeFormations(latest.current).timed[index];
    if (t) engine.seek(latest.current, t.time);
  }, []);

  // Make sure there's a formation to edit at the playhead: if dancers are standing in one, that one; otherwise add one.
  function addFormation() {
    const time = snapToCount(blocks, engine.position(), onCountOne);
    const existing = timed.findIndex((t) => Math.abs(t.time - time) < 0.05);
    if (existing >= 0) return goTo(existing);
    const moment = songMomentAt(project, time + 1e-3);
    if (!moment) return;
    const here = shownAt(project.dancers, timed, phaseAt(project, timed, time));
    let spots: Record<string, Spot> = {};
    here.forEach((s, id) => { if (s.onstage) spots[id] = { x: Math.round(s.x * 100) / 100, y: Math.round(s.y * 100) / 100 }; });
    if (!timed.length) spots = arrangeRows(project.dancers.map((d) => d.id));
    const formation: Formation = { id: uid("f_"), name: `Formation ${project.formations.length + 1}`, ...moment, transition: timed.length ? 8 : null, spots };
    commit((p) => ({ ...p, formations: [...p.formations, formation] }));
    engine.seek(project, time);
  }

  function addDancers(names: string[]) {
    const added: Dancer[] = [];
    for (const name of names) added.push({ id: uid("d_"), name, color: nextColor([...project.dancers, ...added]) });
    commit((p) => {
      let next: Project = { ...p, dancers: [...p.dancers, ...added] };
      // Dancers added while a formation is on stage join it in free spots.
      if (holding) {
        const taken = Object.values(holding.formation.spots);
        const spots = arrangeRows(added.map((d) => d.id), taken);
        next = updateFormation(next, holding.formation.id, (f) => ({ ...f, spots: { ...f.spots, ...spots } }));
      }
      return next;
    });
  }

  const setSpots = useCallback((change: Record<string, Spot | null>) => {
    if (!holding) return;
    commit((p) => updateFormation(p, holding.formation.id, (f) => {
      const spots = { ...f.spots };
      for (const [id, spot] of Object.entries(change)) {
        if (spot) spots[id] = { ...spot, color: spot.color ?? f.spots[id]?.color };
        else delete spots[id];
      }
      return { ...f, spots };
    }));
  }, [holding, commit]);

  function bringOn(ids: string[]) {
    if (!holding) return;
    const off = ids.filter((id) => !holding.formation.spots[id]);
    setSpots(arrangeRows(off, Object.values(holding.formation.spots)));
  }

  function colorSelected(color: string | undefined) {
    if (!holding) return;
    commit((p) => updateFormation(p, holding.formation.id, (f) => {
      const spots = { ...f.spots };
      for (const id of selected) if (spots[id]) spots[id] = { ...spots[id], color };
      return { ...f, spots };
    }));
  }

  // Keys: arrows nudge the selected dancers, Delete takes them offstage, [ and ] jump between formations.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select")) return;
      const step = e.shiftKey ? 0.1 : 0.5;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (arrows[e.key] && editable && selected.size) {
        e.preventDefault();
        const [dx, dy] = arrows[e.key];
        const change: Record<string, Spot> = {};
        for (const id of selected) {
          const s = holding!.formation.spots[id];
          if (s) change[id] = clampToStage({ ...s, x: Math.round((s.x + dx) * 100) / 100, y: Math.round((s.y + dy) * 100) / 100 });
        }
        setSpots(change);
      } else if ((e.key === "Delete" || e.key === "Backspace") && editable && selected.size) {
        e.preventDefault();
        setSpots(Object.fromEntries([...selected].map((id) => [id, null])));
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(onstage));
      } else if (e.key === "Escape") setSelected(new Set());
      else if (e.key === "[" || e.key === "]") {
        const times = timed.map((t) => t.time);
        const now = engine.position();
        const index = e.key === "]" ? times.findIndex((t) => t > now + 0.05) : times.map((t, i) => [t, i] as const).filter(([t]) => t < now - 0.05).pop()?.[1] ?? -1;
        if (index >= 0) goTo(index);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!project.clips.length) {
    return (
      <main className="stage empty-stage">
        <h1>Blocking</h1>
        <p className="muted">Formations are set to the counts of your music cut. Put some music on the timeline first.</p>
        <button className="btn btn-primary" onClick={onEditCut}>Go to the music cut</button>
      </main>
    );
  }

  const targetTooLong = targetIndex > 0 && transitionTooLong(project, timed, targetIndex);
  const selectedOn = [...selected].filter((id) => holding?.formation.spots[id]);
  const selectedOff = [...selected].filter((id) => holding && !holding.formation.spots[id]);

  return (
    <main className="stage blocking-stage">
      <div className="toolbar">
        <button className="btn btn-sm btn-primary" onClick={addFormation} disabled={playing} title="Add a formation at the playhead">
          <Icon name="plus" size={15} /> Formation at playhead
        </button>
        <div className="seg" role="group" aria-label="New formations snap to">
          <span className="seg-label">Snap to</span>
          <button aria-pressed={onCountOne} onClick={() => setOnCountOne(true)}>count 1</button>
          <button aria-pressed={!onCountOne} onClick={() => setOnCountOne(false)}>any count</button>
        </div>
        <div className="seg" role="group" aria-label="Grid">
          <span className="seg-label">Grid</span>
          {[[1, "1"], [0.5, "½"], [0, "off"]].map(([v, l]) => (
            <button key={l} aria-pressed={snapStep === v} onClick={() => setSnapStep(v as number)}>{l}</button>
          ))}
        </div>
        <button className={`toggle${showNames ? " toggle-on" : ""}`} aria-pressed={showNames} onClick={() => setShowNames(!showNames)}>Names</button>
        <span className="toolbar-hint small muted">Drag dancers · shift-click or drag a box to pick several · arrows nudge · drag to the wings to take offstage · [ ] jump between formations</span>
      </div>

      <div className="blocking-body">
        <DancersPanel
          dancers={project.dancers}
          labels={labels}
          onstage={onstage}
          selected={selected}
          onSelect={(ids, additive) => setSelected(additive ? new Set([...selected, ...ids]) : ids)}
          onAdd={addDancers}
          onRename={(id, name) => commit((p) => ({ ...p, dancers: p.dancers.map((d) => (d.id === id ? { ...d, name } : d)) }))}
          onColor={(id, color) => commit((p) => ({ ...p, dancers: p.dancers.map((d) => (d.id === id ? { ...d, color } : d)) }))}
          onRemove={(id) => commit((p) => ({
            ...p,
            dancers: p.dancers.filter((d) => d.id !== id),
            formations: p.formations.map((f) => {
              const spots = { ...f.spots };
              delete spots[id];
              return { ...f, spots };
            }),
          }))}
        />

        <div className="stage-wrap">
          <StageView dancers={project.dancers} labels={labels} shown={shown} editable={editable} selected={selected} snapStep={snapStep} showNames={showNames} onSelect={setSelected} onDrop={setSpots} />
          {!project.dancers.length && <p className="stage-hint">Add your dancers on the left to get started.</p>}
          {!!project.dancers.length && !timed.length && <p className="stage-hint">Move the playhead to where the first formation starts and press <strong>Formation at playhead</strong>.</p>}
          {phase.kind === "move" && !playing && <p className="stage-hint">Dancers are moving here. Go to a formation (◆ below) to move them.</p>}
        </div>

        <aside className="formation-panel" aria-label="Formation">
          {target ? (
            <>
              <header className="panel-head">
                <h3>{phase.kind === "move" ? "Moving into" : "Formation"}</h3>
                <span className="muted small">{targetIndex + 1} of {timed.length}</span>
              </header>
              <input
                className="formation-name"
                key={target.formation.id + target.formation.name}
                defaultValue={target.formation.name}
                aria-label="Formation name"
                onBlur={(e) => e.target.value.trim() && e.target.value !== target.formation.name && commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, name: e.target.value.trim() })))}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
              <dl className="formation-facts">
                <dt>Set on</dt>
                <dd>
                  <button className="link" onClick={() => seek(target.time)}>{momentLabel(blocks, n, target.time)}</button>
                  <span className="muted small"> ({formatTime(target.time)})</span>
                </dd>
                <dt>Dancers</dt>
                <dd>{Object.keys(target.formation.spots).length} on stage</dd>
              </dl>
              {!playing && Math.abs(position - target.time) > 0.05 && (
                <button className="btn btn-sm" onClick={() => {
                  const time = snapToCount(blocks, position, onCountOne);
                  const moment = songMomentAt(project, time + 1e-3);
                  if (moment) commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, ...moment })));
                }}>Move it to the playhead</button>
              )}

              {targetIndex > 0 && (
                <section className="panel-section">
                  <h4>Transition into it</h4>
                  <div className="seg" role="group" aria-label="Transition length in counts">
                    {TRANSITIONS.map((c) => (
                      <button key={c} aria-pressed={target.formation.transition === c} onClick={() => commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: c })))}>{c}</button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={64}
                      aria-label="Counts"
                      className="counts-input"
                      value={target.formation.transition ?? ""}
                      placeholder="–"
                      onChange={(e) => {
                        const v = Math.round(Number(e.target.value));
                        if (v >= 1 && v <= 64) commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: v })));
                      }}
                    />
                    <button aria-pressed={target.formation.transition === null} onClick={() => commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: null })))}>untimed</button>
                  </div>
                  <p className="muted small">
                    {target.formation.transition === null
                      ? "Not timed yet: dancers spread the move over the whole time since the last formation."
                      : `Dancers move over the ${target.formation.transition} counts before it's set.`}
                  </p>
                  {targetTooLong && <p className="hint error-text">That's more counts than there are since the last formation, so the move starts as soon as that one is set.</p>}
                </section>
              )}

              {holding && selected.size > 0 && (
                <section className="panel-section">
                  <h4>{selected.size} selected</h4>
                  {selectedOn.length > 0 && (
                    <>
                      <p className="muted small">Color in this formation only</p>
                      <div className="palette inline">
                        {PALETTE.map((c) => <button key={c} className="swatch-sm" style={{ background: c }} aria-label={c} onClick={() => colorSelected(c)} />)}
                        <button className="btn btn-sm btn-ghost" onClick={() => colorSelected(undefined)}>Their own</button>
                      </div>
                      <button className="btn btn-sm" onClick={() => setSpots(Object.fromEntries(selectedOn.map((id) => [id, null])))}>Take offstage</button>
                    </>
                  )}
                  {selectedOff.length > 0 && <button className="btn btn-sm" onClick={() => bringOn(selectedOff)}>Bring {selectedOff.length} on stage</button>}
                </section>
              )}

              <button className="btn btn-sm btn-ghost btn-danger delete-formation" onClick={() => commit((p) => ({ ...p, formations: p.formations.filter((f) => f.id !== target.formation.id) }))}>
                <Icon name="trash" size={14} /> Delete formation
              </button>
            </>
          ) : (
            <p className="muted small">No formations yet. Each formation is set on a count, and dancers move into it over the counts before.</p>
          )}
          {outside.length > 0 && <p className="muted small outside-formations">{outside.length} formation{outside.length > 1 ? "s are" : " is"} on music that's no longer in the cut: {outside.map((f) => f.name).join(", ")}.</p>}
        </aside>
      </div>

      <FormationBar project={project} blocks={blocks} timed={timed} current={target?.formation.id ?? null} position={position} duration={duration} onSeek={seek} onPick={goTo} />

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={seek}>
          <span className="moment muted small">{momentLabel(blocks, n, position)}</span>
          <div className="seg speed" role="group" aria-label="Speed">
            <span className="seg-label">{preparing ? "Preparing…" : "Speed"}</span>
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={rate === s} disabled={preparing} onClick={() => engine.setRate(project, s)}>{s === 1 ? "1×" : `${s}`}</button>
            ))}
          </div>
        </Transport>
        <button className="btn btn-primary" onClick={onNext}>Rehearsal <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}
