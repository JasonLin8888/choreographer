import { useEffect, useMemo, useRef, useState } from "react";
import { gapFill, gapKey, gaps, itemAt, itemEnd, musicSpot, type Stretch } from "../../lib/demo";
import type { Block } from "../../lib/script";
import type { Demo, DemoItem, Project } from "../../lib/types";
import { formatTime } from "../../lib/util";

// The demo's timeline, like a video editor's: the music cut on its own track (drag it to move where the music starts),
// and video tracks below, each piece of video where it plays. Pieces snap back to where they were danced to the music
// (the magnet), to 8-count lines and to each other's edges; hold Alt to place freely. Gaps show how they're filled.

const ROW = 46;
const SNAP_PX = 8;

interface Props {
  project: Project;
  demo: Demo;
  length: number;
  time: number;
  list: Stretch[];
  cut: AudioBuffer | null;
  blocks: Block[];
  selectedId: string | null;
  layerColor: (track: number) => string | null;
  trackLabel: (track: number) => string;
  trackMenu?: (track: number) => React.ReactNode; // shown on the track's label (which layer it is)
  onSeek: (t: number) => void;
  onSelect: (id: string | null) => void;
  onChange: (fn: (d: Demo) => Demo) => void;
  onGap: (s: Stretch) => void;
}

