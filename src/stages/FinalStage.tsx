import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { engine } from "../lib/audio/engine";
import { beatAt } from "../lib/blocking";
import { cancelExport, exportMp4, ffmpegReady } from "../lib/exportVideo";
import { editedLength, editedTimeAt, lineUpPart, newEdit, partStart, segmentAt, soundtrack, split, trimAt, videoTimeAt } from "../lib/finalEdit";
import { isPlain, LOOKS, NO_LOOK, svgMatrix } from "../lib/looks";
import { buildScript, momentLabel } from "../lib/script";
import { addUploadedVideo, addVideos, videosForFinal, saveFolderName, saveToDrive, saveVideoToDrive } from "../lib/driveSync";
import type { DriveFile } from "../lib/google/drive";
import { canEdit } from "../lib/cloud";
import { DrivePicker } from "./rehearsal/DrivePicker";
import { useGoogle } from "../lib/google/auth";
import { getMedia } from "../lib/media";
import { useProject } from "../lib/store";
import type { Effect, FinalEdit, Look, Segment, Take } from "../lib/types";
import { clamp, formatPrecise, formatTime } from "../lib/util";
import { decodeVideoAudio, loudest, trusted, videoDuration } from "../lib/video";
import { EditStrip, useThumbnails } from "./final/EditStrip";
import { EffectOverlay, EffectsPanel, usePoseTrack } from "./final/Effects";
import { drawEffect } from "../lib/pose/effects";
import { canEncodeOverlay, OVERLAY_FPS, renderOverlay } from "../lib/pose/overlayVideo";
import { useLineUp } from "./video/LineUp";
import { KeysHint } from "./video/KeysHint";

// Stage 7: final edit. Take the final recording (uploaded here, or any take or rehearsal video), swap the phone's sound
// for the clean music cut (lined up by sound, part by part if the dancers restarted), trim the ends and cut out stops,
// pick a color look, and export an MP4 made in the browser by ffmpeg.wasm.

const SIZES: { label: string; height: number | null }[] = [
  { label: "720p", height: 720 },
  { label: "1080p", height: 1080 },
  { label: "Original", height: null },
];
const SLIDERS: { key: keyof Omit<Look, "preset">; label: string }[] = [
  { key: "brightness", label: "Brightness" },
  { key: "contrast", label: "Contrast" },
  { key: "saturation", label: "Color" },
  { key: "warmth", label: "Warmth" },
];
const KIND = { final: "Final recordings", undefined: "Takes from Record", rehearsal: "Rehearsal videos" } as const;

type Exporting = { kind: "idle" } | { kind: "effect"; progress: number } | { kind: "loading" } | { kind: "encoding"; progress: number } | { kind: "done"; url: string; blob: Blob; size: number; name: string } | { kind: "error"; message: string };
type DriveSave = { kind: "saving"; fraction: number } | { kind: "saved"; name: string } | { kind: "error"; message: string } | null;

