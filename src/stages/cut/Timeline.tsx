import { memo, useEffect, useRef } from "react";
import { engine } from "../../lib/audio/engine";
import { PEAKS_PER_SECOND } from "../../lib/audio/analysis";
import { beatLength, beatTime, clipDuration, clipEnd, countAt, countNumber, numberTicks, timelineTicks } from "../../lib/counts";
import type { Clip, Project, Source } from "../../lib/types";
import { formatTime } from "../../lib/util";
import { curvePoints } from "../../lib/audio/fades";

export const PAD = 16; // space before 0:00
export const TRACK_H = 76;
export const RULER_H = 46;

export type Ghost = { track: number; start: number; duration: number; valid: boolean; name: string };
export type HandleKind = "move" | "trim-in" | "trim-out" | "fade-in" | "fade-out" | "level-in" | "level-out";

// A clip's waveform: the part of the song between its in and out points.
const Waveform = memo(function Waveform({ sourceId, from, to, width, ready }: { sourceId: string; from: number; to: number; width: number; ready: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = canvas.current;
    const peaks = engine.peaks.get(sourceId);
    if (!el) return;
    const w = Math.max(1, Math.min(Math.round(width), 30000));
    const h = TRACK_H - 26;
    el.width = w;
    el.height = h;
    const g = el.getContext("2d")!;
    g.clearRect(0, 0, w, h);
    if (!peaks) return;
    g.fillStyle = "rgba(255,255,255,.55)";
    const buckets = peaks.length / 2;
    const perPx = ((to - from) * PEAKS_PER_SECOND) / w;
    for (let x = 0; x < w; x++) {
      const a = Math.floor(from * PEAKS_PER_SECOND + x * perPx);
      const b = Math.max(a + 1, Math.floor(from * PEAKS_PER_SECOND + (x + 1) * perPx));
      let min = 0;
      let max = 0;
      for (let i = Math.max(0, a); i < Math.min(buckets, b); i++) {
        if (peaks[i * 2] < min) min = peaks[i * 2];
        if (peaks[i * 2 + 1] > max) max = peaks[i * 2 + 1];
      }
      const y1 = h / 2 - max * (h / 2);
      const y2 = h / 2 - min * (h / 2);
      g.fillRect(x, y1, 1, Math.max(1, y2 - y1));
    }
  }, [sourceId, from, to, width, ready]);
  return <canvas ref={canvas} className="waveform" style={{ width }} />;
});

// The beats of the clip's own song: a long line on each count 1, short lines on the other counts.
function ClipBeats({ clip, source, pps, n }: { clip: Clip; source: Source; pps: number; n: 4 | 6 | 8 }) {
  const beat = beatLength(source);
  if (beat * pps < 4) return null; // too dense to read
  const first = Math.ceil((clip.in - source.count1) / beat);
  const lines = [];
  for (let i = first; ; i++) {
    const t = beatTime(source, i);
    if (t > clip.out) break;
    const x = (t - clip.in) * pps;
    const one = countNumber(i, n) === 1;
    if (!one && beat * pps < 9) continue;
    lines.push(<line key={i} x1={x} x2={x} y1={one ? 0 : TRACK_H * 0.62} y2={TRACK_H} className={one ? "beat-one" : "beat"} />);
  }
  return <svg className="clip-beats" width={clipDuration(clip) * pps} height={TRACK_H}>{lines}</svg>;
}

// Whether a clip's in or out point lands on a count 1 of its song.
function onPhrase(source: Source, songTime: number, n: 4 | 6 | 8) {
  const { count, offBeat } = countAt(source, songTime, n);
  return count === 1 && Math.abs(offBeat) < 0.06;
}

interface ClipProps {
  clip: Clip;
  source: Source;
  pps: number;
  n: 4 | 6 | 8;
  selected: boolean;
  dimmed: boolean;
  ready: number;
  fades: boolean;
  onHandle: (e: React.PointerEvent, clip: Clip, kind: HandleKind) => void;
}

// Where a fade's volume dot sits: full volume at the top, silent at the bottom (kept inside the block).
const levelTop = (level = 0) => Math.min(TRACK_H - 15, Math.max(7, (1 - level) * (TRACK_H - 8)));

