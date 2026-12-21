import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { AskGroovy, WHAT_IT_SEES } from "../components/AskGroovy";

const BLOCKING_PROMPTS = ["Good place to change formation?", "Formation ideas for this part", "Spotlight a small group or a soloist here?", "Use more of the stage (depth, diagonals, levels)"];
import { Transport, usePlayhead } from "../components/Transport";
import { engine } from "../lib/audio/engine";
import { PALETTE, arrangeRows, clampSpot, dancerLabels, isOnstage, moveStart, nextColor, onstageCount, phaseAt, shiftByCounts, shownAt, stageSizeOf, timeFormations, transitionTooLong, type Phase, type StageSize, type TimedFormation } from "../lib/blocking";
import type { Plan } from "../lib/paths";
import { leastWalking, legPath, walking } from "../lib/paths";
import { timelineDuration } from "../lib/counts";
import { buildScript, momentLabel, snapToCount, songMomentAt } from "../lib/script";
import { partSpans, pulsesAt, rippleHits, tintsAt } from "../lib/parts";
import { useProject } from "../lib/store";
import type { Dancer, Formation, Project, Spot } from "../lib/types";
import { formatTime, relativeDate, uid, SPEEDS, speedLabel } from "../lib/util";
import { canEdit, lastEditOf, useSync } from "../lib/cloud";
import { useMyDancer } from "../lib/me";
import { DancersPanel } from "./blocking/DancersPanel";
import { FormationBar } from "./blocking/FormationBar";
import { FormationVersions } from "./blocking/FormationVersions";
import { StageView, type StageViewProps } from "./blocking/StageView";
import { StageSizeControl } from "./blocking/StageSizeControl";
import { usePlans } from "./blocking/usePlans";
import { useSteppedPlayhead } from "./blocking/useSteppedPlayhead";
import "./blocking/blocking.css";
import { MOMENTS_INFO, useMusicIdeas, useMusicMap } from "../components/Moments";
import { formationSpots } from "../lib/musicMap";

// Stage 5: blocking. Formations are set at moments in the music (snapped to a count 1 or any count), and dancers move
// into each one over a number of counts just before it, and glide there along their planned paths while the music
// plays (or while scrubbing). With no formations yet, dragging a dancer onto the stage starts Formation 1.

const TRANSITIONS = [2, 4, 8, 16];

function useEngineRate() {
  const [, bump] = useState(0);
  useEffect(() => {
    const unsubscribe = engine.subscribe(() => bump((n) => n + 1));
    return () => { unsubscribe(); };
  }, []);
  return { rate: engine.rate, preparing: engine.preparing };
}

const phaseKey = (phase: Phase) => (phase.kind === "move" ? `m${phase.to}` : phase.kind === "hold" ? `h${phase.index}` : "n");

const updateFormation = (p: Project, id: string, change: (f: Formation) => Formation) => ({ ...p, formations: p.formations.map((f) => (f.id === id ? change(f) : f)) });