export function DemoTimeline({ project, demo, length, time, list, cut, blocks, selectedId, layerColor, trackLabel, trackMenu, onSeek, onSelect, onChange, onGap }: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const total = Math.max(length, 1) + 4;
  const pps = ((width - 4) / total) * zoom; // pixels per second
  const x = (t: number) => t * pps;
  const cutLength = cut?.duration ?? 0;

  // 8-count lines and numbers, where the music sits in the demo.
  const phraseLines = useMemo(() => blocks.filter((b) => b.number !== null).map((b) => ({ t: demo.musicAt + b.start, n: b.number! })), [blocks, demo.musicAt]);

  // The waveform of the music cut.
  const wave = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = wave.current;
    if (!c || !cut) return;
    const w = Math.max(1, Math.round(x(cutLength)));
    c.width = Math.min(w, 16000);
    c.height = ROW - 8;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = getComputedStyle(c).color || "#8a7cff";
    const data = cut.getChannelData(0);
    const step = data.length / c.width;
    for (let i = 0; i < c.width; i++) {
      let peak = 0;
      const from = Math.floor(i * step);
      for (let j = from; j < from + step; j += 16) peak = Math.max(peak, Math.abs(data[j] || 0));
      const h = Math.max(1, peak * c.height);
      g.fillRect(i, (c.height - h) / 2, 1, h);
    }
  }, [cut, pps]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- dragging ----
  const drag = useRef<{ kind: "music" | "move" | "trim-in" | "trim-out"; id?: string; startX: number; startY: number; orig: Demo; moved: boolean } | null>(null);
  const toSeconds = (px: number) => px / pps;
  const snapTargets = (skip: string | null, d: Demo) => {
    const t = [0, ...phraseLines.map((p) => p.t), d.musicAt, d.musicAt + cutLength];
    for (const i of d.items) if (i.id !== skip) t.push(itemAt(i, d, project.takes), itemEnd(i, d, project.takes));
    return t;
  };
  const snap = (value: number, targets: number[], free: boolean) => {
    if (free) return value;
    let best = value;
    let dist = SNAP_PX / pps;
    for (const t of targets) if (Math.abs(t - value) < dist) { best = t; dist = Math.abs(t - value); }
    return best;
  };

  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const dx = toSeconds(e.clientX - d.startX);
    if (Math.abs(e.clientX - d.startX) > 2 || Math.abs(e.clientY - d.startY) > 2) d.moved = true;
    if (!d.moved) return;
    const orig = d.orig;
    if (d.kind === "music") {
      const musicAt = Math.max(0, snap(orig.musicAt + dx, [0], e.altKey));
      // Pieces not synced to the music stay where they are; synced ones move with it.
      onChange((cur) => ({ ...cur, musicAt }));
      return;
    }
    const item = orig.items.find((i) => i.id === d.id)!;
    const start = itemAt(item, orig, project.takes);
    if (d.kind === "move") {
      const spot = musicSpot(item, orig, project.takes);
      let at = Math.max(0, start + dx);
      const len = item.out - item.in;
      // The magnet: back where it was danced to the music.
      const synced = !e.altKey && Math.abs(at - spot) < SNAP_PX / pps;
      if (synced) at = spot;
      else {
        const targets = snapTargets(item.id, orig);
        const a = snap(at, targets, e.altKey);
        const b = snap(at + len, targets, e.altKey) - len;
        at = Math.abs(a - at) <= Math.abs(b - at) ? a : b;
      }
      const rows = Math.round((e.clientY - d.startY) / ROW);
      const track = Math.max(0, item.track + rows);
      onChange((cur) => ({ ...cur, trackCount: Math.max(cur.trackCount, track + 1), items: cur.items.map((i) => (i.id === item.id ? { ...i, at, synced, track } : i)) }));
      return;
    }
    const take = project.takes.find((t) => t.id === item.takeId);
    const max = take?.duration || item.out;
    if (d.kind === "trim-in") {
      let edge = snap(start + dx, snapTargets(item.id, orig), e.altKey);
      edge = Math.max(start - item.in, Math.min(edge, start + (item.out - item.in) - 0.2));
      const delta = edge - start;
      onChange((cur) => ({ ...cur, items: cur.items.map((i) => (i.id === item.id ? { ...i, in: item.in + delta, at: item.synced ? i.at : item.at + delta } : i)) }));
    } else {
      const end = start + (item.out - item.in);
      let edge = snap(end + dx, snapTargets(item.id, orig), e.altKey);
      edge = Math.min(start + (max - item.in), Math.max(edge, start + 0.2));
      onChange((cur) => ({ ...cur, items: cur.items.map((i) => (i.id === item.id ? { ...i, out: item.in + (edge - start) } : i)) }));
    }
  }
  function onPointerUp() {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && d.id) onSelect(d.id);
  }
  const begin = (e: React.PointerEvent, kind: "music" | "move" | "trim-in" | "trim-out", id?: string) => {
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { kind, id, startX: e.clientX, startY: e.clientY, orig: demo, moved: false };
  };

  const empty = gaps(list);
  const rows = Array.from({ length: demo.trackCount }, (_, i) => i);
  const contentWidth = x(total);
  const seekAt = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onSeek(Math.max(0, (e.clientX - rect.left) / pps));
  };

  return (
    <div className="demo-timeline" data-tour="demo-timeline">
      <div className="demo-tl-labels">
        <div className="demo-tl-ruler-label" />
        <div className="demo-tl-label" style={{ height: ROW }}>Music</div>
        {rows.map((r) => (
          <div key={r} className="demo-tl-label" style={{ height: ROW, borderLeftColor: layerColor(r) ?? undefined }}><span className="demo-tl-label-name">{trackLabel(r)}</span>{trackMenu?.(r)}</div>
        ))}
        <button className="link small demo-tl-add" onClick={() => onChange((d) => ({ ...d, trackCount: d.trackCount + 1 }))}>+ Track</button>
      </div>
      <div className="demo-tl-scroll" ref={scroller} onPointerMove={onPointerMove} onPointerUp={onPointerUp}>
        <div className="demo-tl-content" style={{ width: contentWidth }}>
          <div className="demo-tl-ruler" onClick={seekAt}>
            {Array.from({ length: Math.ceil(total / tickEvery(pps)) + 1 }, (_, i) => i * tickEvery(pps)).map((t) => (
              <span key={t} className="demo-tl-tick" style={{ left: x(t) }}>{formatTime(t)}</span>
            ))}
          </div>
          <div className="demo-tl-row demo-tl-music-row" style={{ height: ROW }} onClick={seekAt}>
            {cut && (
              <div className="demo-tl-music" style={{ left: x(demo.musicAt), width: x(cutLength) }} onPointerDown={(e) => begin(e, "music")} title="The music cut. Drag to move where it starts (to talk before the music, for example).">
                <canvas ref={wave} className="demo-tl-wave" style={{ width: x(cutLength), height: ROW - 8 }} />
              </div>
            )}
            {phraseLines.map((p) => <span key={p.t} className="demo-tl-phrase" style={{ left: x(p.t) }}>{p.n}</span>)}
          </div>
          {rows.map((r) => (
            <div key={r} className="demo-tl-row" style={{ height: ROW }} onClick={(e) => { onSelect(null); seekAt(e); }}>
              {phraseLines.map((p) => <span key={p.t} className="demo-tl-line" style={{ left: x(p.t) }} />)}
              {demo.items.filter((i) => i.track === r).map((item) => <Piece key={item.id} item={item} demo={demo} project={project} x={x} selected={item.id === selectedId} color={layerColor(r)} begin={begin} />)}
            </div>
          ))}
          {empty.map((s) => (
            <button key={gapKey(s)} className={`demo-tl-gap gap-${gapFill(demo, s)}`} style={{ left: x(s.from), width: Math.max(2, x(s.to - s.from)), top: 22 + ROW, height: ROW * demo.trackCount }} title={`No video here: ${gapFill(demo, s) === "hold" ? "holds the last picture" : "goes black"}. Click to change.`} onClick={(e) => { e.stopPropagation(); onGap(s); }}>
              {x(s.to - s.from) > 40 && (gapFill(demo, s) === "hold" ? "Hold" : "Black")}
            </button>
          ))}
          <div className="demo-tl-playhead" style={{ left: x(time) }} />
        </div>
      </div>
      <div className="demo-tl-zoom">
        <button className="icon-btn" title="Zoom out" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}>−</button>
        <button className="icon-btn" title="Zoom in" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(30, z * 1.5))}>+</button>
      </div>
    </div>
  );
}

