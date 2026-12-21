import { useEffect, useRef, useState } from "react";
import { gaps, MIN_PART, restore as restoreGap } from "../../lib/finalEdit";
import { useProject } from "../../lib/store";
import type { Segment } from "../../lib/types";
import { clamp, formatTime } from "../../lib/util";

// The whole video as a strip of pictures. Kept parts are outlined in gold, with handles to trim their ends; the
// stretches cut out between them are dimmed and can be put back. Gold lines mark where each 8-count starts in the music.

export function useThumbnails(url: string | null, duration: number, count = 24) {
  const [thumbs, setThumbs] = useState<string[]>([]);
  useEffect(() => {
    setThumbs([]);
    if (!url || !duration) return;
    let cancelled = false;
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "auto";
    v.src = url;
    const canvas = document.createElement("canvas");
    (async () => {
      await new Promise((r) => (v.onloadeddata = r));
      canvas.height = 72;
      canvas.width = Math.round((72 * v.videoWidth) / (v.videoHeight || 1)) || 128;
      const g = canvas.getContext("2d")!;
      const made: string[] = [];
      for (let i = 0; i < count && !cancelled; i++) {
        v.currentTime = ((i + 0.5) / count) * duration;
        await new Promise((r) => (v.onseeked = r));
        g.drawImage(v, 0, 0, canvas.width, canvas.height);
        made.push(canvas.toDataURL("image/jpeg", 0.6));
        if (i % 6 === 5 || i === count - 1) setThumbs([...made]);
      }
    })();
    return () => {
      cancelled = true;
      v.removeAttribute("src");
      v.load();
    };
  }, [url, duration, count]);
  return thumbs;
}

interface Props {
  duration: number;
  segments: Segment[];
  time: number;
  selectedId: string | null;
  thumbs: string[];
  ticks: { t: number; n: number }[];
  countsPerPhrase: number;
  onSeek: (t: number) => void;
  onSelect: (id: string | null) => void;
}

export function EditStrip({ duration, segments, time, selectedId, thumbs, ticks, countsPerPhrase, onSeek, onSelect }: Props) {
  const strip = useRef<HTMLDivElement>(null);
  const pct = (t: number) => `${duration ? clamp(t / duration, 0, 1) * 100 : 0}%`;
  const timeAt = (clientX: number) => {
    const r = strip.current!.getBoundingClientRect();
    return clamp(((clientX - r.left) / r.width) * duration, 0, duration);
  };

  // Dragging a kept part's end: one undo step for the whole drag.
  const startDrag = (e: React.PointerEvent, segment: Segment, edge: "in" | "out") => {
    e.stopPropagation();
    e.preventDefault();
    const { checkpoint, update } = useProject.getState();
    checkpoint();
    const i = segments.indexOf(segment);
    const min = edge === "in" ? (segments[i - 1]?.out ?? 0) : segment.in + MIN_PART;
    const max = edge === "in" ? segment.out - MIN_PART : (segments[i + 1]?.in ?? duration);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const t = clamp(timeAt(ev.clientX), min, max);
      update((p) => (p.edit ? { ...p, edit: { ...p.edit, segments: p.edit.segments.map((s) => (s.id === segment.id ? { ...s, [edge]: t } : s)) } } : p));
      onSeek(t);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  const scrub = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    strip.current!.setPointerCapture(e.pointerId);
    const t = timeAt(e.clientX);
    onSeek(t);
    const inside = segments.find((s) => t >= s.in && t < s.out);
    onSelect(inside?.id ?? null);
  };

  return (
    <div className="edit-strip-wrap" data-tour="final-strip">
      <div
        ref={strip}
        className="edit-strip"
        onPointerDown={scrub}
        onPointerMove={(e) => e.buttons === 1 && strip.current!.hasPointerCapture(e.pointerId) && onSeek(timeAt(e.clientX))}
      >
        <div className="edit-thumbs">{thumbs.map((src, i) => <img key={i} src={src} alt="" draggable={false} />)}</div>
        {gaps(segments, duration).map((g) => (
          <div key={g.from} className="edit-gap" style={{ left: pct(g.from), width: `calc(${pct(g.to)} - ${pct(g.from)})` }}>
            <span>cut</span>
            <button
              className="edit-restore"
              title="Put this part back"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => useProject.getState().commit((p) => (p.edit ? { ...p, edit: { ...p.edit, segments: restoreGap(p.edit.segments, g) } } : p))}
            >Put back</button>
          </div>
        ))}
        {segments.map((s) => (
          <div key={s.id} className={`edit-part${s.id === selectedId ? " selected" : ""}`} style={{ left: pct(s.in), width: `calc(${pct(s.out)} - ${pct(s.in)})` }}>
            <span className="edit-handle in" onPointerDown={(e) => startDrag(e, s, "in")} title="Drag to trim the start" />
            <span className="edit-handle out" onPointerDown={(e) => startDrag(e, s, "out")} title="Drag to trim the end" />
          </div>
        ))}
        {ticks.map((k, i) => <span key={i} className="edit-tick" style={{ left: pct(k.t) }} title={`${countsPerPhrase}-count ${k.n}`} />)}
        <span className="edit-head" style={{ left: pct(time) }} />
      </div>
      <div className="edit-scale">
        <span>0:00</span>
        <span>{formatTime(duration / 2)}</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}
