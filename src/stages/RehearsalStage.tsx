import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../components/Icon";
import { Info } from "../components/Info";
import { AiRepliesSwitch } from "../components/AskGroovy";
import { engine } from "../lib/audio/engine";
import { getAuthor, setAuthor } from "../lib/author";
import { EVERYONE, isAbout, taggables, taggedIds } from "../lib/comments";
import { useMyDancer } from "../lib/me";
import { dancerLabels, phaseAt, shownAt, stageSizeOf, timeFormations } from "../lib/blocking";
import { timelineDuration } from "../lib/counts";
import { addUploadedVideo, addVideos, hideFromApp, newVideos, saveVideoToDrive } from "../lib/driveSync";
import type { DriveFile } from "../lib/google/drive";
import { DrivePicker } from "./rehearsal/DrivePicker";
import { useGoogle } from "../lib/google/auth";
import { canComment, canEdit, lastEditOf, useSync } from "../lib/cloud";
import { editedLabel } from "../components/HistoryPanel";
import { dropLocalCopy, getMedia, hasLocalCopy } from "../lib/media";
import { buildScript, momentLabel } from "../lib/script";
import { deleteFile } from "../lib/storage";
import { useProject } from "../lib/store";
import type { Comment, Mark, Reply, Take } from "../lib/types";
import { clamp, formatPrecise, formatTime, relativeDate, uid, SPEEDS, speedLabel } from "../lib/util";
import { extensionFor, videoDuration } from "../lib/video";
import { CommentCard, TagInput } from "./rehearsal/CommentCard";
import { DrawingLayer, MARK_COLORS, pictureRect, type Rect, type Tool } from "./rehearsal/Drawing";
import { StageView } from "./blocking/StageView";
import { usePlans } from "./blocking/usePlans";
import { LineUpControls, useLineUp } from "./video/LineUp";
import { KeysHint } from "./video/KeysHint";
import { RecordRehearsal } from "./rehearsal/RecordRehearsal";

// Stage 6: rehearsal. Upload rehearsal videos, lined up with the music cut by their sound, and leave comments on exact
// frames, like frame.io: each one can have a drawing on the frame (arrow, circle, freehand), tag dancers ("@Amy arms
// higher"), get replies, and be checked off as fixed, so cleaning notes become a checklist. Every comment also shows the
// count it lands on.

const TOOLS: { id: Tool; label: string; key: string }[] = [
  { id: "arrow", label: "Arrow", key: "A" },
  { id: "circle", label: "Circle", key: "O" },
  { id: "pen", label: "Pen", key: "P" },
];
type Filter = "open" | "fixed" | "all";
// Whether the browser says exactly which frame is on screen.
const FRAME_CALLBACKS = typeof HTMLVideoElement !== "undefined" && "requestVideoFrameCallback" in HTMLVideoElement.prototype;