export default function BlockingStage({ onNext, onEditCut }: { onNext: () => void; onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const { rate, preparing } = useEngineRate();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [snapStep, setSnapStep] = useState(0.5);
  const [onCountOne, setOnCountOne] = useState(true);
  const [showNames, setShowNames] = useState(true);
  const [planned, setPlanned] = useState(true);
  const [showPaths, setShowPaths] = useState(true);
  const [walkNote, setWalkNote] = useState<string | null>(null);
  const [customCounts, setCustomCounts] = useState<string | null>(null); // the Custom: counts field while typing
  const latest = useRef(project);
  latest.current = project;
  const duration = timelineDuration(project);
  const n = project.countsPerPhrase;

  useEffect(() => {
    project.sources.forEach((s) => void engine.load(s));
    return () => engine.setRate(latest.current, 1);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const ideasOn = useMusicIdeas((s) => s.on);
  const musicMap = useMusicMap(project, ideasOn);
  const spots = useMemo(() => (musicMap ? formationSpots(musicMap) : undefined), [musicMap]);
  const labels = useMemo(() => dancerLabels(project.dancers), [project.dancers]);
  const { timed, outside } = useMemo(() => timeFormations(project), [project]);
  const size = useMemo(() => stageSizeOf(project.stageSize), [project.stageSize]);
  // This page only re-renders when the playhead moves into a different formation or transition (or on a pause or
  // seek); the stage, the formation bar and the count label follow it every frame on their own.
  const { position, playing } = useSteppedPlayhead((t) => phaseKey(phaseAt(project, timed, t)));
  const plans = usePlans(project, timed, planned);
  const warned = useMemo(() => new Set([...plans].filter(([, plan]) => plan.warnings.length).map(([i]) => i)), [plans]);
  const phase = phaseAt(project, timed, position);
  const shown = shownAt(project.dancers, timed, phase, plans, size);
  const holding = phase.kind === "hold" ? timed[phase.index] : null;
  const target = phase.kind === "move" ? timed[phase.to] : holding;
  const targetIndex = phase.kind === "move" ? phase.to : phase.kind === "hold" ? phase.index : -1;
  // Dancers, viewers and assistants look at the blocking but can't change it (assistants suggest changes as notes).
  const canChange = !project.share || canEdit(project.share.role);
  // With no formations yet, the stage is still editable: the first dancer dragged on starts Formation 1.
  const noFormations = !timed.length;
  const editable = canChange && !playing && (!!holding || noFormations);
  // A dancer sees the blocking from their side: themselves picked out, everyone else grayed (they can turn it off).
  const [myDancer] = useMyDancer();
  const [highlightMe, setHighlightMe] = useState(true);
  const focusMe = myDancer && highlightMe ? myDancer : null;
  const plan = targetIndex > 0 ? plans.get(targetIndex) : undefined;
  const pathsShown = showPaths && plan
    ? [...plan.legs].filter(([, leg]) => Math.hypot(leg.to.x - leg.from.x, leg.to.y - leg.from.y) > 0.05).map(([id, leg]) => ({
        id,
        d: legPath(leg, size.depth),
        color: target!.formation.spots[id]?.color ?? project.dancers.find((d) => d.id === id)?.color ?? "#fff",
        warn: plan.warnings.some((w) => (w.kind === "close" ? w.ids.includes(id) : w.id === id)),
      }))
    : [];
  const flagged = new Set(plan?.warnings.flatMap((w) => (w.kind === "close" ? w.ids : [w.id])) ?? []);
  const nameOf = (id: string) => project.dancers.find((d) => d.id === id)?.name.split(/\s+/)[0] ?? "?";
  const onstage = new Set(project.dancers.filter((d) => shown.get(d.id)?.onstage).map((d) => d.id));

  const seek = useCallback((time: number) => engine.seek(latest.current, time), []);
  const goTo = useCallback((index: number) => {
    const t = timeFormations(latest.current).timed[index];
    if (t) engine.seek(latest.current, t.time);
  }, []);

  // Jump to the next formation after the playhead, or the last one before it.
  function jump(direction: 1 | -1) {
    const times = timed.map((t) => t.time);
    const now = engine.position();
    const index = direction > 0 ? times.findIndex((t) => t > now + 0.05) : times.map((t, i) => [t, i] as const).filter(([t]) => t < now - 0.05).pop()?.[1] ?? -1;
    if (index >= 0) goTo(index);
  }

  // Make sure there's a formation to edit at the playhead: if dancers are standing in one, that one; otherwise add one.
  // Pressed while the music plays, it pauses first, so the new formation can be set up.
  function addFormation() {
    if (engine.playing) engine.pause();
    const time = snapToCount(blocks, engine.position(), onCountOne);
    const existing = timed.findIndex((t) => Math.abs(t.time - time) < 0.05);
    if (existing >= 0) return goTo(existing);
    const moment = songMomentAt(project, time + 1e-3);
    if (!moment) return;
    const herePhase = phaseAt(project, timed, time);
    const here = shownAt(project.dancers, timed, herePhase, plans, size);
    const held = herePhase.kind === "hold" ? timed[herePhase.index].formation.spots : {};
    let spots: Record<string, Spot> = {};
    // Everyone stays where they are, including dancers waiting at a chosen spot in the wings.
    here.forEach((s, id) => { if (s.onstage || held[id]) spots[id] = { x: Math.round(s.x * 100) / 100, y: Math.round(s.y * 100) / 100 }; });
    if (!timed.length) spots = arrangeRows(project.dancers.map((d) => d.id), [], size);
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
        const spots = arrangeRows(added.map((d) => d.id), taken, size);
        next = updateFormation(next, holding.formation.id, (f) => ({ ...f, spots: { ...f.spots, ...spots } }));
      }
      return next;
    });
  }

  // Change spots in the formation on stage. With no formations yet, this starts Formation 1, set on the cut's first
  // count 1 (it then shows from the very start of the music, until the next formation).
  const setSpots = useCallback((change: Record<string, Spot | null>) => {
    if (!holding) {
      if (!noFormations) return;
      const time = snapToCount(blocks, 0, true);
      commit((p) => {
        const moment = songMomentAt(p, time + 1e-3);
        if (!moment) return p;
        const spots: Record<string, Spot> = {};
        for (const [id, spot] of Object.entries(change)) if (spot) spots[id] = spot;
        const formation: Formation = { id: uid("f_"), name: `Formation ${p.formations.length + 1}`, ...moment, transition: null, spots };
        return { ...p, formations: [...p.formations, formation] };
      });
      return;
    }
    commit((p) => updateFormation(p, holding.formation.id, (f) => {
      const spots = { ...f.spots };
      for (const [id, spot] of Object.entries(change)) {
        if (spot) spots[id] = { ...spot, color: spot.color ?? f.spots[id]?.color };
        else delete spots[id];
      }
      return { ...f, spots };
    }));
  }, [holding, noFormations, blocks, commit]);

  function bringOn(ids: string[]) {
    if (!holding) return setSpots(arrangeRows(ids, [], size));
    const off = ids.filter((id) => !holding.formation.spots[id] || !isOnstage(holding.formation.spots[id], size));
    setSpots(arrangeRows(off, Object.values(holding.formation.spots), size));
  }

  // Move a formation a count earlier or later, keeping the playhead on it.
  function shiftFormation(id: string, counts: number) {
    commit((p) => updateFormation(p, id, (f) => shiftByCounts(p, f, counts)));
    const now = useProject.getState().project;
    const t = now && timeFormations(now).timed.find((x) => x.formation.id === id);
    if (now && t) engine.seek(now, t.time);
  }

  function colorSelected(color: string | undefined) {
    if (!holding) return;
    commit((p) => updateFormation(p, holding.formation.id, (f) => {
      const spots = { ...f.spots };
      for (const id of selected) if (spots[id]) spots[id] = { ...spots[id], color };
      return { ...f, spots };
    }));
  }

  // Keys: arrows nudge the selected dancers (a grid square, or a tenth with shift), Delete takes them offstage, [ and ]
  // jump between formations. The Shortcuts list in the toolbar shows them all.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select")) return;
      const step = e.shiftKey ? 0.1 : snapStep > 0 ? snapStep : 0.5;
      const arrows: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        engine.toggle(latest.current);
      } else if (arrows[e.key] && editable && holding && selected.size) {
        e.preventDefault();
        const [dx, dy] = arrows[e.key];
        const change: Record<string, Spot> = {};
        for (const id of selected) {
          const s = holding!.formation.spots[id];
          if (s) change[id] = clampSpot({ ...s, x: Math.round((s.x + dx) * 100) / 100, y: Math.round((s.y + dy) * 100) / 100 }, size);
        }
        setSpots(change);
      } else if ((e.key === "Delete" || e.key === "Backspace") && editable && holding && selected.size) {
        e.preventDefault();
        setSpots(Object.fromEntries([...selected].map((id) => [id, null])));
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelected(new Set(onstage));
      } else if (e.key === "Escape") setSelected(new Set());
      else if (e.key === "[" || e.key === "]") jump(e.key === "]" ? 1 : -1);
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
  const spotOf = (id: string) => holding?.formation.spots[id];
  const selectedOn = [...selected].filter((id) => spotOf(id) && isOnstage(spotOf(id)!, size));
  const selectedOff = [...selected].filter((id) => holding && !(spotOf(id) && isOnstage(spotOf(id)!, size)));

  return (
    <main className="stage blocking-stage">
      <div className="toolbar">
        {canChange && <button className="btn btn-sm btn-primary" data-tour="blocking-add-formation" onClick={addFormation} title={playing ? "Pause and add a formation at the playhead" : "Add a formation at the playhead"}>
          <Icon name="plus" size={15} /> Formation at playhead
        </button>}
        {canChange && <div className="seg" role="group" aria-label="New formations snap to" data-tour="blocking-snap">
          <span className="seg-label">Snap to</span>
          <button aria-pressed={onCountOne} onClick={() => setOnCountOne(true)}>count 1</button>
          <button aria-pressed={!onCountOne} onClick={() => setOnCountOne(false)}>any count</button>
        </div>}
        {canChange && <Info>Where a new formation lands in the music. "count 1" puts it on the start of an 8-count; "any count" lets it start on any count, for hits off the 1.</Info>}
        {canChange && <div className="seg" role="group" aria-label="Grid">
          <span className="seg-label">Grid</span>
          {([[1, "1", "A grid line every square; dancers snap to it"], [0.5, "½", "A grid line every half square; dancers snap to it"], [0, "off", "No grid: dancers go exactly where you drop them"]] as const).map(([v, l, tip]) => (
            <button key={l} aria-pressed={snapStep === v} title={tip} onClick={() => setSnapStep(v)}>{l}</button>
          ))}
        </div>}
        {canChange && <Info>How far apart the grid lines are. Dancers snap to them when you drop them, so lines and spacing come out even. Turn it off to place dancers freely.</Info>}
        {canChange && <span className="stage-size-wrap" data-tour="blocking-size" style={{ display: "inline-flex", alignItems: "center" }}><StageSizeControl size={project.stageSize} onChange={(stageSize) => commit((p) => ({ ...p, stageSize }))} /><Info>The stage's width and depth in grid squares. Set it to match your real floor (a square is often a meter) so spacing on screen matches the room.</Info></span>}
        <button className={`toggle${showNames ? " toggle-on" : ""}`} aria-pressed={showNames} onClick={() => setShowNames(!showNames)}>Names</button>
        <div className="seg" role="group" aria-label="Paths" data-tour="blocking-paths">
          <span className="seg-label">Paths</span>
          <button aria-pressed={planned} onClick={() => setPlanned(true)} title="Curve and stagger paths so dancers don't run into each other">planned</button>
          <button aria-pressed={!planned} onClick={() => setPlanned(false)}>straight</button>
        </div>
        <Info>"planned" curves paths or starts a dancer a count or two late so no one runs into anyone. "straight" shows each dancer walking in a straight line.</Info>
        <button className={`toggle${showPaths ? " toggle-on" : ""}`} aria-pressed={showPaths} onClick={() => setShowPaths(!showPaths)}>Show paths</button>
        <span className="row-tight" data-tour="blocking-moments" style={{ display: "inline-flex", alignItems: "center" }}><button className={`toggle${ideasOn ? " toggle-on" : ""}`} aria-pressed={ideasOn} onClick={() => useMusicIdeas.getState().set(!ideasOn)} title="Mark where a formation change fits the music, on the formation bar">Ideas from the music</button><Info>{`The small dashed marks under the formation bar are where a formation change fits the music: a new song, the music hitting full energy, or a quiet stretch with no singing. Hover one to read why. ${MOMENTS_INFO}`}</Info></span>
        <span className="row-tight"><AskGroovy task="blocking" tour="blocking-ask" prompts={BLOCKING_PROMPTS} /><Info>{WHAT_IT_SEES}</Info></span>
        {myDancer && <button className={`toggle${highlightMe ? " toggle-on" : ""}`} aria-pressed={highlightMe} onClick={() => setHighlightMe(!highlightMe)} title="Pick yourself out on the stage">Highlight me</button>}
        <span className="toolbar-hint small muted">{canChange ? <>Drag dancers · shift-click or drag a box to pick several · drag to the wings to take offstage</> : "View only: click a dancer to pick them out"}</span>
        <ShortcutsHelp canChange={canChange} />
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
          readOnly={!canChange}
          groups={project.groups ?? []}
          onGroups={(groups) => commit((p) => ({ ...p, groups }))}
          me={myDancer}
          onRemove={(id) => commit((p) => ({
            ...p,
            dancers: p.dancers.filter((d) => d.id !== id),
            groups: p.groups?.map((g) => ({ ...g, dancerIds: g.dancerIds.filter((x) => x !== id) })),
            formations: p.formations.map((f) => {
              const spots = { ...f.spots };
              delete spots[id];
              return { ...f, spots };
            }),
          }))}
        />

        <div className="stage-wrap" data-tour="blocking-stage">
          <LiveStage project={project} timed={timed} plans={plans} size={size} dancers={project.dancers} labels={labels} editable={editable} selected={selected} snapStep={snapStep} grid={snapStep} showNames={showNames} paths={focusMe ? pathsShown.filter((x) => x.id === focusMe) : pathsShown} flagged={flagged} focus={focusMe} onSelect={setSelected} onDrop={setSpots} />
          {!project.dancers.length && <p className="stage-hint">Add your dancers on the left to get started.</p>}
          {!!project.dancers.length && !timed.length && canChange && <p className="stage-hint">Drag dancers from the wings onto the stage to start <strong>Formation 1</strong>.</p>}
          {canChange && phase.kind === "move" && !playing && <p className="stage-hint">Dancers are moving here. Go to a formation (◆ below) to move them.</p>}
        </div>

        <aside className="formation-panel" aria-label="Formation" data-tour="blocking-formation">
          {target ? (
            <>
              <header className="panel-head">
                <h3>{phase.kind === "move" ? "Moving into" : "Formation"}</h3>
                <span className="formation-step">
                  <button className="icon-btn" aria-label="Previous formation" title="Previous formation ( [ )" disabled={!timed.some((t) => t.time < position - 0.05)} onClick={() => jump(-1)}>‹</button>
                  <span className="muted small">{targetIndex + 1} of {timed.length}</span>
                  <button className="icon-btn" aria-label="Next formation" title="Next formation ( ] )" disabled={!timed.some((t) => t.time > position + 0.05)} onClick={() => jump(1)}>›</button>
                </span>
              </header>
              <input
                className="formation-name"
                key={target.formation.id + target.formation.name}
                defaultValue={target.formation.name}
                aria-label="Formation name"
                readOnly={!canChange}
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
                <dd>{onstageCount(target.formation.spots, size)} on stage</dd>
                <LastEdited id={target.formation.id} />
              </dl>
              {canChange && !playing && (
                <div className="nudge-pair" role="group" aria-label="Move this formation by a count">
                  <button className="btn btn-sm" title="Set this formation one count earlier" onClick={() => shiftFormation(target.formation.id, -1)}>−1 count</button>
                  <button className="btn btn-sm" title="Set this formation one count later" onClick={() => shiftFormation(target.formation.id, 1)}>+1 count</button>
                </div>
              )}
              {canChange && !playing && Math.abs(position - target.time) > 0.05 && (
                <button className="btn btn-sm" title="Set this formation on the count where the playhead is, instead of where it is now" onClick={() => {
                  const time = snapToCount(blocks, position, onCountOne);
                  const moment = songMomentAt(project, time + 1e-3);
                  if (moment) commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, ...moment })));
                }}>Move it to {momentLabel(blocks, n, snapToCount(blocks, position, onCountOne))}</button>
              )}
              <FormationVersions formation={target.formation} canRestore={canChange} />

              {targetIndex > 0 && (
                <section className="panel-section" data-tour="blocking-transition">
                  <h4>Transition into it <Info>How many counts dancers take to walk into this formation, ending on the count it's set. "untimed" spreads the walk over all the time since the last formation.</Info></h4>
                  {canChange && <>
                    <div className="seg" role="group" aria-label="Transition length in counts">
                      <span className="seg-label">Counts</span>
                      {TRANSITIONS.map((c) => (
                        <button key={c} aria-pressed={target.formation.transition === c} onClick={() => commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: c })))}>{c}</button>
                      ))}
                      <button aria-pressed={target.formation.transition === null} onClick={() => commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: null })))}>untimed</button>
                    </div>
                    <label className="custom-counts">
                      <span>Custom:</span>
                      <input
                        type="number"
                        min={1}
                        max={64}
                        step={1}
                        className="counts-input"
                        value={customCounts ?? (target.formation.transition ?? "")}
                        placeholder="–"
                        onChange={(e) => {
                          setCustomCounts(e.target.value);
                          const v = Math.round(Number(e.target.value));
                          if (e.target.value !== "" && v >= 1 && v <= 64) commit((p) => updateFormation(p, target.formation.id, (f) => ({ ...f, transition: v })));
                        }}
                        onBlur={() => setCustomCounts(null)}
                        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
                      />
                      <span className="muted small">counts (1 to 64)</span>
                    </label>
                  </>}
                  <p className="muted small">
                    {target.formation.transition === null
                      ? "Not timed yet: dancers spread the move over the whole time since the last formation."
                      : `Dancers move over the ${target.formation.transition} counts before it's set.`}
                  </p>
                  {targetTooLong && <p className="hint error-text">That's more counts than there are since the last formation, so the move starts as soon as that one is set.</p>}
                </section>
              )}

              {plan && (
                <section className="panel-section" data-tour="blocking-check">
                  <h4>Transition check <Info>Groovy checks every walk into this formation: who bumps into whom, and who would have to run. Click a problem to pick those dancers and jump to that moment.</Info></h4>
                  {plan.warnings.length === 0 ? (
                    <p className="ok-text small">No one bumps into anyone, and no one has to rush.</p>
                  ) : (
                    <ul className="warnings">
                      {plan.warnings.slice(0, 6).map((w, i) => (
                        <li key={i}>
                          <button onClick={() => {
                            setSelected(new Set(w.kind === "close" ? w.ids : [w.id]));
                            if (w.kind === "close") {
                              const start = moveStart(project, timed, targetIndex);
                              seek(start + w.progress * (target!.time - start));
                            }
                          }}>
                            {w.kind === "close"
                              ? <><strong>{nameOf(w.ids[0])} and {nameOf(w.ids[1])}</strong> bump into each other{` around ${momentLabel(blocks, n, moveStart(project, timed, targetIndex) + w.progress * (target!.time - moveStart(project, timed, targetIndex)))}`}</>
                              : <><strong>{nameOf(w.id)}</strong> covers {w.distance.toFixed(1)} squares in {Math.round(w.counts * 10) / 10} counts: that's a run</>}
                          </button>
                        </li>
                      ))}
                      {plan.warnings.length > 6 && <li className="muted small">and {plan.warnings.length - 6} more. Try Least walking, or more counts.</li>}
                    </ul>
                  )}
                  {planned && <p className="muted small">Paths curve or start a count or two late to keep dancers apart. Dashed lines show where each dancer goes.</p>}
                  {canChange && holding && phase.kind === "hold" && (
                    <>
                      <div className="row">
                      <button className="btn btn-sm" title="Swap who stands where so everyone walks as little as possible" onClick={() => {
                        const prev = timed[targetIndex - 1].formation;
                        const ids = selected.size >= 2 ? [...selected] : Object.keys(target!.formation.spots);
                        const swapped = leastWalking(ids, prev, target!.formation);
                        const before = walking(Object.keys(swapped), prev, target!.formation.spots);
                        const after = walking(Object.keys(swapped), prev, swapped);
                        if (before - after < 0.05) setWalkNote("Already the least walking.");
                        else {
                          setSpots(swapped);
                          setWalkNote(`Swapped spots: ${(before - after).toFixed(1)} fewer squares of walking in all.`);
                        }
                      }}>Least walking{selected.size >= 2 ? ` (${selected.size} selected)` : ""}</button>
                      <Info>Keeps the shape but swaps who stands in which spot, so everyone (or the dancers you picked) walks as little as possible from the last formation.</Info>
                      </div>
                      {walkNote && <p className="muted small">{walkNote}</p>}
                    </>
                  )}
                </section>
              )}

              {canChange && holding && selected.size > 0 && (
                <section className="panel-section" data-tour="blocking-recolor">
                  <h4>{selected.size} selected</h4>
                  {selectedOn.length > 0 && (
                    <>
                      <p className="muted small">Color in this formation only <Info>Recolor dancers just in this formation, to show who does different moves here (left vs right side, a canon). Their own color comes back in other formations.</Info></p>
                      <div className="palette inline">
                        {PALETTE.map((c) => <button key={c} className="swatch-sm" style={{ background: c }} aria-label={c} onClick={() => colorSelected(c)} />)}
                        <button className="btn btn-sm btn-ghost" onClick={() => colorSelected(undefined)}>Their own</button>
                      </div>
                      <button className="btn btn-sm" title="Take offstage (Delete)" onClick={() => setSpots(Object.fromEntries(selectedOn.map((id) => [id, null])))}>Take offstage</button>
                    </>
                  )}
                  {selectedOff.length > 0 && <button className="btn btn-sm" onClick={() => bringOn(selectedOff)}>Bring {selectedOff.length} on stage</button>}
                </section>
              )}

              {canChange && <button className="btn btn-sm btn-ghost btn-danger delete-formation" onClick={() => commit((p) => ({ ...p, formations: p.formations.filter((f) => f.id !== target.formation.id) }))}>
                <Icon name="trash" size={14} /> Delete formation
              </button>}
            </>
          ) : (
            <>
              <p className="muted small">No formations yet. Drag dancers from the wings onto the stage and Formation 1 starts on its own, set on the first count 1. Add more with <strong>Formation at playhead</strong>; dancers move into each one over the counts before it.</p>
              {canChange && project.dancers.length > 0 && <button className="btn btn-sm" onClick={() => bringOn(selected.size ? [...selected] : project.dancers.map((d) => d.id))}>Put {selected.size ? `${selected.size} picked` : "everyone"} on stage</button>}
            </>
          )}
          {outside.length > 0 && <p className="muted small outside-formations">{outside.length} formation{outside.length > 1 ? "s are" : " is"} on music that's no longer in the cut: {outside.map((f) => f.name).join(", ")}.</p>}
        </aside>
      </div>

      <FormationBar spots={spots} warned={warned} project={project} blocks={blocks} timed={timed} current={target?.formation.id ?? null} duration={duration} onSeek={seek} onPick={goTo} />

      <footer className="cut-footer">
        <Transport duration={duration} onToggle={() => engine.toggle(project)} onSeek={seek}>
          <LiveMoment blocks={blocks} n={n} />
          <div className="seg speed" role="group" aria-label="Speed">
            <span className="seg-label">{preparing ? "Preparing…" : "Speed"}</span>
            {SPEEDS.map((s) => (
              <button key={s} aria-pressed={rate === s} disabled={preparing} onClick={() => engine.setRate(project, s)}>{speedLabel(s)}</button>
            ))}
          </div>
        </Transport>
        <button className="btn btn-primary" onClick={onNext}>Rehearsal <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}