function Piece({ item, demo, project, x, selected, color, begin }: { item: DemoItem; demo: Demo; project: Project; x: (t: number) => number; selected: boolean; color: string | null; begin: (e: React.PointerEvent, kind: "move" | "trim-in" | "trim-out", id: string) => void }) {
  const take = project.takes.find((t) => t.id === item.takeId);
  const clip = project.videoClips?.find((c) => c.id === item.clipId);
  const at = itemAt(item, demo, project.takes);
  const name = clip?.name ?? take?.name ?? "Missing video";
  return (
    <div
      className={`demo-piece${selected ? " is-selected" : ""}${item.synced ? " is-synced" : ""}${item.muted ? " is-muted" : ""}`}
      style={{ left: x(at), width: Math.max(6, x(item.out - item.in)), ...(color ? { "--piece": color } : {}) } as React.CSSProperties}
      onPointerDown={(e) => begin(e, "move", item.id)}
      onClick={(e) => e.stopPropagation()}
      title={`${name}${clip?.note ? ` (${clip.note})` : ""}\n${item.synced ? "Where it was danced to the music" : "Moved from where it was danced (drag it near its spot to snap back)"}`}
    >
      <span className="demo-piece-trim left" onPointerDown={(e) => begin(e, "trim-in", item.id)} />
      <span className="demo-piece-name">{item.synced && "♪ "}{name}</span>
      <span className="demo-piece-trim right" onPointerDown={(e) => begin(e, "trim-out", item.id)} />
    </div>
  );
}

function tickEvery(pps: number) {
  for (const s of [1, 2, 5, 10, 15, 30, 60]) if (s * pps >= 56) return s;
  return 120;
}