export default function RehearsalStage({ onNext }: { onNext: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const videos = useMemo(() => project.takes.filter((t) => t.kind === "rehearsal"), [project.takes]);
  const [videoId, setVideoId] = useState<string | null>(videos[videos.length - 1]?.id ?? null);
  const take = videos.find((t) => t.id === videoId) ?? null;
  // The list, grouped by the Drive folder each video is in, newest first; the groups are in order of their newest video.
  const groups = useMemo(() => {
    const byFolder = new Map<string, Take[]>();
    for (const t of [...videos].sort((a, b) => b.createdAt - a.createdAt)) byFolder.set(t.folder ?? "", [...(byFolder.get(t.folder ?? "") ?? []), t]);
    return [...byFolder].map(([folder, list]) => ({ folder, list }));
  }, [videos]);
  const [openFolders, setOpenFolders] = useState(() => new Set([groups[0]?.folder ?? "", take?.folder ?? ""]));
  const toggleFolder = (folder: string) => setOpenFolders((open) => { const next = new Set(open); if (!next.delete(folder)) next.add(folder); return next; });
  useEffect(() => {
    const folder = take?.folder ?? "";
    setOpenFolders((open) => (open.has(folder) ? open : new Set(open).add(folder)));
  }, [take?.folder]);
  // When the first videos arrive (say, from Drive after linking), open the newest folder.
  useEffect(() => {
    if (groups.length && !groups.some((g) => openFolders.has(g.folder))) setOpenFolders((open) => new Set(open).add(groups[0].folder));
  }, [groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocks = useMemo(() => buildScript(project), [project.clips, project.sources, project.countsPerPhrase]); // eslint-disable-line react-hooks/exhaustive-deps
  const cutLength = timelineDuration(project);
  const [notice, setNotice] = useState<string | null>(null);
  const { syncing, lineUp } = useLineUp(setNotice);
  const [author, setAuthorState] = useState(getAuthor);
  // In a shared dance, people write as their Google account, and what they may do depends on their role.
  const share = project.share ?? null;
  const googleUser = useGoogle((s) => s.session?.user);
  const myEmail = share ? googleUser?.email.toLowerCase() : undefined;
  const me = share ? googleUser?.name ?? "Me" : author.trim() || "Choreographer";
  const editor = canEdit(share?.role);
  const history = useSync((s) => s.history);
  const commenter = canComment(share?.role) && (!share || Boolean(myEmail));
  const may = (c: Comment) => {
    const mine = !share || c.authorEmail === myEmail;
    return {
      fix: editor,
      change: editor || (commenter && mine),
      reply: commenter, // dancers reply to any comment: they give each other feedback too
      deleteReply: (r: Reply) => editor || (Boolean(myEmail) && r.authorEmail === myEmail),
    };
  };

  useEffect(() => () => engine.pause(), []);

  // ---- Google Drive: the linked folder's videos ----
  const signedIn = useGoogle((s) => Boolean(s.session) && !s.expired);
  const link = project.drive;
  const [checking, setChecking] = useState(false);
  const [available, setAvailable] = useState<DriveFile[]>([]); // the folder's videos not in Rehearsal yet
  const [picking, setPicking] = useState(false);
  const [uploads, setUploads] = useState<Record<string, number>>({}); // take id → fraction uploaded to Drive
  async function checkDrive(open = false) {
    setChecking(true);
    try {
      setAvailable(await newVideos());
      if (open) setPicking(true);
    } catch (e) {
      setNotice(`Couldn't check the Drive folder: ${e instanceof Error ? e.message : e}`);
    } finally {
      setChecking(false);
    }
  }
  useEffect(() => {
    if (link && signedIn && editor) void checkDrive();
  }, [link?.folderId, signedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  async function sendToDrive(target: Take, blob: Blob) {
    setUploads((u) => ({ ...u, [target.id]: 0 }));
    try {
      await saveVideoToDrive(target, blob, (f) => setUploads((u) => ({ ...u, [target.id]: f })));
    } catch (e) {
      setNotice(`Couldn't save ${target.name} to Drive (it's kept on this computer): ${e instanceof Error ? e.message : e}`);
    } finally {
      setUploads(({ [target.id]: _, ...rest }) => rest);
    }
  }

  // Videos from this computer are kept here at once and saved to the Drive folder, so everyone can watch them.
  const fileInput = useRef<HTMLInputElement>(null);
  async function uploadVideos(files: FileList | File[] | null) {
    const list = Array.from(files ?? []).filter((f) => f.type.startsWith("video/"));
    for (const [i, file] of list.entries()) {
      const added = await addUploadedVideo(file, "rehearsal");
      if (i === 0) setVideoId(added.id);
      if (useProject.getState().project!.clips.length) void lineUp(added, file);
      if (signedIn) void sendToDrive(added, file);
    }
    if (list.length && !signedIn) setNotice(`${list.length > 1 ? "These videos are" : "This video is"} only on this computer for now. Sign in with Google, then use “Save to Drive”.`);
  }

  // The small Record button: film a rehearsal here with the camera.
  const [recording, setRecording] = useState(false);
  function recorded(added: Take, blob: Blob) {
    setRecording(false);
    setVideoId(added.id);
    setSelectedId(null);
    if (useGoogle.getState().session && !useGoogle.getState().expired) void sendToDrive(added, blob);
    else setNotice(`${added.name} is only on this computer for now. Sign in with Google, then use “Save to Drive”.`);
  }

  function addFromDrive(files: DriveFile[]) {
    const added = addVideos(files);
    setAvailable((a) => a.filter((f) => !files.some((x) => x.id === f.id)));
    setPicking(false);
    if (added.length) {
      setVideoId(added[0].id); // downloads, then lines up with the music
      setNotice(`Added ${added.length} video${added.length > 1 ? "s" : ""} from Drive. Each one downloads when you open it.`);
    }
  }

  function removeVideo(target: Take) {
    const count = project.comments.filter((c) => c.takeId === target.id).length;
    const what = `${target.name}${count ? ` and its ${count} comment${count > 1 ? "s" : ""}` : ""}`;
    if (target.driveId ? !window.confirm(`Take ${what} out of the app? The video stays in Drive.`) : count && !window.confirm(`Delete ${what}?`)) return;
    void deleteFile(target.fileKey);
    if (target.driveId) hideFromApp(target.driveId);
    commit((p) => ({ ...p, takes: p.takes.filter((t) => t.id !== target.id), comments: p.comments.filter((c) => c.takeId !== target.id) }));
    setVideoId(null);
  }

  // ---- the video ----
  const video = useRef<HTMLVideoElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [time, setTime] = useState(0); // the frame on screen (seconds into the video)
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [mirror, setMirror] = useState(false);
  const [frame, setFrame] = useState(1 / 30); // one frame's length, measured while the video plays
  const [size, setSize] = useState({ box: { width: 0, height: 0 }, video: { width: 16, height: 9 } });
  const [loading, setLoading] = useState<{ fraction: number } | { error: string } | null>(null);
  const [local, setLocal] = useState(true); // whether the open video is saved in this browser

  useEffect(() => {
    if (!take) return;
    let made: string | null = null;
    let cancelled = false;
    setLoading(null);
    let downloaded = false;
    void hasLocalCopy(take.fileKey).then((have) => {
      if (cancelled) return;
      downloaded = !have;
      setLocal(have);
      if (!have) setLoading({ fraction: 0 });
      return getMedia(take, (fraction) => !cancelled && setLoading({ fraction }));
    }).then(async (blob) => {
      if (cancelled) return;
      if (!blob) {
        // Not in this browser and not in Drive: it was added on another computer and never saved to Drive.
        return setLoading({ error: editor ? "This video is only on the computer it was added on. Open the dance there and use “Save to Drive” so everyone can watch it." : `This video is only on ${share?.owner ?? "the choreographer"}'s computer, not in Drive yet, so it can't play here.` });
      }
      setLoading(null);
      setLocal(true);
      made = URL.createObjectURL(blob);
      setUrl(made);
      // A video from Drive is lined up the first time it's downloaded (not every time it's opened: if its sound didn't
      // match then, it's lined up by hand or with the button).
      const now = useProject.getState().project!;
      const current = now.takes.find((t) => t.id === take.id);
      if (downloaded && current && current.driveId && current.synced === "unsynced" && now.clips.length) {
        if (!current.duration) {
          const duration = await videoDuration(blob);
          commit((p) => ({ ...p, takes: p.takes.map((t) => (t.id === take.id ? { ...t, duration } : t)) }));
        }
        void lineUp({ ...current }, blob);
      }
    }).catch((e) => !cancelled && setLoading({ error: `Couldn't download this video from Drive: ${e instanceof Error ? e.message : String(e)}` }));
    setTime(0);
    setPlaying(false);
    setFrame(1 / 30);
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
      setUrl(null);
    };
  }, [take?.id, take?.fileKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the exact frame on screen. Where the browser can say which frame is showing, use that, and measure the
  // frame rate from it; otherwise read the clock every animation frame.
  useEffect(() => {
    const v = video.current;
    if (!v || !url) return;
    let cancelled = false;
    if (FRAME_CALLBACKS) {
      let last: { t: number; f: number } | null = null;
      let shortest = Infinity;
      let handle = 0;
      const onFrame = (_: number, meta: VideoFrameCallbackMetadata) => {
        if (cancelled) return;
        setTime(meta.mediaTime);
        if (last && !v.paused && meta.presentedFrames > last.f && meta.mediaTime > last.t) {
          const each = (meta.mediaTime - last.t) / (meta.presentedFrames - last.f);
          if (each > 1 / 130 && each < 1 / 10 && each < shortest - 1e-4) {
            shortest = each;
            setFrame(each);
          }
        }
        last = { t: meta.mediaTime, f: meta.presentedFrames };
        handle = v.requestVideoFrameCallback(onFrame);
      };
      handle = v.requestVideoFrameCallback(onFrame);
      return () => {
        cancelled = true;
        v.cancelVideoFrameCallback(handle);
      };
    }
    let handle = 0;
    const loop = () => {
      if (cancelled) return;
      setTime(v.currentTime);
      handle = requestAnimationFrame(loop);
    };
    handle = requestAnimationFrame(loop);
    return () => {
      cancelled = true;
      cancelAnimationFrame(handle);
    };
  }, [url]);

  useEffect(() => {
    if (!video.current) return;
    video.current.playbackRate = speed;
    video.current.preservesPitch = true;
  }, [speed, url]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize((s) => ({ ...s, box: { width: el.clientWidth, height: el.clientHeight } })));
    observer.observe(el);
    return () => observer.disconnect();
  }, [take?.id]);

  const rect: Rect = pictureRect(size.box, size.video.width, size.video.height);
  const length = take ? video.current?.duration || take.duration || 0 : 0;

  // Seeking lands a hair after the frame's start, so the browser shows that frame and not the one before.
  const seek = (t: number) => {
    const v = video.current;
    if (!v) return;
    const target = clamp(t, 0, Math.max(0, length - frame / 2));
    v.currentTime = target + Math.min(0.004, frame / 4);
    setTime(target);
  };
  const step = (frames: number) => {
    video.current?.pause();
    seek(time + frames * frame);
  };
  const togglePlay = () => {
    const v = video.current;
    if (!v || draft) return;
    if (v.paused) void v.play();
    else v.pause();
  };

  // ---- comments ----
  const [filter, setFilter] = useState<Filter>("open");
  // "Show only": a dancer, a group, or nobody. A dancer opening a shared dance starts on the comments about them.
  const [dancerFilter, setDancerFilter] = useState("");
  const [myDancer] = useMyDancer();
  const startedOnMe = useRef(false);
  useEffect(() => {
    if (startedOnMe.current || !myDancer || share?.role !== "dancer") return;
    startedOnMe.current = true;
    setDancerFilter(myDancer);
  }, [myDancer, share?.role]);
  const tags = useMemo(() => taggables(project), [project.dancers, project.groups]); // eslint-disable-line react-hooks/exhaustive-deps
  const danceGroups = project.groups ?? [];
  const filterGroup = danceGroups.find((g) => g.id === dancerFilter);
  const matches = (ids: string[]) => !dancerFilter || (filterGroup
    ? ids.includes(filterGroup.id) || ids.includes(EVERYONE) || filterGroup.dancerIds.some((d) => ids.includes(d))
    : isAbout(ids, dancerFilter, danceGroups));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ text: string; marks: Mark[] } | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [color, setColor] = useState(MARK_COLORS[0]);

  const all = useMemo(() => project.comments.filter((c) => c.takeId === videoId).sort((a, b) => a.time - b.time || a.createdAt - b.createdAt), [project.comments, videoId]);
  const shown = all.filter((c) => (filter === "all" || (filter === "fixed") === c.fixed) && matches(c.dancerIds));
  // The stage map: where everyone is at the count the video is on, with the "show only" dancer picked out.
  const [showMap, setShowMap] = useState(true);
  const labels = useMemo(() => dancerLabels(project.dancers), [project.dancers]);
  const { timed } = useMemo(() => timeFormations(project), [project]);
  const plans = usePlans(project, timed);
  const mapAt = take && take.synced !== "unsynced" ? take.start + time : null;
  const stageShown = mapAt === null || !timed.length ? null : shownAt(project.dancers, timed, phaseAt(project, timed, mapAt), plans, stageSizeOf(project.stageSize));
  const openCount = all.filter((c) => !c.fixed).length;
  const onFrame = (c: Comment) => Math.abs(c.time - time) < frame * 0.5;
  const marks = draft ? draft.marks : playing ? [] : shown.filter(onFrame).flatMap((c) => c.marks);

  const label = (t: number) => {
    if (!take) return "";
    const at = take.start + t;
    return at >= 0 && at <= cutLength ? momentLabel(blocks, project.countsPerPhrase, at) : "";
  };
  const anchor = (t: number) => [formatPrecise(t), label(t)].filter(Boolean).join(" · ");

  const startComment = () => {
    if (!take || !url || !commenter) return;
    video.current?.pause();
    setSelectedId(null);
    setDraft((d) => d ?? { text: "", marks: [] });
  };
  const cancelComment = () => {
    setDraft(null);
    setTool(null);
  };
  const saveComment = () => {
    if (!draft || !take || (!draft.text.trim() && !draft.marks.length)) return;
    const now = Date.now();
    const comment: Comment = { id: uid("c_"), takeId: take.id, time, text: draft.text.trim(), author: me, authorEmail: myEmail, createdAt: now, updatedAt: now, marks: draft.marks, dancerIds: taggedIds(draft.text, tags), fixed: false, replies: [] };
    commit((p) => ({ ...p, comments: [...p.comments, comment] }));
    if (filter === "fixed") setFilter("open");
    setSelectedId(comment.id);
    cancelComment();
  };
  const change = (id: string, fn: (c: Comment) => Comment) => commit((p) => ({ ...p, comments: p.comments.map((c) => (c.id === id ? fn(c) : c)) }));
  const select = (c: Comment) => {
    video.current?.pause();
    seek(c.time);
    setSelectedId(c.id);
  };

  // Keys: space plays, ←/→ step a frame (with shift, a second), C comments, M mirrors, A/O/P pick a drawing tool.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey || !take || recording) return;
      const key = e.key.toLowerCase();
      if (e.key === " " && !el?.closest("button")) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        const dir = e.key === "ArrowLeft" ? -1 : 1;
        if (e.shiftKey) {
          video.current?.pause();
          seek(time + dir);
        } else step(dir);
      } else if (key === "c") {
        e.preventDefault();
        startComment();
      } else if (key === "m") {
        setMirror((m) => !m);
      } else if (e.key === "Escape") {
        if (tool) setTool(null);
        else if (draft) cancelComment();
      } else if (draft && TOOLS.some((t) => t.key.toLowerCase() === key)) {
        const picked = TOOLS.find((t) => t.key.toLowerCase() === key)!.id;
        setTool((t) => (t === picked ? null : picked));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // ---- the scrubber ----
  const scrub = useRef<HTMLDivElement>(null);
  const scrubTo = (e: React.PointerEvent) => {
    const r = scrub.current!.getBoundingClientRect();
    seek(((e.clientX - r.left) / r.width) * length);
  };
  const pct = (t: number) => `${length ? clamp(t / length, 0, 1) * 100 : 0}%`;
  const ones = take && length ? blocks.filter((b) => b.number !== null).map((b) => ({ n: b.number!, t: b.start - take.start })).filter((b) => b.t >= 0 && b.t <= length) : [];

  const where = label(time);

  const videoRow = (t: Take) => {
    const count = project.comments.filter((c) => c.takeId === t.id);
    const open = count.filter((c) => !c.fixed).length;
    return (
      <li key={t.id} className={`take-row${t.id === videoId ? " selected" : ""}`} onClick={() => { if (t.id !== videoId) { setVideoId(t.id); setSelectedId(null); cancelComment(); } }}>
        <div className="take-head">
          <input
            className="take-name"
            defaultValue={t.name}
            key={t.name}
            aria-label="Video name"
            readOnly={!editor}
            onClick={(e) => e.stopPropagation()}
            onBlur={(e) => e.target.value.trim() && e.target.value !== t.name && commit((p) => ({ ...p, takes: p.takes.map((x) => (x.id === t.id ? { ...x, name: e.target.value.trim() } : x)) }))}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          />
          <span className="muted small">{t.duration ? formatTime(t.duration) : ""}</span>
        </div>
        <p className="muted small">
          {t.driveId && <span className="take-drive" title="In Drive"><Icon name="drive" size={13} /></span>}
          {relativeDate(t.createdAt)}
          {history.length > 0 && <VideoEdited id={t.id} />}
          {count.length > 0 && <> · {open ? `${open} to fix${count.length > open ? `, ${count.length - open} fixed` : ""}` : `all ${count.length} fixed`}</>}
        </p>
        {uploads[t.id] !== undefined && (
          <div className="rh-progress"><span className="muted small">Saving to Drive… {Math.round(uploads[t.id] * 100)}%</span><div className="rh-progress-bar"><div style={{ width: `${uploads[t.id] * 100}%` }} /></div></div>
        )}
        {t.id === videoId && (
          <div className="take-details" data-tour="rehearsal-lineup" onClick={(e) => e.stopPropagation()}>
            {project.clips.length > 0 && editor && <LineUpControls take={t} blocks={blocks} syncing={syncing === t.id} onLineUp={() => void lineUp(t)} />}
            <div className="row">
              <a className="btn btn-sm" href={url ?? undefined} download={`${project.name} - ${t.name}.${extensionFor(t.mime)}`} aria-disabled={!url}><Icon name="download" size={15} /> Download</a>
              {editor && <button className="btn btn-sm btn-ghost btn-danger" onClick={() => removeVideo(t)}><Icon name="trash" size={14} /> {t.driveId ? "Remove" : "Delete"}</button>}
            </div>
            <div className="row">
              {t.driveId && local && url && <button className="btn btn-sm btn-ghost" title="It downloads again from Drive when you open it" onClick={() => { void dropLocalCopy(t.fileKey); setLocal(false); setVideoId(null); }}>Free space on this computer</button>}
              {!t.driveId && signedIn && editor && url && uploads[t.id] === undefined && <button className="btn btn-sm btn-ghost" onClick={() => void getMedia(t).then((b) => b && sendToDrive(t, b))}><Icon name="drive" size={14} /> Save to Drive</button>}
            </div>
          </div>
        )}
      </li>
    );
  };

  return (
    <main className="stage rehearsal-stage" onDragOver={(e) => editor && e.dataTransfer.types.includes("Files") && e.preventDefault()} onDrop={(e) => { if (!editor || !e.dataTransfer.files.length) return; e.preventDefault(); void uploadVideos(e.dataTransfer.files); }}>
      {recording && <RecordRehearsal onClose={() => setRecording(false)} onSaved={recorded} />}
      {picking && link && <DrivePicker folderName={link.folderName} files={available} onAdd={addFromDrive} onClose={() => setPicking(false)} />}
      <div className="rehearsal-body">
        <aside className="takes-panel rh-videos" aria-label="Rehearsal videos">
          {editor && (
            <div className={`takes-actions${link && signedIn ? "" : " single"}`} data-tour="rehearsal-add">
              {link && signedIn && (
                <button className="btn btn-sm" disabled={checking} onClick={() => void checkDrive(true)}>
                  <Icon name="drive" size={15} /> {checking ? "Checking Drive…" : "Add from Drive"}
                  {available.length > 0 && !checking && <span className="rh-new-count">{available.length} new</span>}
                </button>
              )}
              <button className="btn btn-sm" title={signedIn ? (link ? "Saved to the Drive folder too, so everyone can watch" : "Saved to your Drive too, so it opens on any computer") : undefined} onClick={() => fileInput.current?.click()}>
                <Icon name="cloud" size={15} /> Upload from device
              </button>
              <input ref={fileInput} type="file" accept="video/*" multiple hidden onChange={(e) => { void uploadVideos(e.target.files); e.target.value = ""; }} />
            </div>
          )}
          {link ? (
            <div className="rh-drive">
              <div className="rh-drive-head">
                <Icon name="drive" size={14} />
                <strong className="grow" title={link.folderName}>{link.folderName}</strong>
              </div>
              {!signedIn && <p className="muted small">Sign in with Google (the Drive button at the top) to watch the folder's videos.</p>}
            </div>
          ) : (
            editor && <p className="muted small rh-drive">Rehearsal videos come from the troupe's Google Drive folder, so everyone can watch them. Link the folder with the Drive button at the top.</p>
          )}
          <h3 className="takes-title">Videos <span className="muted small">{videos.length}</span> <Info side="right">Each video is lined up with the music cut by matching its sound, so the count on screen is right. If it's off, pick the video and use −1/+1 count or ±0.1 s.</Info></h3>
          {groups.length > 1 ? (
            groups.map(({ folder, list }) => {
              const open = openFolders.has(folder);
              const toFix = list.reduce((n, t) => n + project.comments.filter((c) => c.takeId === t.id && !c.fixed).length, 0);
              return (
                <section key={folder} className={`rh-folder${open ? " open" : ""}`}>
                  <button className="rh-folder-head" aria-expanded={open} title={folder || "Videos added here"} onClick={() => toggleFolder(folder)}>
                    <span className="rh-folder-caret" aria-hidden>▸</span>
                    <span className="grow rh-folder-name">{folder || (link ? link.folderName : "Added here")}</span>
                    {toFix > 0 && <span className="rh-folder-fix small">{toFix} to fix</span>}
                    <span className="muted small">{list.length}</span>
                  </button>
                  {open && <ul className="takes-list">{list.map(videoRow)}</ul>}
                </section>
              );
            })
          ) : (
            <ul className="takes-list">{groups[0]?.list.map(videoRow)}</ul>
          )}
          {!videos.length && <p className="muted small takes-empty">Add rehearsal videos from the Drive folder. Each one is lined up with the music cut by its sound, so every comment lands on a count.</p>}
        </aside>

        <section className="rh-main">
          {take ? (
            <>
              <div ref={box} className={`rh-video${mirror ? " mirrored" : ""}${tool ? " drawing" : ""}`}>
                {url && (
                  <video
                    ref={video}
                    src={url}
                    playsInline
                    onLoadedMetadata={(e) => {
                      const { videoWidth: width, videoHeight: height } = e.currentTarget;
                      setSize((s) => ({ ...s, video: { width, height } }));
                    }}
                    onPlay={() => { setPlaying(true); setSelectedId(null); }}
                    onPause={() => setPlaying(false)}
                    onSeeked={(e) => !FRAME_CALLBACKS && setTime(e.currentTarget.currentTime)}
                    onClick={togglePlay}
                  />
                )}
                <DrawingLayer
                  rect={rect}
                  aspect={size.video.height / size.video.width || 9 / 16}
                  marks={marks}
                  mirrored={mirror}
                  tool={draft ? tool : null}
                  color={color}
                  onAdd={(mark) => setDraft((d) => d && { ...d, marks: [...d.marks, mark] })}
                />
                {where && <span className="rh-where">{where}</span>}
                {loading && (
                  <div className="rh-loading">
                    {"error" in loading ? (
                      <p className="small">{loading.error}</p>
                    ) : (
                      <>
                        <p className="small">Downloading from Drive… {Math.round(loading.fraction * 100)}%</p>
                        <div className="rh-progress-bar"><div style={{ width: `${loading.fraction * 100}%` }} /></div>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="rh-scrub" data-tour="rehearsal-scrub" ref={scrub} onPointerDown={(e) => { if ((e.target as Element).closest(".rh-marker")) return; video.current?.pause(); scrub.current!.setPointerCapture(e.pointerId); scrubTo(e); }} onPointerMove={(e) => e.buttons === 1 && scrub.current!.hasPointerCapture(e.pointerId) && scrubTo(e)}>
                <div className="rh-scrub-track"><div className="rh-scrub-fill" style={{ width: pct(time) }} /></div>
                {ones.map((b) => <span key={b.n} className={`rh-tick${b.n % 4 === 1 ? " major" : ""}`} style={{ left: pct(b.t) }} title={`${project.countsPerPhrase}-count ${b.n}`}>{b.n % 4 === 1 ? b.n : ""}</span>)}
                {all.map((c) => (
                  <button key={c.id} className={`rh-marker${c.fixed ? " fixed" : ""}${c.id === selectedId ? " selected" : ""}`} style={{ left: pct(c.time) }} title={`${c.author}: ${c.text || "drawing"}`} onClick={() => select(c)} />
                ))}
                <span className="rh-head" style={{ left: pct(time) }} />
              </div>

              <div className="record-controls rh-controls" data-tour="rehearsal-controls">
                <button className="play-btn" title={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause (Space)" : "Play (Space)"} aria-keyshortcuts="Space" disabled={!!draft} onClick={togglePlay}><Icon name={playing ? "pause" : "play"} /></button>
                <div className="seg" role="group" aria-label="Step">
                  <button onClick={() => step(-1)} title="One frame back (←)" aria-keyshortcuts="ArrowLeft">−1 frame</button>
                  <button onClick={() => step(1)} title="One frame forward (→)" aria-keyshortcuts="ArrowRight">+1 frame</button>
                </div>
                <span className="time">{formatPrecise(time)} / {formatTime(length)}</span>
                <div className="seg" role="group" aria-label="Speed">
                  <span className="seg-label">Speed</span>
                  {SPEEDS.map((s) => <button key={s} aria-pressed={speed === s} onClick={() => setSpeed(s)}>{speedLabel(s)}</button>)}
                </div>
                <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} title="Mirror the picture (M)" onClick={() => setMirror(!mirror)}>Mirror <kbd>M</kbd></button>
                <KeysHint keys={[
                  { keys: ["Space"], what: "Play or pause" },
                  { keys: ["←", "→"], what: "One frame back or forward" },
                  { keys: ["Shift", "←", "→"], what: "One second back or forward" },
                  { keys: ["C"], what: "Comment on this frame" },
                  { keys: ["A", "O", "P"], what: "Arrow, circle or pen (while commenting)" },
                  { keys: ["Esc"], what: "Stop drawing, then cancel the comment" },
                  { keys: ["M"], what: "Mirror" },
                ]} />
                <span className="grow" />
                <button className="btn btn-primary" data-tour="rehearsal-comment" onClick={startComment} disabled={!!draft || !url || !commenter} title={commenter ? "Pause and comment on this frame (C)" : "You can view this dance but not comment"}><Icon name="note" size={16} /> Comment on this frame <kbd>C</kbd></button>
              </div>
            </>
          ) : (
              <button className="dropzone rh-drop" disabled={videos.length > 0 || !editor} onClick={() => (link && signedIn ? void checkDrive(true) : fileInput.current?.click())}>
                <span className="dropzone-icon"><Icon name={link && signedIn ? "drive" : "cloud"} size={30} /></span>
                <strong>{videos.length ? "Pick a video on the left" : !editor ? "No rehearsal videos yet" : link && signedIn ? "Add rehearsal videos from Drive" : "Upload rehearsal videos"}</strong>
                <span className="muted">{videos.length || !editor ? "Then pause on any frame to comment, draw on it, and tag dancers." : link && signedIn ? "Pick videos from the folder, or drop videos from this computer here (they're saved to the folder too)." : "Drop videos here or click to choose. Link the troupe's Drive folder (the Drive button) so everyone can watch them."}</span>
              </button>
          )}
          {notice && <p className="hint record-notice">{notice} <button className="link" onClick={() => setNotice(null)}>OK</button></p>}
        </section>

        <aside className="rh-comments" aria-label="Comments">
          <div className="rh-comments-head">
            <h3>Comments <span className="muted small">{openCount ? `${openCount} to fix` : all.length ? "all fixed" : ""}</span></h3>
            <div className="row rh-filters" data-tour="rehearsal-filters">
              <div className="seg" role="group" aria-label="Show">
                {(["open", "fixed", "all"] as Filter[]).map((f) => <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>{{ open: "To fix", fixed: "Fixed", all: "All" }[f]}</button>)}
              </div>
              {project.dancers.length > 0 && (
                <select value={dancerFilter} onChange={(e) => setDancerFilter(e.target.value)} aria-label="Show only" title="Show only the comments about one dancer or group (tagging them, their group, or everyone), and pick them out on the stage map">
                  <option value="">Show everyone</option>
                  {myDancer && <option value={myDancer}>About me</option>}
                  <optgroup label="Dancers">
                    {project.dancers.filter((d) => d.id !== myDancer).map((d) => <option key={d.id} value={d.id}>Only {d.name}</option>)}
                  </optgroup>
                  {danceGroups.length > 0 && (
                    <optgroup label="Groups">
                      {danceGroups.map((g) => <option key={g.id} value={g.id}>Only {g.name}</option>)}
                    </optgroup>
                  )}
                </select>
              )}
              <Info side="bottom">"To fix" hides notes already checked off, so cleaning becomes a checklist. "Show only" keeps the comments that tag one dancer, their group or @everyone, and picks them out on the stage map.</Info>
            </div>
            {!share && <label className="rh-author muted small">Your name <input value={author} placeholder="Shown on comments" onChange={(e) => { setAuthorState(e.target.value); setAuthor(e.target.value); }} /></label>}
            <AiRepliesSwitch />
          </div>

          {take && timed.length > 0 && project.dancers.length > 0 && (
            <div className="rh-map">
              <div className="rh-map-head">
                <strong className="grow">Stage <Info side="left">The formation from Blocking at the count the video is on. Pick a dancer in "Show only" (or click them here) to pick them out.</Info></strong>
                {showMap && !stageShown && <span className="muted small">Line the video up to see the stage</span>}
                <button className="link small" onClick={() => setShowMap(!showMap)}>{showMap ? "Hide" : "Show"}</button>
              </div>
              {showMap && stageShown && (
                <StageView
                  dancers={project.dancers}
                  labels={labels}
                  shown={stageShown}
                  editable={false}
                  selected={new Set()}
                  snapStep={0}
                  showNames={false}
                  focus={filterGroup ? filterGroup.dancerIds : dancerFilter || null}
                  onSelect={(ids) => { const [id] = ids; if (id) setDancerFilter(id === dancerFilter ? "" : id); }}
                  onDrop={() => {}}
                />
              )}
            </div>
          )}

          {draft && take && (
            <div className="comment-card comment-draft">
              <p className="note-anchor">{anchor(time)}</p>
              <TagInput
                value={draft.text}
                onChange={(text) => setDraft((d) => d && { ...d, text })}
                dancers={tags}
                placeholder={project.dancers.length ? "What to fix? Type @ to tag a dancer, a group, or @everyone" : "What to fix here?"}
                autoFocus
                rows={3}
                onSubmit={saveComment}
                onCancel={cancelComment}
              />
              <div className="draw-tools">
                <span className="muted small">Draw <Info>Draw on this frame to show what you mean: an arrow (A), circle (O) or pen (P). The drawing shows again whenever anyone lands on this frame.</Info></span>
                <div className="seg" role="group" aria-label="Drawing tool">
                  {TOOLS.map((t) => <button key={t.id} aria-pressed={tool === t.id} title={`${t.label} (${t.key})`} onClick={() => setTool(tool === t.id ? null : t.id)}>{t.label}</button>)}
                </div>
                {MARK_COLORS.map((c) => <button key={c} className={`swatch${color === c ? " on" : ""}`} style={{ background: c }} aria-label={`Color ${c}`} onClick={() => setColor(c)} />)}
                {draft.marks.length > 0 && <button className="btn btn-sm btn-ghost" onClick={() => setDraft((d) => d && { ...d, marks: d.marks.slice(0, -1) })}><Icon name="undo" size={14} /> Undo</button>}
              </div>
              {tool && <p className="muted small">Drag on the video to draw. Use ← → to move to another frame.</p>}
              <div className="note-editor-actions">
                <span className="muted small">Enter to save · Esc to cancel</span>
                <button className="btn btn-sm btn-ghost" onClick={cancelComment}>Cancel</button>
                <button className="btn btn-sm btn-primary" disabled={!draft.text.trim() && !draft.marks.length} onClick={saveComment}>Comment</button>
              </div>
            </div>
          )}

          <div className="rh-comment-list">
            {shown.map((c) => (
              <CommentCard
                key={c.id}
                comment={c}
                anchor={anchor(c.time)}
                dancers={tags}
                author={me}
                selected={c.id === selectedId}
                now={playing ? time - c.time >= 0 && time - c.time < 2 : onFrame(c)}
                onSelect={() => select(c)}
                onToggleFixed={() => change(c.id, (x) => ({ ...x, fixed: !x.fixed, fixedBy: x.fixed ? undefined : me }))}
                onEdit={(text) => change(c.id, (x) => ({ ...x, text, dancerIds: taggedIds([text, ...x.replies.map((r) => r.text)].join("\n"), tags), updatedAt: Date.now() }))}
                onDelete={() => { commit((p) => ({ ...p, comments: p.comments.filter((x) => x.id !== c.id) })); setSelectedId(null); }}
                onReply={(text) => change(c.id, (x) => ({ ...x, replies: [...x.replies, { id: uid("r_"), text, author: me, authorEmail: myEmail, createdAt: Date.now() }], dancerIds: [...new Set([...x.dancerIds, ...taggedIds(text, tags)])] }))}
                onDeleteReply={(id) => change(c.id, (x) => ({ ...x, replies: x.replies.filter((r) => r.id !== id) }))}
                can={may(c)}
              />
            ))}
            {take && !shown.length && !draft && (
              <p className="muted small takes-empty">
                {all.length ? (filter === "open" ? "Everything here is fixed." : "No comments match.") : "Pause on a frame and press C (or the Comment button) to leave a note. Draw on the frame, and type @ to tag a dancer."}
              </p>
            )}
          </div>
        </aside>
      </div>

      <footer className="cut-footer record-footer">
        {editor && <button className="btn btn-sm btn-ghost rh-record-btn" data-tour="rehearsal-record" title="Film a rehearsal video with this computer's camera" onClick={() => { video.current?.pause(); setRecording(true); }}><span className="record-icon small" /> Record</button>}
        {editor && <Info>Film a rehearsal with this computer's camera, with the music playing from the app. It's added to the list already lined up.</Info>}
        <span className="muted small grow">{take ? `${take.name}${where ? `: ${where}` : ""}` : ""}</span>
        <button className="btn btn-primary" onClick={onNext}>Final edit <Icon name="arrow" /></button>
      </footer>
    </main>
  );
}

// Who last changed a video in a shared dance (lined it up, renamed it...), from its history.
function VideoEdited({ id }: { id: string }) {
  const edit = useSync((s) => lastEditOf(s.history, id));
  return edit ? <> · <span title={editedLabel(edit)}>edited by {edit.by.name.split(" ")[0]}</span></> : null;
}