// Who last changed a formation, in a shared dance (from its history).
function LastEdited({ id }: { id: string }) {
  const edit = useSync((s) => lastEditOf(s.history, id));
  if (!edit) return null;
  return (
    <>
      <dt>Edited by</dt>
      <dd>{edit.by.name} <span className="muted small">{relativeDate(edit.at)}</span></dd>
    </>
  );
}

// The stage, following the playhead every frame: during a transition, dancers glide along their paths over its counts.
function LiveStage({ project, timed, plans, size, ...view }: Omit<StageViewProps, "shown" | "size"> & { project: Project; timed: TimedFormation[]; plans: Map<number, Plan>; size: StageSize }) {
  const { position } = usePlayhead();
  const shown = useMemo(() => shownAt(project.dancers, timed, phaseAt(project, timed, position), plans, size), [project, timed, position, plans, size]);
  // Parts: dancers get a ring in the color of the part they're doing, and a pulse when a ripple reaches them.
  const spans = useMemo(() => partSpans(project, buildScript(project)), [project]);
  const hits = useMemo(() => rippleHits(project), [project]);
  const tints = spans.length ? tintsAt(spans, position) : undefined;
  const pulses = hits.length ? pulsesAt(hits, position) : undefined;
  const live = spans.filter((s) => position >= s.start - 0.03 && position < s.end);
  return (
    <>
      <StageView {...view} shown={shown} size={size} tints={tints} pulses={pulses} />
      {live.length > 0 && (
        <ul className="part-legend" aria-label="Parts now">
          {live.map((s, i) => <li key={i} style={{ "--part": s.color } as React.CSSProperties}><strong>{s.label}:</strong> {s.text}</li>)}
        </ul>
      )}
    </>
  );
}

