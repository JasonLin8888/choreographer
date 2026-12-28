import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { clipItem, demoLength, gapKey, gaps, itemAt, makeItem, musicSpot, newDemo, stretchAt, type Stretch } from "../lib/demo";
import { buildScript } from "../lib/script";
import { useProject } from "../lib/store";
import type { Demo, DemoItem, GapFill } from "../lib/types";
import { formatTime } from "../lib/util";
import { timelineDuration } from "../lib/counts";
import { DemoPreview } from "./demo/DemoPreview";
import { DemoTimeline } from "./demo/DemoTimeline";
import { useDemoPlayer } from "./demo/useDemoPlayer";
import { DemoExport } from "./demo/DemoExport";
import "./demo/demo.css";

// Stage 5: the demo. Put the best parts of your takes together, like in a video editor: the music cut on its own track
// and video tracks below it. Pieces land where they were danced to the music. Where pieces overlap, the picture is
// split between them (to see several choreographies, or versions, at once), with layouts you can pick or drag. The
// export matches the preview.

export default function DemoStage({ onNext, onRecord }: { onNext: () => void; onRecord: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const demos = project.demos ?? [];
  const [demoId, setDemoId] = useState<string | null>(demos[0]?.id ?? null);
  const demo = demos.find((d) => d.id === demoId) ?? demos[0] ?? null;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [solo, setSolo] = useState<number | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const cutLength = timelineDuration(project);
  const length = demo ? demoLength(demo, project.takes, cutLength) : 0;
  const player = useDemoPlayer(project, demo, canvas, length, solo);
  const stretch = demo ? stretchAt(player.list, player.time) : undefined;
  const scene = player.sceneFor(player.time);
  const selected = demo?.items.find((i) => i.id === selectedId) ?? null;

  const change = (fn: (d: Demo) => Demo) => {
    if (!demo) return;
    commit((p) => ({ ...p, demos: (p.demos ?? []).map((d) => (d.id === demo.id ? fn(d) : d)) }));
  };
  const changeItem = (id: string, fields: Partial<DemoItem>) => change((d) => ({ ...d, items: d.items.map((i) => (i.id === id ? { ...i, ...fields } : i)) }));
  function makeDemo() {
    const d = newDemo(demos.length ? `Demo ${demos.length + 1}` : "Demo");
    commit((p) => ({ ...p, demos: [...(p.demos ?? []), d] }));
    setDemoId(d.id);
    return d;
  }
  function add(from: { takeId: string; in: number; out: number; clipId?: string }) {
    let target = demo;
    if (!target) target = makeDemo();
    const id = target.id;
    commit((p) => ({
      ...p,
      demos: (p.demos ?? []).map((d) => {
        if (d.id !== id) return d;
        const { item, trackCount } = makeItem(d, p.takes, from);
        return { ...d, items: [...d.items, item], trackCount };
      }),
    }));
  }
  const removeItem = (id: string) => {
    change((d) => ({ ...d, items: d.items.filter((i) => i.id !== id), layouts: d.layouts.map((l) => ({ ...l, boxes: l.boxes && Object.fromEntries(Object.entries(l.boxes).filter(([k]) => k !== id)), order: l.order?.filter((k) => k !== id), lead: l.lead === id ? undefined : l.lead })) }));
    setSelectedId(null);
  };

  // Gaps: the first time the demo has one, ask how to fill gaps (then it's a setting, and each gap can differ).
  const gapList = demo ? gaps(player.list).filter((s) => s.to - s.from > 0.05) : [];
  const askGap = demo && gapList.length > 0 && !demo.gapFill;
  const toggleGap = (s: Stretch) => change((d) => {
    const key = gapKey(s);
    const now = d.gapFills?.[key] ?? d.gapFill ?? "hold";
    return { ...d, gapFills: { ...(d.gapFills ?? {}), [key]: now === "hold" ? "black" : "hold" } };
  });

  // Keys: space plays, Delete removes the selected piece.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select") || e.metaKey || e.ctrlKey) return;
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        if (player.playing) player.pause();
        else player.play();
      } else if ((e.key === "Backspace" || e.key === "Delete") && selectedId) {
        e.preventDefault();
        removeItem(selectedId);
      } else if (e.key === "Escape") setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (!project.clips.length) {
    return (
      <main className="stage empty-stage">
        <h1>Demo</h1>
        <p className="muted">A demo puts the best parts of your takes together over the music. Put some music on the timeline first.</p>
      </main>
    );
  }

  const recordTakes = project.takes.filter((t) => t.kind === undefined);
  const clips = project.videoClips ?? [];
  const used = (from: { takeId: string; clipId?: string; whole?: boolean }) => demo?.items.some((i) => (from.clipId ? i.clipId === from.clipId : i.takeId === from.takeId && !i.clipId));
  const trackLabel = (r: number) => `Track ${r + 1}`;
  const loadingCount = Object.keys(player.loading).length;

  return (
    <main className="stage demo-stage">
      <div className="demo-body">
        <section className="demo-main">
          <div className="demo-bar">
            {demos.length > 0 && (
              <select className="demo-pick" value={demo?.id ?? ""} aria-label="Demo" onChange={(e) => { setDemoId(e.target.value); setSelectedId(null); }}>
                {demos.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            )}
            {demo && <input className="demo-name" key={demo.id + demo.name} defaultValue={demo.name} aria-label="Demo name" onBlur={(e) => e.target.value.trim() && change((d) => ({ ...d, name: e.target.value.trim() }))} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />}
            <button className="btn btn-sm btn-ghost" onClick={makeDemo} title="Start another demo (e.g. one clean demo and one comparing versions)"><Icon name="plus" size={14} /> New demo</button>
            {demo && demos.length > 1 && <button className="icon-btn" title="Delete this demo" aria-label="Delete this demo" onClick={() => { commit((p) => ({ ...p, demos: (p.demos ?? []).filter((d) => d.id !== demo.id) })); setDemoId(null); }}><Icon name="trash" size={14} /></button>}
            <span className="grow" />
            {demo && (
              <>
                <div className="seg" role="group" aria-label="Frame">
                  <span className="seg-label">Frame</span>
                  {(["16:9", "9:16", "1:1"] as const).map((a) => <button key={a} aria-pressed={demo.aspect === a} onClick={() => change((d) => ({ ...d, aspect: a }))} title={a === "16:9" ? "Wide (laptop, YouTube)" : a === "9:16" ? "Tall (phone, Reels)" : "Square"}>{a}</button>)}
                </div>
                <span className="row-tight" data-tour="demo-sound"><div className="seg" role="group" aria-label="Sound">
                  <span className="seg-label">Sound</span>
                  <button aria-pressed={demo.sound === "music"} onClick={() => change((d) => ({ ...d, sound: "music" }))}>Music cut</button>
                  <button aria-pressed={demo.sound === "video"} onClick={() => change((d) => ({ ...d, sound: "video" }))}>Videos' sound</button>
                  <button aria-pressed={demo.sound === "mix"} onClick={() => change((d) => ({ ...d, sound: "mix" }))}>Mix</button>
                </div><Info>Music cut: just the clean music. Videos' sound: what each video recorded (your voice, if you talked or counted). Mix: both, with the music quieter underneath so spoken notes come through (like "this is actually a backflip"). Each piece's own volume is under its settings.</Info></span>
                {demo.sound === "mix" && <label className="row-tight small muted">Music <input type="range" min={0} max={1} step={0.05} value={demo.musicVolume} onChange={(e) => change((d) => ({ ...d, musicVolume: Number(e.target.value) }))} aria-label="Music volume in the mix" /></label>}
              </>
            )}
          </div>

          {demo && demo.items.length > 0 ? (
            <>
              <DemoPreview demo={demo} canvas={canvas} scene={scene} stretch={stretch} selectedId={selectedId} solo={solo} aspect={player.aspect} onSelect={setSelectedId} onChange={change} onTogglePlay={() => (player.playing ? player.pause() : player.play())} />
              <div className="demo-transport">
                <button className="play-btn" aria-label={player.playing ? "Pause (Space)" : "Play (Space)"} title={player.playing ? "Pause (Space)" : "Play (Space)"} onClick={() => (player.playing ? player.pause() : player.play())}><Icon name={player.playing ? "pause" : "play"} /></button>
                <span className="time demo-time">{formatTime(player.time)} / {formatTime(length)}</span>
                {demo.trackCount > 1 && (
                  <span className="row-tight"><div className="seg" role="group" aria-label="View">
                    <span className="seg-label">View</span>
                    <button aria-pressed={solo === null} onClick={() => setSolo(null)}>Split</button>
                    {Array.from({ length: demo.trackCount }, (_, r) => <button key={r} aria-pressed={solo === r} onClick={() => setSolo(r)}>{trackLabel(r)}</button>)}
                  </div><Info>Split shows every piece playing at once. Pick a track to watch just that one, like switching camera angles. Export uses the view you pick.</Info></span>
                )}
                {loadingCount > 0 && <span className="muted small">Downloading {loadingCount} video{loadingCount > 1 ? "s" : ""}…</span>}
                <span className="grow" />
                <DemoExport project={project} demo={demo} length={length} solo={solo} cut={player.cut} aspect={player.aspect} />
              </div>
              {askGap && (
                <div className="hint demo-gap-ask">
                  <strong>There's a gap with no video</strong> (shaded on the timeline). Fill gaps by
                  <button className="btn btn-sm" onClick={() => change((d) => ({ ...d, gapFill: "hold" as GapFill }))}>Holding the last picture</button>
                  <button className="btn btn-sm" onClick={() => change((d) => ({ ...d, gapFill: "black" as GapFill }))}>Fading to black</button>
                  <span className="muted small">You can change it later, or click any gap to change just that one.</span>
                </div>
              )}
              <DemoTimeline
                project={project}
                demo={demo}
                length={length}
                time={player.time}
                list={player.list}
                cut={player.cut}
                blocks={blocks}
                selectedId={selectedId}
                layerColor={() => null}
                trackLabel={trackLabel}
                onSeek={player.seek}
                onSelect={setSelectedId}
                onChange={change}
                onGap={toggleGap}
              />
            </>
          ) : (
            <div className="demo-empty">
              <Icon name="film" size={28} />
              <h2>Put the best parts of your takes together</h2>
              <p className="muted">Mark clips in Record (I and O while watching a take), or add whole takes from the list. Each one lands where it was danced to the music. Overlapping pieces play side by side.</p>
              {!recordTakes.length && <button className="btn btn-primary" onClick={onRecord}>Record a take</button>}
            </div>
          )}
        </section>

        <aside className="demo-side" aria-label="Takes and clips">
          {selected && demo ? (
            <PieceSettings item={selected} demo={demo} name={clips.find((c) => c.id === selected.clipId)?.name ?? project.takes.find((t) => t.id === selected.takeId)?.name ?? ""} onChange={(f) => changeItem(selected.id, f)} onRemove={() => removeItem(selected.id)} onSync={() => changeItem(selected.id, { synced: true, at: musicSpot(selected, demo, project.takes) })} onClose={() => setSelectedId(null)} />
          ) : null}
          <h3 className="takes-title" data-tour="demo-library">Takes and clips</h3>
          {!recordTakes.length && <p className="muted small">Takes you record or upload in Record show up here.</p>}
          <ul className="demo-library">
            {[...recordTakes].reverse().map((t) => {
              const own = clips.filter((c) => c.takeId === t.id).sort((a, b) => a.in - b.in);
              return (
                <li key={t.id}>
                  <div className="demo-lib-row">
                    <span className="demo-lib-name">{t.name}</span>
                    <span className="muted small">{formatTime(t.duration)}</span>
                    <button className="btn btn-sm btn-ghost" disabled={!t.duration || used({ takeId: t.id })} title="Put the whole take on the demo, where it was danced to the music" onClick={() => add({ takeId: t.id, in: 0, out: t.duration })}>{used({ takeId: t.id }) ? "Added" : <><Icon name="plus" size={13} /> Whole take</>}</button>
                  </div>
                  {own.map((c) => (
                    <div key={c.id} className="demo-lib-row demo-lib-clip">
                      <Icon name="film" size={12} />
                      <span className="demo-lib-name" title={c.note}>{c.name}</span>
                      <span className="muted small">{formatTime(c.out - c.in)}</span>
                      <button className="btn btn-sm btn-ghost" disabled={used({ takeId: c.takeId, clipId: c.id })} onClick={() => add(clipItem(c))}>{used({ takeId: c.takeId, clipId: c.id }) ? "Added" : <><Icon name="plus" size={13} /> Add</>}</button>
                    </div>
                  ))}
                </li>
              );
            })}
          </ul>
        </aside>
      </div>
      <footer className="cut-footer">
        <span className="muted small">{demo && selected ? `${itemAt(selected, demo, project.takes) >= 0 ? `Starts at ${formatTime(itemAt(selected, demo, project.takes))}` : ""}${selected.synced ? " · where it was danced to the music" : ""}` : "Drag pieces on the timeline; they snap back to where they were danced (hold Alt to place freely)."}</span>
        <button className="btn btn-primary" onClick={onNext}>Blocking <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}

function PieceSettings({ item, demo, name, onChange, onRemove, onSync, onClose }: { item: DemoItem; demo: Demo; name: string; onChange: (f: Partial<DemoItem>) => void; onRemove: () => void; onSync: () => void; onClose: () => void }) {
  return (
    <section className="demo-piece-settings">
      <div className="row-tight">
        <strong className="grow">{name}</strong>
        <button className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}><Icon name="x" size={14} /></button>
      </div>
      <p className="muted small">{formatTime(item.in)}–{formatTime(item.out)} of the video{item.synced ? " · where it was danced to the music" : ""}</p>
      {!item.synced && <button className="btn btn-sm" onClick={onSync}>Snap back to the music</button>}
      <label className="row-tight small">
        <button className={`toggle${item.muted ? "" : " toggle-on"}`} aria-pressed={!item.muted} onClick={() => onChange({ muted: !item.muted })}>Its sound</button>
        <input type="range" min={0} max={1} step={0.05} value={item.volume} disabled={item.muted} onChange={(e) => onChange({ volume: Number(e.target.value) })} aria-label="Its volume" />
      </label>
      {demo.sound === "music" && <p className="muted small">The demo plays the music cut only. Pick Videos' sound or Mix (above) to hear this piece.</p>}
      <button className="btn btn-sm btn-ghost btn-danger" onClick={onRemove}><Icon name="trash" size={14} /> Take it out of the demo</button>
    </section>
  );
}
