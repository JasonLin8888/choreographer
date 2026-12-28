import { useEffect, useMemo, useRef, useState } from "react";
import { engine } from "../../lib/audio/engine";
import { drawScene, FRAME_SIZES, sceneAt, stretches, type Shown } from "../../lib/demo";
import { getMedia } from "../../lib/media";
import type { Demo, DemoItem, Project } from "../../lib/types";

// Playing a demo: the music cut plays as the clock (silence before and after it), each piece of video showing at that
// moment follows the clock (a hidden <video> per piece, corrected when it drifts), and every frame is drawn on one
// canvas with the same scene the export uses. Each piece's own sound plays from its video, at its volume.

export function useDemoPlayer(project: Project, demo: Demo | null, canvas: React.RefObject<HTMLCanvasElement | null>, length: number, only: Set<number> | null) {
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [cut, setCut] = useState<AudioBuffer | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({}); // take id → its video
  const [loading, setLoading] = useState<Record<string, number>>({}); // take id → fraction downloaded
  const [sizes, setSizes] = useState<Record<string, [number, number]>>({}); // take id → the video's width and height
  const videos = useRef(new Map<string, HTMLVideoElement>()); // item id → its video
  const clock = useRef<{ ctx: number; from: number; music: AudioBufferSourceNode | null } | null>(null);
  const timeRef = useRef(0);
  timeRef.current = time;

  // The music cut, rendered once (again when the cut changes).
  const cutKey = JSON.stringify([project.clips, project.sources.map((s) => s.id), project.eq, project.masterGainDb]);
  useEffect(() => {
    if (!project.clips.length) return setCut(null);
    let cancelled = false;
    const timer = window.setTimeout(() => void engine.render(project).then((b) => !cancelled && setCut(b)), 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cutKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The takes the demo uses, downloaded (from Drive if need be) once.
  const takeIds = useMemo(() => [...new Set(demo?.items.map((i) => i.takeId) ?? [])], [demo?.items]);
  useEffect(() => {
    for (const id of takeIds) {
      if (urls[id] || loading[id] !== undefined) continue;
      const take = project.takes.find((t) => t.id === id);
      if (!take) continue;
      setLoading((l) => ({ ...l, [id]: 0 }));
      void getMedia(take, (f) => setLoading((l) => ({ ...l, [id]: f }))).then((blob) => {
        setLoading(({ [id]: _, ...rest }) => rest);
        if (blob) setUrls((u) => ({ ...u, [id]: URL.createObjectURL(blob) }));
      }).catch(() => setLoading(({ [id]: _, ...rest }) => rest));
    }
  }, [takeIds.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => Object.values(urls).forEach((u) => URL.revokeObjectURL(u)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // A video per piece (a take used twice gets two, so both can play at once).
  useEffect(() => {
    const map = videos.current;
    const wanted = new Set(demo?.items.filter((i) => urls[i.takeId]).map((i) => i.id) ?? []);
    for (const [id, v] of map) if (!wanted.has(id)) { v.pause(); v.removeAttribute("src"); map.delete(id); }
    for (const item of demo?.items ?? []) {
      if (!urls[item.takeId] || map.has(item.id)) continue;
      const v = document.createElement("video");
      v.src = urls[item.takeId];
      v.playsInline = true;
      v.preload = "auto";
      v.onloadedmetadata = () => {
        setSizes((s) => (s[item.takeId] ? s : { ...s, [item.takeId]: [v.videoWidth, v.videoHeight] }));
        draw();
      };
      v.onseeked = () => draw();
      map.set(item.id, v);
    }
  }, [demo?.items, urls]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { for (const v of videos.current.values()) { v.pause(); v.removeAttribute("src"); } }, []);

  const list = useMemo(() => (demo ? stretches(demo, project.takes, length) : []), [demo, project.takes, length]);
  const aspect = (item: DemoItem) => {
    const s = sizes[item.takeId];
    return s ? s[0] / s[1] : 9 / 16;
  };
  const sceneFor = (t: number): Shown[] => (demo ? sceneAt(demo, project.takes, list, t, aspect, only) : []);

  // The sound of each piece: muted unless the demo uses the videos' sound.
  const soundOf = (item: DemoItem) => (!demo || demo.sound === "music" || item.muted ? 0 : item.volume);

  // Bring every video to where it should be at time t (play along if playing), and draw.
  const latest = useRef({ sceneFor, soundOf, demo });
  latest.current = { sceneFor, soundOf, demo };
  function follow(t: number, isPlaying: boolean) {
    const scene = latest.current.sceneFor(t);
    for (const [id, v] of videos.current) {
      const shown = scene.find((s) => s.item.id === id);
      if (!shown) {
        if (!v.paused) v.pause();
        continue;
      }
      const live = isPlaying && shown.alpha > 0 && shown.videoTime < shown.item.out - 0.05 && t >= 0;
      v.volume = Math.max(0, Math.min(1, latest.current.soundOf(shown.item) * shown.alpha));
      v.muted = v.volume === 0;
      if (live) {
        if (v.paused) void v.play().catch(() => {});
        if (Math.abs(v.currentTime - shown.videoTime) > 0.15) v.currentTime = shown.videoTime;
      } else {
        if (!v.paused) v.pause();
        if (Math.abs(v.currentTime - shown.videoTime) > 0.02) v.currentTime = shown.videoTime;
      }
    }
    draw(scene);
  }

  function draw(scene = latest.current.sceneFor(timeRef.current)) {
    const c = canvas.current;
    const d = latest.current.demo;
    if (!c || !d) return;
    const [w, h] = FRAME_SIZES[d.aspect];
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    drawScene(c.getContext("2d")!, w, h, scene, (item) => {
      const v = videos.current.get(item.id);
      return v && v.readyState >= 2 ? v : null;
    }, (item) => {
      const v = videos.current.get(item.id);
      return v ? [v.videoWidth, v.videoHeight] : [0, 0];
    });
  }

  // ---- the clock ----
  const ctx = () => engine.context();
  function startMusic(from: number) {
    const d = latest.current.demo;
    if (!cut || !d || d.sound === "video") return null;
    const offset = from - d.musicAt;
    if (offset >= cut.duration) return null;
    const node = ctx().createBufferSource();
    node.buffer = cut;
    const gain = ctx().createGain();
    gain.gain.value = d.sound === "mix" ? d.musicVolume : 1;
    node.connect(gain).connect(ctx().destination);
    node.start(ctx().currentTime + Math.max(0, -offset), Math.max(0, offset));
    return node;
  }
  function play(from = timeRef.current) {
    if (!demo) return;
    if (from >= length - 0.05) from = 0;
    void ctx().resume();
    stopClock();
    clock.current = { ctx: ctx().currentTime, from, music: startMusic(from) };
    setTime(from);
    setPlaying(true);
  }
  function stopClock() {
    const c = clock.current;
    if (c?.music) {
      try { c.music.stop(); } catch { /* already stopped */ }
    }
    clock.current = null;
  }
  function pause() {
    stopClock();
    setPlaying(false);
    follow(timeRef.current, false);
  }
  function seek(t: number) {
    const to = Math.max(0, Math.min(length, t));
    setTime(to);
    timeRef.current = to;
    if (playing) play(to);
    else follow(to, false);
  }

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const loop = () => {
      const c = clock.current;
      if (c) {
        const t = c.from + (ctx().currentTime - c.ctx);
        if (t >= length) {
          pause();
          setTime(length);
          return;
        }
        timeRef.current = t;
        setTime(t);
        follow(t, true);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, length]); // eslint-disable-line react-hooks/exhaustive-deps

  // A change to the demo while playing restarts the sound from here; while paused, it redraws.
  useEffect(() => {
    if (playing) play(timeRef.current);
    else follow(timeRef.current, false);
  }, [demo, cut, only, sizes]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopClock(), []);

  return { time, playing, play, pause, seek, cut, loading, sizes, list, sceneFor, aspect, videos: videos.current, urls };
}