// Where the playhead is in the counts ("8-count 12 · count 3"), every frame.
function LiveMoment({ blocks, n }: { blocks: ReturnType<typeof buildScript>; n: number }) {
  const { position } = usePlayhead();
  return <span className="moment muted small">{momentLabel(blocks, n, position)}</span>;
}

// Every key that works on this page, in one place.
function ShortcutsHelp({ canChange }: { canChange: boolean }) {
  const keys: [string, string][] = [
    ["Space", "Play / pause"],
    ["[  ]", "Previous / next formation"],
    ...(canChange
      ? ([
          ["Arrows", "Nudge picked dancers one grid square"],
          ["Shift + arrows", "Nudge by 0.1 square"],
          ["Delete", "Take picked dancers offstage"],
          ["⌘/Ctrl + A", "Pick everyone on stage"],
          ["Shift-click", "Pick several dancers"],
        ] as [string, string][])
      : []),
    ["Esc", "Unpick everyone"],
  ];
  return (
    <details className="keys-help" data-tour="blocking-shortcuts">
      <summary className="btn btn-sm btn-ghost" title="Keyboard shortcuts">Shortcuts</summary>
      <dl>
        {keys.map(([k, what]) => (
          <div key={k}><dt><kbd>{k}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
    </details>
  );
}