export default function FinalStage({ onEditCut }: { onEditCut: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const edit = project.edit;
  const take = project.takes.find((t) => t.id === edit?.takeId) ?? null;
  const segments = edit && take ? edit.segments : [];
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const hasMusic = project.clips.length > 0;
  const [notice, setNotice] = useState<string | null>(null);
  const { syncing, lineUp } = useLineUp(setNotice);
  const setEdit = (fn: (e: FinalEdit) => FinalEdit) => commit((p) => (p.edit ? { ...p, edit: fn(p.edit) } : p));

  // ---- choosing and uploading the video ----
  const fileInput = useRef<HTMLInputElement>(null);
  const choose = (t: Take) => {
    stop();
    commit((p) => ({ ...p, edit: newEdit(t) }));
    setSelectedId(null);
  };
  // The final recording comes from this computer (kept here and saved to the dance's Drive folder) or from Drive.
  const editor = !project.share || canEdit(project.share.role);
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const link = project.drive;
  const [uploading, setUploading] = useState<number | null>(null); // fraction saved to Drive
  async function upload(files: FileList | File[] | null) {
    const file = Array.from(files ?? []).find((f) => f.type.startsWith("video/"));
    if (!file || !editor) return;
    stop();
    const added = await addUploadedVideo(file, "final");
    commit((p) => ({ ...p, edit: newEdit(added) }));
    setSelectedId(null);
    if (useProject.getState().project!.clips.length) void lineUp(added, file);
    if (!signedIn) return setNotice("The recording is only on this computer for now. Sign in with Google to save it to Drive too.");
    setUploading(0);
    try {
      await saveVideoToDrive(added, file, setUploading);
    } catch (e) {
      setNotice(`Couldn't save ${added.name} to Drive (it's kept on this computer): ${e instanceof Error ? e.message : e}`);
    } finally {
      setUploading(null);
    }
  }
  const [driveFiles, setDriveFiles] = useState<DriveFile[] | null>(null); // the picker, when open
  const [checking, setChecking] = useState(false);
  async function pickFromDrive() {
    setChecking(true);
    try {
      setDriveFiles(await videosForFinal());
    } catch (e) {
      setNotice(`Couldn't check the Drive folder: ${e instanceof Error ? e.message : e}`);
    } finally {
      setChecking(false);
    }
  }
  function takeDriveVideo(files: DriveFile[]) {
    setDriveFiles(null);
    const [added] = addVideos(files.slice(0, 1), "final");
    if (added) choose(added); // downloads, then lines up with the music
  }

  // ---- the video, its sound, and the music ----
  const video = useRef<HTMLVideoElement>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [videoSound, setVideoSound] = useState<AudioBuffer | null>(null);
  const [soundState, setSoundState] = useState<"reading" | "ready" | "failed">("reading");
  const [soundNotes, setSoundNotes] = useState<string[]>([]); // what reading the video's sound found (Sound details)
  const [cut, setCut] = useState<AudioBuffer | null>(null);
  const duration = take?.duration ?? 0;
  const thumbs = useThumbnails(url, duration);
  const [fetching, setFetching] = useState<number | null>(null); // downloading the video from Drive
  const poses = usePoseTrack(take, blob);

  useEffect(() => {
    if (!take) return;
    let made: string | null = null;
    let cancelled = false;
    setVideoSound(null);
    setSoundState("reading");
    setSoundNotes([]);
    setFetching(null);
    void getMedia(take, (f) => !cancelled && setFetching(f)).then(async (file) => {
      setFetching(null);
      if (cancelled || !file) return;
      made = URL.createObjectURL(file);
      setBlob(file);
      setUrl(made);
      setTime(0);
      // A video picked from Drive is lined up with the music once it's downloaded.
      const current = useProject.getState().project!.takes.find((t) => t.id === take.id);
      if (current?.driveId && current.synced === "unsynced" && editor) {
        const length = current.duration || (await videoDuration(file));
        if (!current.duration) commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, duration: length } : t)) }));
        if (useProject.getState().project!.clips.length) void lineUp({ ...current, duration: length }, file);
      }
      // Drive doesn't always know a video's length before it's downloaded, so its edit may have started as one
      // empty part (the whole video "cut out", nothing to play). Once the length is known, the edit keeps all of it.
      const known = useProject.getState().project!;
      const length = known.takes.find((t) => t.id === take.id)?.duration ?? 0;
      if (editor && length > 0 && known.edit?.takeId === take.id && editedLength(known.edit.segments) < 0.05) {
        commit((p) => (p.edit?.takeId === take.id ? { ...p, edit: { ...p.edit, segments: [{ id: p.edit.segments[0]?.id ?? `g_${Date.now()}`, in: 0, out: length }] } } : p));
      }
      try {
        const sound = await decodeVideoAudio(file, engine.context(), (line) => !cancelled && setSoundNotes((n) => [...n, line]));
        if (!cancelled) {
          setVideoSound(sound);
          setSoundState("ready");
        }
      } catch {
        if (!cancelled) setSoundState("failed"); // no sound track, or one nothing here can read
      }
    }).catch((e) => !cancelled && setNotice(`Couldn't download ${take.name} from Drive: ${e instanceof Error ? e.message : e}`));
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
      setBlob(null);
    };
  }, [take?.id, take?.fileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // The music cut, rendered once (again if the cut changes).
  const cutKey = JSON.stringify([project.clips, project.sources.map((s) => s.id), project.eq, project.masterGainDb]);
  useEffect(() => {
    if (!hasMusic) return setCut(null);
    let cancelled = false;
    const timer = window.setTimeout(() => void engine.render(useProject.getState().project!).then((b) => !cancelled && setCut(b)), 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cutKey, hasMusic]);

  const sound = edit?.sound ?? "music";
  const track = useMemo(() => {
    if (!take || !segments.length) return null;
    if (sound === "music") return cut ? soundtrack(segments, cut, (s, t) => partStart(s, take) + t) : null;
    return soundtrack(segments, videoSound, (_, t) => t);
  }, [take, segments, sound, cut, videoSound]);

  // For Sound details: how loud the video's sound and what's playing are (worked out once, not every frame).
  const levels = useMemo(() => ({ sound: videoSound ? loudest(videoSound) : 0, track: track ? loudest(track) : 0 }), [videoSound, track]);

  // ---- playing: the sound is the clock, and the video follows it (jumping over what's cut out) ----
  const player = useRef<{ node: AudioBufferSourceNode; at: number; from: number } | null>(null);
  const stopSound = () => {
    if (!player.current) return;
    player.current.node.onended = null;
    player.current.node.stop();
    player.current = null;
  };
  const stop = () => {
    stopSound();
    video.current?.pause();
    setPlaying(false);
  };
  const play = () => {
    const v = video.current;
    if (!v || !track || !segments.length) return;
    let t = v.currentTime;
    if (!segmentAt(segments, t)) t = segments.find((s) => s.in > t)?.in ?? segments[0].in;
    const from = editedTimeAt(segments, t);
    if (from >= editedLength(segments) - 0.05) t = segments[0].in;
    const ctx = engine.context();
    void ctx.resume();
    stopSound();
    const node = ctx.createBufferSource();
    node.buffer = track;
    node.connect(ctx.destination);
    const start = editedTimeAt(segments, t);
    node.start(0, start);
    node.onended = () => stop();
    player.current = { node, at: ctx.currentTime, from: start };
    v.currentTime = t;
    void v.play();
    setPlaying(true);
  };
  const toggle = () => (playing ? stop() : play());

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const loop = () => {
      const v = video.current;
      const p = player.current;
      if (v && p) {
        const edited = p.from + (engine.context().currentTime - p.at);
        const expected = videoTimeAt(segments, edited);
        if (Math.abs(v.currentTime - expected) > 0.12) v.currentTime = expected;
        setTime(v.currentTime);
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [playing, segments]);

  // A change to what's playing (parts, sound) restarts the sound from here.
  useEffect(() => {
    if (playing) play();
  }, [track]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => stopSound(), []);

  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    const target = clamp(t, 0, duration);
    v.currentTime = target;
    setTime(target);
    if (playing) play();
  };

  // ---- editing the parts ----
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = segments.find((s) => s.id === selectedId) ?? null;
  const setSegments = (fn: (s: Segment[]) => Segment[]) => setEdit((e) => ({ ...e, segments: fn(e.segments) }));
  const removePart = (id: string) => {
    if (segments.length < 2) return setNotice("This is the only part left. Drag its ends to trim it instead.");
    setSegments((s) => s.filter((x) => x.id !== id));
    setSelectedId(null);
  };
  const inGap = take && segments.length > 0 && !segmentAt(segments, time);

  // Lining the music up: the whole video, or one part on its own (after the dancers stopped and restarted the music).
  const target = selected && segments.length > 1 ? selected : null;
  const offset = take ? (target ? partStart(target, take) : take.start) : 0;
  const begins = offset + (target?.in ?? 0); // where the part (or the video) begins in the music cut
  const nudge = (delta: number) => {
    if (!take) return;
    if (target) setSegments((s) => s.map((x) => (x.id === target.id ? { ...x, start: Math.round((partStart(x, take) + delta) * 100) / 100 } : x)));
    else commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, start: Math.round((t.start + delta) * 100) / 100, synced: "manual" } : t)) }));
  };
  const [partSyncing, setPartSyncing] = useState(false);
  const lineUpTarget = async () => {
    if (!take) return;
    if (!target) return void lineUp(take);
    if (!videoSound || !cut) return setNotice("The video's sound isn't ready yet. Try again in a moment.");
    setPartSyncing(true);
    await new Promise((r) => setTimeout(r, 20));
    const result = lineUpPart(videoSound, cut, target);
    setPartSyncing(false);
    if (!trusted(result)) return setNotice("Couldn't find a clear match for this part's sound. Line it up by hand with the buttons.");
    setSegments((s) => s.map((x) => (x.id === target.id ? { ...x, start: Math.round(result.start * 100) / 100 } : x)));
    setNotice("Lined this part up by its sound.");
  };
  const ticks = take && sound === "music" && hasMusic
    ? segments.flatMap((s) => blocks.filter((b) => b.number !== null).map((b) => ({ t: b.start - partStart(s, take), n: b.number! })).filter((k) => k.t >= s.in && k.t < s.out))
    : [];
  const where = take && hasMusic && sound === "music" ? (() => {
    const s = segmentAt(segments, time);
    if (!s) return "";
    const at = partStart(s, take) + time;
    return at >= 0 ? momentLabel(blocks, project.countsPerPhrase, at) : "Before the music";
  })() : "";

  // ---- the look ----
  const look = edit?.look ?? NO_LOOK;
  const [compare, setCompare] = useState(false);
  const setLook = (next: Look) => setEdit((e) => ({ ...e, look: next }));
  const lookDrag = useRef(false);

  // ---- the effect that follows the dancers ----
  const effect = edit?.effect ?? null;
  const setEffect = (next: Effect | null, live = false) => {
    if (live) useProject.getState().update((p) => (p.edit ? { ...p, edit: { ...p.edit, effect: next } } : p));
    else setEdit((e) => ({ ...e, effect: next }));
  };

  // ---- exporting ----
  const [size, setSize] = useState<number | null>(720);
  const [exporting, setExporting] = useState<Exporting>({ kind: "idle" });
  useEffect(() => () => { if (exporting.kind === "done") URL.revokeObjectURL(exporting.url); }, [exporting]);
  const [driveSave, setDriveSave] = useState<DriveSave>(null);
  const exportToDrive = async (out: Blob, name: string) => {
    setDriveSave({ kind: "saving", fraction: 0 });
    try {
      const file = await saveToDrive(out, name, "final", (fraction) => setDriveSave({ kind: "saving", fraction }));
      setDriveSave({ kind: "saved", name: file.name });
    } catch (e) {
      setDriveSave({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  };
  const exportRun = useRef(0); // which export is running (cancelling or starting another stops the effect's frames)
  const withEffect = Boolean(effect && poses.track);
  const startExport = async (toDrive = false) => {
    if (!blob || !track || !edit) return;
    stop();
    const run = ++exportRun.current;
    try {
      // The effect first: its frames, drawn at the export's size (at most 1080p; ffmpeg scales it to the video).
      let overlay: { h264: Uint8Array; fps: number } | null = null;
      const poseTrack = poses.track;
      if (effect && poseTrack) {
        if (!canEncodeOverlay()) throw new Error("This browser can't add the effect to the export. Try Chrome or Edge, or turn the effect off.");
        setExporting({ kind: "effect", progress: 0 });
        const vw = video.current?.videoWidth || poseTrack.width, vh = video.current?.videoHeight || poseTrack.height;
        const h = Math.min(size ?? vh, vh, 1080);
        const w = Math.round((h * vw) / vh);
        const h264 = await renderOverlay({
          width: w,
          height: h,
          seconds: total,
          draw: (g, t) => drawEffect(g, poseTrack, effect, videoTimeAt(segments, t), { x: 0, y: 0, w: w - (w % 2), h: h - (h % 2) }),
          onProgress: (progress) => exportRun.current === run && setExporting({ kind: "effect", progress }),
          isCancelled: () => exportRun.current !== run,
        });
        if (!h264) return;
        overlay = { h264, fps: OVERLAY_FPS };
      }
      if (exportRun.current !== run) return;
      setExporting({ kind: ffmpegReady() ? "encoding" : "loading", progress: 0 } as Exporting);
      const out = await exportMp4({
        video: blob,
        segments,
        look,
        sound: track,
        height: size,
        overlay,
        onStage: (stage) => setExporting((x) => (x.kind === "idle" ? x : stage === "loading" ? { kind: "loading" } : { kind: "encoding", progress: 0 })),
        onProgress: (progress) => setExporting((x) => (x.kind === "encoding" ? { kind: "encoding", progress } : x)),
      });
      setExporting({ kind: "done", url: URL.createObjectURL(out), blob: out, size: out.size, name: `${project.name}.mp4` });
      setDriveSave(null);
      if (toDrive) void exportToDrive(out, `${project.name}.mp4`);
    } catch (e) {
      setExporting((x) => (x.kind === "idle" ? x : { kind: "error", message: e instanceof Error && !/terminate/i.test(e.message) ? e.message : "The export stopped." }));
    }
  };

  // Keys: space plays, S splits, ⌫ removes a part, I/O trim to the playhead, ←/→ step (shift: a second).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey || !take) return;
      const key = e.key.toLowerCase();
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        toggle();
      } else if (key === "s") {
        setSegments((s) => split(s, time));
      } else if ((e.key === "Backspace" || e.key === "Delete") && selectedId) {
        e.preventDefault();
        removePart(selectedId);
      } else if (key === "i" || key === "o") {
        setSegments((s) => trimAt(s, time, key === "o"));
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        stop();
        seek(time + (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 1 : 1 / 30));
      } else if (e.key === "Escape") {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const total = editedLength(segments);
  const videos = project.takes;
  const busy = exporting.kind === "effect" || exporting.kind === "loading" || exporting.kind === "encoding";

  const picker = (
    <div className="final-picker">
      {(["final", "undefined", "rehearsal"] as const).map((kind) => {
        const list = videos.filter((t) => String(t.kind) === kind);
        if (!list.length) return null;
        return (
          <div key={kind}>
            <h4 className="muted small">{KIND[kind]}</h4>
            {[...list].reverse().map((t) => (
              <button key={t.id} className={`final-pick${t.id === take?.id ? " selected" : ""}`} onClick={() => t.id !== take?.id && choose(t)}>
                <span>{t.name}</span><span className="muted small">{formatTime(t.duration)}</span>
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );

  return (
    <main className="stage final-stage" onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()} onDrop={(e) => { e.preventDefault(); void upload(e.dataTransfer.files); }}>
      <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
        <filter id="final-look" colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={svgMatrix(look)} /></filter>
      </svg>
      {driveFiles && <DrivePicker single where="the dance" folderName={link ? link.folderName : "Your Google Drive (newest first)"} files={driveFiles} onAdd={takeDriveVideo} onClose={() => setDriveFiles(null)} />}
      <input ref={fileInput} type="file" accept="video/*" hidden onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />

      <div className="final-body">
        <section className="final-main">
          {take ? (
            <>
              <div className="final-video">
                {fetching !== null && !url && (
                  <div className="rh-loading">
                    <p className="small">Downloading from Drive… {Math.round(fetching * 100)}%</p>
                    <div className="rh-progress-bar"><div style={{ width: `${fetching * 100}%` }} /></div>
                  </div>
                )}
                {url && (
                  <video
                    ref={video}
                    src={url}
                    muted
                    playsInline
                    style={{ filter: compare || isPlain(look) ? undefined : "url(#final-look)" }}
                    onSeeked={(e) => !playing && setTime(e.currentTarget.currentTime)}
                    onClick={toggle}
                  />
                )}
                {url && <EffectOverlay video={video} track={poses.track} effect={effect} />}
                {inGap && <div className="final-gap-note">Cut out</div>}
                {where && <span className="rh-where">{where}</span>}
                {compare && <span className="final-compare-note">Before</span>}
              </div>
              <div className="record-controls" data-tour="final-tools">
                <button className="play-btn" title={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause (Space)" : "Play (Space)"} aria-keyshortcuts="Space" onClick={toggle} disabled={!track}><Icon name={playing ? "pause" : "play"} /></button>
                <span className="time final-time">{formatTime(editedTimeAt(segments, time))} / {formatTime(total)}</span>
                <span className="muted small final-where">{segments.length > 1 ? `${segments.length} parts` : "1 part"} · at {formatPrecise(time)} in the video</span>
                <span className="grow" />
                <button className="btn btn-sm" onClick={() => setSegments((s) => split(s, time))} title="Split the part at the playhead (S)"><Icon name="scissors" size={15} /> Split <kbd>S</kbd></button>
                <button className="btn btn-sm" onClick={() => setSegments((s) => trimAt(s, time, false))} title="Cut everything before the playhead (I)">Start here <kbd>I</kbd></button>
                <button className="btn btn-sm" onClick={() => setSegments((s) => trimAt(s, time, true))} title="Cut everything after the playhead (O)">End here <kbd>O</kbd></button>
                <button className="btn btn-sm btn-ghost btn-danger" disabled={!selected || segments.length < 2} onClick={() => selected && removePart(selected.id)} title="Cut out the selected part (⌫)"><Icon name="trash" size={14} /> Cut out part <kbd>⌫</kbd></button>
                <KeysHint keys={[
                  { keys: ["Space"], what: "Play or pause" },
                  { keys: ["←", "→"], what: "One frame back or forward" },
                  { keys: ["Shift", "←", "→"], what: "One second back or forward" },
                  { keys: ["S"], what: "Split the part at the playhead" },
                  { keys: ["I"], what: "Start here (cut everything before)" },
                  { keys: ["O"], what: "End here (cut everything after)" },
                  { keys: ["⌫"], what: "Cut out the selected part" },
                  { keys: ["Esc"], what: "Unselect the part" },
                ]} />
              </div>
              <EditStrip duration={duration} segments={segments} time={time} selectedId={selectedId} thumbs={thumbs} ticks={ticks} countsPerPhrase={project.countsPerPhrase} onSeek={(t) => seek(t)} onSelect={setSelectedId} />
              <p className="muted small final-help">Split (S) where the dancers stopped, click the stop and cut it out (⌫). Drag a part's ends to trim. Gold lines are where each {project.countsPerPhrase}-count starts in the music.</p>
            </>
          ) : (
            <div className="final-empty" data-tour="final-upload">
              <button className="dropzone rh-drop" disabled={!editor} onClick={() => fileInput.current?.click()}>
                <span className="dropzone-icon"><Icon name="cloud" size={30} /></span>
                <strong>{editor ? "Upload the final recording" : "No final edit yet"}</strong>
                <span className="muted">{editor ? `Drop a video here or click to choose${signedIn ? " (it's saved to Drive too)" : ""}. The phone's sound is swapped for your clean music cut, lined up automatically.` : "The choreographer hasn't started the final edit."}</span>
              </button>
              {editor && signedIn && <button className="btn" disabled={checking} onClick={() => void pickFromDrive()}><Icon name="drive" size={15} /> {checking ? "Checking Drive…" : "Pick from Drive"}</button>}
              {videos.length > 0 && <><p className="muted small">Or edit a video you already have:</p>{picker}</>}
            </div>
          )}
          {notice && <p className="hint record-notice">{notice} <button className="link" onClick={() => setNotice(null)}>OK</button></p>}
        </section>

        {take && edit && (
          <aside className="final-panel">
            <section className="panel-section" data-tour="final-video">
              <h3>Video</h3>
              <details className="final-choose">
                <summary><strong>{take.name}</strong> <span className="muted small">{formatTime(take.duration)} · change</span></summary>
                {picker}
              </details>
              {editor && (
                <div className="row">
                  <button className="btn btn-sm" onClick={() => fileInput.current?.click()}><Icon name="cloud" size={15} /> Upload from device</button>
                  {signedIn && <button className="btn btn-sm" disabled={checking} onClick={() => void pickFromDrive()}><Icon name="drive" size={15} /> {checking ? "Checking…" : "Pick from Drive"}</button>}
                </div>
              )}
              {uploading !== null && <div className="rh-progress"><span className="muted small">Saving to Drive… {Math.round(uploading * 100)}%</span><div className="rh-progress-bar"><div style={{ width: `${uploading * 100}%` }} /></div></div>}
            </section>

            <section className="panel-section" data-tour="final-sound">
              <h3>Sound <Info side="left">Phone audio sounds tinny and echoey. "Clean music cut" swaps it for your music cut, lined up with the video by matching their sounds.</Info></h3>
              <div className="seg" role="group" aria-label="Sound">
                <button aria-pressed={sound === "music"} disabled={!hasMusic} onClick={() => setEdit((e) => ({ ...e, sound: "music" }))}>Clean music cut</button>
                <button aria-pressed={sound === "video"} onClick={() => setEdit((e) => ({ ...e, sound: "video" }))}>Video's sound</button>
              </div>
              {sound === "video" && soundState === "reading" && <p className="muted small">Reading the video's sound… (a long video takes a moment; it plays silently until then)</p>}
              {sound === "video" && soundState === "failed" && <p className="muted small">Groovy couldn't read this video's sound, so it plays silently. Use the clean music cut, or try the video saved again from your phone's camera roll.</p>}
              {sound === "video" && take && (
                <details className="sound-details small">
                  <summary>Sound details</summary>
                  <ul>
                    {soundNotes.map((line, i) => <li key={i}>{line}</li>)}
                    <li>Status: {soundState}{videoSound ? `, ${videoSound.duration.toFixed(1)} s, loudest ${levels.sound.toFixed(3)}` : ""}</li>
                    <li>Playing: {track ? `${track.duration.toFixed(1)} s, loudest ${levels.track.toFixed(3)}` : "nothing"}; sound output {engine.context().state}, {engine.context().sampleRate} Hz</li>
                  </ul>
                  <button className="btn btn-sm btn-ghost" onClick={() => void navigator.clipboard.writeText([...soundNotes, `Status: ${soundState}`, `Playing: ${track ? `${track.duration.toFixed(1)} s, loudest ${levels.track.toFixed(3)}` : "nothing"}; ${engine.context().state}, ${engine.context().sampleRate} Hz`, navigator.userAgent].join("\n"))}>Copy</button>
                </details>
              )}
              {!hasMusic && <p className="muted small">There's no music cut yet. <button className="link" onClick={onEditCut}>Make one</button> to swap it in.</p>}
              {sound === "music" && hasMusic && (
                <>
                  <p className="small">
                    {target ? "This part" : "The video"} starts {begins < 0 ? <><strong>{Math.abs(begins).toFixed(1)} s before</strong> the music</> : <>at <strong>{momentLabel(blocks, project.countsPerPhrase, begins) || formatTime(begins)}</strong></>}
                    <span className="muted"> ({syncing === take.id || partSyncing ? "lining up…" : target ? (target.start === undefined ? "same as the video" : "lined up on its own") : { recorded: "recorded with the music", auto: "lined up by sound", manual: "lined up by hand", unsynced: "not lined up yet" }[take.synced]})</span>
                  </p>
                  <div className="row">
                    <div className="nudge-pair" role="group" aria-label="Move by a count">
                      <button className="btn btn-sm" title="Move the video one count earlier against the music" onClick={() => nudge(-beatAt(project, Math.max(0, begins)))}>−1 count</button>
                      <button className="btn btn-sm" title="Move the video one count later against the music" onClick={() => nudge(beatAt(project, Math.max(0, begins)))}>+1 count</button>
                    </div>
                    <div className="nudge-pair" role="group" aria-label="Move by a tenth of a second">
                      <button className="btn btn-sm" title="Move the video a tenth of a second earlier against the music" onClick={() => nudge(-0.1)}>−0.1 s</button>
                      <button className="btn btn-sm" title="Move the video a tenth of a second later against the music" onClick={() => nudge(0.1)}>+0.1 s</button>
                    </div>
                  </div>
                  <div className="row">
                    <button className="btn btn-sm" disabled={syncing !== null || partSyncing} onClick={() => void lineUpTarget()}>Line up {target ? "this part" : "the video"} by sound</button>
                    <Info side="left">Groovy listens to the video's sound and finds where it matches the music cut. If the dancers restarted the music, select a part in the strip and line it up on its own.</Info>
                    {target?.start !== undefined && <button className="btn btn-sm btn-ghost" onClick={() => setSegments((s) => s.map((x) => (x.id === target.id ? { ...x, start: undefined } : x)))}>Same as the video</button>}
                  </div>
                  {segments.length > 1 && !target && <p className="muted small">If the dancers restarted the music, select a part to line it up on its own.</p>}
                </>
              )}
            </section>

            <section className="panel-section" data-tour="final-look">
              <h3>Look <Info side="left">Color looks change the whole video's color. Pick one, then fine-tune with the sliders (double-click a slider to reset it). Hold "Hold to see before" to compare.</Info></h3>
              <div className="look-presets">
                {LOOKS.map((l) => (
                  <button key={l.id} className={`look-chip${look.preset === l.id ? " on" : ""}`} onClick={() => setLook({ preset: l.id, ...l.look })}>
                    <span className="look-swatch" style={{ filter: l.id === "none" ? undefined : `url(#look-${l.id})` }} />
                    {l.label}
                    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true"><filter id={`look-${l.id}`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values={svgMatrix({ preset: l.id, ...l.look })} /></filter></svg>
                  </button>
                ))}
              </div>
              {SLIDERS.map(({ key, label }) => (
                <label key={key} className="look-slider">
                  <span>{label}</span>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    value={Math.round(look[key] * 100)}
                    onPointerDown={() => { useProject.getState().checkpoint(); lookDrag.current = true; }}
                    onPointerUp={() => (lookDrag.current = false)}
                    onChange={(e) => {
                      const next = { ...look, preset: "custom", [key]: Number(e.target.value) / 100 };
                      if (lookDrag.current) useProject.getState().update((p) => (p.edit ? { ...p, edit: { ...p.edit, look: next } } : p));
                      else setLook(next);
                    }}
                    onDoubleClick={() => setLook({ ...look, preset: "custom", [key]: 0 })}
                  />
                  <span className="muted small">{Math.round(look[key] * 100)}</span>
                </label>
              ))}
              <button className="btn btn-sm" onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} disabled={isPlain(look)}>Hold to see before</button>
            </section>

            <EffectsPanel effect={effect} setEffect={setEffect} time={time} duration={duration} poses={poses} editor={editor} />

            <section className="panel-section" data-tour="final-export">
              <h3>Export <Info side="left">720p makes a smaller file that's quick to send; 1080p is sharper for Instagram or YouTube. Original keeps the video's own size.</Info></h3>
              <div className="seg" role="group" aria-label="Size">
                {SIZES.map((s) => <button key={s.label} aria-pressed={size === s.height} disabled={busy} onClick={() => setSize(s.height)}>{s.label}</button>)}
              </div>
              {exporting.kind === "idle" || exporting.kind === "error" || exporting.kind === "done" ? (
                <div className="row">
                  <button className="btn btn-primary" disabled={!track || !blob} onClick={() => void startExport()}><Icon name="download" size={16} /> Export MP4 ({formatTime(total)})</button>
                  {signedIn && <button className="btn" disabled={!track || !blob || driveSave?.kind === "saving"} title={`Export, then save the MP4 to ${saveFolderName("final")}`} onClick={() => void startExport(true)}><Icon name="drive" size={16} /> Export and save to Drive</button>}
                </div>
              ) : (
                <div className="export-progress">
                  <div className="export-bar"><div style={{ width: `${exporting.kind === "encoding" || exporting.kind === "effect" ? exporting.progress * 100 : 0}%` }} /></div>
                  <p className="muted small">{exporting.kind === "effect" ? `Drawing the effect… ${Math.round(exporting.progress * 100)}% (then the video)` : exporting.kind === "loading" ? "Loading the video engine (about 31 MB, only the first time)…" : `Making the video… ${Math.round(exporting.progress * 100)}%`}</p>
                  <button className="btn btn-sm btn-ghost" onClick={() => { exportRun.current++; cancelExport(); setExporting({ kind: "idle" }); }}>Cancel</button>
                </div>
              )}
              {exporting.kind === "done" && (
                <a className="btn btn-sm export-done" href={exporting.url} download={exporting.name}><Icon name="download" size={15} /> Download {exporting.name} ({(exporting.size / 1e6).toFixed(1)} MB)</a>
              )}
              {exporting.kind === "done" && signedIn && (
                driveSave?.kind === "saving" ? <p className="muted small">Saving to Drive… {Math.round(driveSave.fraction * 100)}%</p>
                  : driveSave?.kind === "saved" ? <p className="small">Saved “{driveSave.name}” to {saveFolderName("final")}.</p>
                  : <button className="btn btn-sm" onClick={() => void exportToDrive(exporting.blob, exporting.name)}><Icon name="drive" size={15} /> Save to Drive</button>
              )}
              {exporting.kind === "done" && driveSave?.kind === "error" && (
                <p className="small export-error">Couldn't save to Drive: {driveSave.message}</p>
              )}
              {exporting.kind === "error" && <p className="small export-error">{exporting.message}</p>}
              {!signedIn && <p className="muted small">Sign in with Google (the Drive button at the top) to save the video to Drive too.</p>}
              <p className="muted small">Made in this browser; it's only uploaded if you save it to Drive. Longer and bigger videos take a while.</p>
              {effect && !withEffect && <p className="muted small">The effect isn't in the export until the dancers are found (under Effects).</p>}
              {withEffect && <p className="muted small">The effect is drawn in first, then the video is made, so it takes a little longer.</p>}
            </section>
          </aside>
        )}
      </div>
    </main>
  );
}