// The fade drawn over a block: the shaded part is the volume taken away.
function FadeShade({ clip, width, height }: { clip: Clip; width: number; height: number }) {
  const scale = width / Math.max(0.001, clipDuration(clip));
  const inW = clip.fadeIn * scale;
  const outW = clip.fadeOut * scale;
  const shift = (points: string, dx: number) => points.split(" ").map((pt) => { const [x, y] = pt.split(","); return `${(Number(x) + dx).toFixed(1)},${y}`; }).join(" ");
  return (
    <svg className="fades" width={width} height={height} preserveAspectRatio="none">
      {inW > 0 && <polygon points={`0,0 ${curvePoints(clip.fadeInShape ?? "even", false, inW, height, 24, clip.fadeInFrom ?? 0)}`} />}
      {outW > 0 && <polygon points={`${shift(curvePoints(clip.fadeOutShape ?? "even", true, outW, height, 24, clip.fadeOutTo ?? 0), width - outW)} ${width},0`} />}
    </svg>
  );
}

// A stretch of silence: a striped block. Drag its right edge to make it longer or shorter.
function SilenceView({ clip, pps, selected, onHandle }: { clip: Clip; pps: number; selected: boolean; onHandle: ClipProps["onHandle"] }) {
  const length = clipDuration(clip);
  return (
    <div
      className={`clip clip-silence${selected ? " clip-selected" : ""}`}
      style={{ left: PAD + clip.start * pps, top: clip.track * TRACK_H + 4, width: Math.max(6, length * pps), height: TRACK_H - 8 }}
      onPointerDown={(e) => onHandle(e, clip, "move")}
      title={`Silence, ${length.toFixed(1)} s`}
    >
      <div className="clip-label"><span className="clip-name">Silence {length.toFixed(1)} s</span></div>
      <span className="trim trim-out" title="Drag to change how long the silence is" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "trim-out"); }} />
    </div>
  );
}

function ClipView({ clip, source, pps, n, selected, dimmed, ready, fades, onHandle }: ClipProps) {
  const width = clipDuration(clip) * pps;
  const startsOn = onPhrase(source, clip.in, n);
  const endsOn = onPhrase(source, clip.out, n);
  const fadeInW = clip.fadeIn * pps;
  const fadeOutW = clip.fadeOut * pps;
  const hue = (source.id.charCodeAt(2) * 47 + source.id.charCodeAt(3) * 13) % 360;
  return (
    <div
      className={`clip${selected ? " clip-selected" : ""}${dimmed ? " clip-dimmed" : ""}${clip.muffle ? " clip-muffled" : ""}`}
      style={{ left: PAD + clip.start * pps, top: clip.track * TRACK_H + 4, width, height: TRACK_H - 8, "--clip-hue": hue } as React.CSSProperties}
      onPointerDown={(e) => onHandle(e, clip, "move")}
      title={source.name}
    >
      <Waveform sourceId={source.id} from={clip.in} to={clip.out} width={width} ready={ready} />
      <ClipBeats clip={clip} source={source} pps={pps} n={n} />
      <FadeShade clip={clip} width={width} height={TRACK_H - 8} />
      <div className="clip-label">
        <span className={`phrase-dot${startsOn ? " ok" : ""}`} title={startsOn ? "Starts on a count 1" : "Doesn't start on a count 1"} />
        <span className="clip-name">{source.name}</span>
        {clip.muffle && <span className="clip-tag">muffled</span>}
      </div>
      <span className={`phrase-dot phrase-dot-end${endsOn ? " ok" : ""}`} title={endsOn ? "Ends on a count 1" : "Doesn't end on a count 1"} />
      {fades && selected && clip.fadeIn > 0 && <span className="level-handle" style={{ left: 12, top: levelTop(clip.fadeInFrom) }} title="Drag up or down: the volume the song starts at" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "level-in"); }} />}
      {fades && selected && clip.fadeOut > 0 && <span className="level-handle" style={{ left: width - 24, top: levelTop(clip.fadeOutTo) }} title="Drag up or down: the volume the song ends at" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "level-out"); }} />}
      {fades && <span className="fade-handle fade-handle-in" style={{ left: Math.max(2, fadeInW - 6) }} title="Drag to fade in" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "fade-in"); }} />}
      {fades && <span className="fade-handle fade-handle-out" style={{ right: Math.max(2, fadeOutW - 6) }} title="Drag to fade out" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "fade-out"); }} />}
      <span className="trim trim-in" title="Drag to trim the start" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "trim-in"); }} />
      <span className="trim trim-out" title="Drag to trim the end" onPointerDown={(e) => { e.stopPropagation(); onHandle(e, clip, "trim-out"); }} />
    </div>
  );
}

