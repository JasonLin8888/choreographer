import { useEffect, useRef, useState } from "react";
import { engine } from "../../lib/audio/engine";
import { useProject } from "../../lib/store";
import { recordingMime, videoDuration } from "../../lib/video";

// Filming with the camera, shared by Record and Rehearsal's small Record button: a countdown with beeps, then the
// camera's picture with the music cut recorded straight from the app (and the microphone, if asked), so the video
// lines up with the counts exactly.

export const COUNTDOWNS = [0, 3, 5, 10];

export type Rec = { kind: "idle" } | { kind: "countdown"; left: number } | { kind: "recording"; since: number } | { kind: "saving" };

// What a finished recording hands back: the video, where in the music cut it starts, and how long it is.
export type Recording = { blob: Blob; start: number; length: number; withMusic: boolean };

export function useCamera(on: boolean) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    let cancelled = false;
    let current: MediaStream | null = null;
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        current = s;
        setStream(s);
        setError(null);
      })
      .catch((e: Error) => setError(e.name === "NotAllowedError" ? "The browser wasn't allowed to use the camera. Allow it in the address bar, then try again." : "No camera found."));
    if (!navigator.mediaDevices) setError("This browser can't use a camera here.");
    return () => {
      cancelled = true;
      current?.getTracks().forEach((t) => t.stop());
      setStream(null);
    };
  }, [on]);
  return { stream, error };
}

export function beep(high: boolean) {
  const ctx = engine.context();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.frequency.value = high ? 1320 : 880;
  gain.gain.setValueAtTime(0.0001, ctx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.15);
  osc.connect(gain).connect(ctx.destination);
  osc.start();
  osc.stop(ctx.currentTime + 0.2);
}

// stopWithMusic: the music ending stops the recording. Off, it keeps going until Stop (for dancing on past the music).
type Options = { camera: MediaStream; from: number; countdown: number; withMic: boolean; withMusic?: boolean; stopWithMusic?: boolean };

export function useRecorder(onDone: (recording: Recording) => void | Promise<void>, onNotice: (notice: string) => void) {
  const [rec, setRec] = useState<Rec>({ kind: "idle" });
  const done = useRef(onDone);
  done.current = onDone;
  const recorder = useRef<{ media: MediaRecorder; chunks: Blob[]; start: number; began: number; stopMic: () => void; mic: MediaStream | null; withMusic: boolean; stopWithMusic: boolean } | null>(null);
  const timers = useRef<number[]>([]);

  async function start({ camera, from, countdown, withMic, withMusic = true, stopWithMusic = true }: Options) {
    const project = useProject.getState().project!;
    engine.pause();
    engine.setRate(project, 1);
    let mic: MediaStream | null = null;
    if (withMic) {
      try {
        mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true } });
      } catch {
        onNotice(withMusic ? "The microphone wasn't allowed, so this video has the music only." : "The microphone wasn't allowed, so this video has no sound.");
      }
    }
    const go = () => {
      const { stream: music, stop: stopMic } = engine.recordStream(mic ?? undefined);
      const mixed = new MediaStream([...camera.getVideoTracks(), ...music.getAudioTracks()]);
      const mime = recordingMime();
      const media = new MediaRecorder(mixed, mime ? { mimeType: mime, videoBitsPerSecond: 5_000_000 } : undefined);
      const state = { media, chunks: [] as Blob[], start: from, began: 0, stopMic, mic, withMusic, stopWithMusic };
      recorder.current = state;
      media.ondataavailable = (e) => e.data.size && state.chunks.push(e.data);
      media.onstart = () => {
        state.began = performance.now();
        state.start = engine.playing ? engine.position() : from;
      };
      media.onstop = () => void save(state);
      if (withMusic) engine.play(useProject.getState().project!, from);
      media.start(1000);
      setRec({ kind: "recording", since: Date.now() });
    };
    if (!countdown) return go();
    setRec({ kind: "countdown", left: countdown });
    beep(false);
    for (let i = 1; i <= countdown; i++) {
      timers.current.push(window.setTimeout(() => {
        if (i === countdown) {
          beep(true);
          go();
        } else {
          beep(false);
          setRec({ kind: "countdown", left: countdown - i });
        }
      }, i * 1000));
    }
  }

  function stop() {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    const state = recorder.current;
    if (state && state.media.state !== "inactive") {
      setRec({ kind: "saving" });
      state.media.stop(); // before pausing the music, which would call stop() again
      engine.pause();
      return;
    }
    engine.pause();
    if (!state) setRec({ kind: "idle" });
  }

  async function save(state: NonNullable<typeof recorder.current>) {
    state.stopMic();
    state.mic?.getTracks().forEach((t) => t.stop());
    recorder.current = null;
    const blob = new Blob(state.chunks, { type: state.media.mimeType || "video/webm" });
    const measured = (performance.now() - state.began) / 1000;
    const length = (await videoDuration(blob)) || measured;
    try {
      await done.current({ blob, start: state.start, length, withMusic: state.withMusic });
    } finally {
      setRec({ kind: "idle" });
    }
  }

  // The music ending stops the recording (when the music is part of it, and that's wanted).
  useEffect(() => {
    if (rec.kind !== "recording") return;
    const since = rec.since;
    const unsubscribe = engine.subscribe(() => {
      if (!engine.playing && recorder.current?.withMusic && recorder.current.stopWithMusic && recorder.current.media.state === "recording" && Date.now() - since > 500) stop();
    });
    return () => void unsubscribe();
  }, [rec]); // eslint-disable-line react-hooks/exhaustive-deps

  // Leaving mid-recording stops cleanly.
  useEffect(() => () => {
    timers.current.forEach(clearTimeout);
    const state = recorder.current;
    if (state && state.media.state !== "inactive") state.media.stop();
  }, []);

  return { rec, start, stop };
}