// Time along the top, and the cut's counts under it (from whichever song is in charge at each beat).
function Ruler({ project, pps, width, onPointerDown }: { project: Project; pps: number; width: number; onPointerDown: (e: React.PointerEvent) => void }) {
  const seconds = width / pps;
  const step = [1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 70) ?? 120;
  const labels = [];
  for (let t = 0; t <= seconds; t += step) {
    labels.push(<g key={t}><line x1={PAD + t * pps} x2={PAD + t * pps} y1={0} y2={10} /><text x={PAD + t * pps + 4} y={11}>{formatTime(t)}</text></g>);
  }
  const ticks = numberTicks(timelineTicks(project, 0, timelineDuration(project)));
  const n = project.countsPerPhrase;
  const beatPx = ticks.length > 1 ? (ticks[ticks.length - 1].time - ticks[0].time) / (ticks.length - 1) * pps : 99;
  return (
    <svg className="ruler" width={width + PAD * 2} height={RULER_H} onPointerDown={onPointerDown}>
      <g className="ruler-time">{labels}</g>
      <g className="ruler-counts">
        {ticks.map((tick) => {
          const x = PAD + tick.time * pps;
          const one = tick.count === 1;
          return (
            <g key={`${tick.clipId}-${tick.time}`}>
              <line x1={x} x2={x} y1={one ? 20 : 34} y2={RULER_H} className={one ? "count-one" : "count"} />
              {one && <text x={x + 3} y={30} className="eight-label">{tick.number}</text>}
              {!one && beatPx > 18 && <text x={x + 2} y={33} className="count-label">{tick.count}</text>}
            </g>
          );
        })}
      </g>
      <title>{`Counts: a long line on each count 1 (${n}-counts numbered)`}</title>
    </svg>
  );
}

function timelineDuration(project: Project) {
  return project.clips.reduce((max, clip) => Math.max(max, clipEnd(clip)), 0);
}

interface TimelineProps {
  project: Project;
  pps: number;
  width: number;
  selectedId: string | null;
  movingId: string | null;
  ghost: Ghost | null;
  position: number;
  ready: number;
  rows: number;
  fades: boolean;
  lanesRef: React.RefObject<HTMLDivElement | null>;
  onHandle: ClipProps["onHandle"];
  onRulerDown: (e: React.PointerEvent) => void;
  onBackground: () => void;
}

export function Timeline({ project, pps, width, selectedId, movingId, ghost, position, ready, rows, fades, lanesRef, onHandle, onRulerDown, onBackground }: TimelineProps) {
  // One empty row under the others, to drag a clip onto when it should play at the same time as another.
  const tracks = rows + 1;
  return (
    <div className="timeline" style={{ width: width + PAD * 2 }}>
      <Ruler project={project} pps={pps} width={width} onPointerDown={onRulerDown} />
      <div ref={lanesRef} className="lanes" style={{ height: tracks * TRACK_H }} onPointerDown={(e) => e.target === e.currentTarget && onBackground()}>
        {Array.from({ length: tracks }, (_, i) => <div key={i} className={`lane${i === rows ? " lane-new" : ""}`} style={{ top: i * TRACK_H, height: TRACK_H }} />)}
        {project.clips.length > 0 && <div className="lane-new-hint" data-tour="cut-new-row" style={{ top: rows * TRACK_H }}>Drag a clip here to play it at the same time as another (a new row)</div>}
        {project.clips.map((clip) => {
          if (clip.silence) return <SilenceView key={clip.id} clip={clip} pps={pps} selected={clip.id === selectedId} onHandle={onHandle} />;
          const source = project.sources.find((s) => s.id === clip.sourceId);
          return source ? <ClipView key={clip.id} clip={clip} source={source} pps={pps} n={project.countsPerPhrase} selected={clip.id === selectedId} dimmed={clip.id === movingId} ready={ready} fades={fades} onHandle={onHandle} /> : null;
        })}
        {ghost && (
          <div className={`ghost${ghost.valid ? "" : " ghost-invalid"}`} style={{ left: PAD + ghost.start * pps, top: ghost.track * TRACK_H + 4, width: ghost.duration * pps, height: TRACK_H - 8 }}>
            <span>{ghost.valid ? ghost.name : "No room here"}</span>
          </div>
        )}
      </div>
      <div className="playhead" style={{ left: PAD + position * pps, height: RULER_H + tracks * TRACK_H }}><span /></div>
    </div>
  );
}
