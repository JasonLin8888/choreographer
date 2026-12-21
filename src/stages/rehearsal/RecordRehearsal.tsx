import { useEffect, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { useProject } from "../../lib/store";
import type { Take } from "../../lib/types";
import { uid } from "../../lib/util";
import { saveFile } from "../../lib/storage";
import { COUNTDOWNS, useCamera, useRecorder, type Recording } from "../record/useRecorder";

// Rehearsal's small Record button: film a run-through with this computer's camera, using Record's recorder. The music
// cut plays from the top and is recorded straight into the video, so it's lined up with the counts already. The video
// becomes a rehearsal video, like an uploaded one.

export function RecordRehearsal({ onClose, onSaved }: { onClose: () => void; onSaved: (take: Take, blob: Blob) => void }) {
  const hasMusic = useProject((s) => Boolean(s.project?.clips.length));
  const [countdown, setCountdown] = useState(5);
  const [withMusic, setWithMusic] = useState(hasMusic);
  const [withMic, setWithMic] = useState(!hasMusic);
  const [mirror, setMirror] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const { stream: camera, error } = useCamera(true);
  const preview = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (preview.current) preview.current.srcObject = camera;
  }, [camera]);

  async function save({ blob, start, length, withMusic: musicIn }: Recording) {
    const id = uid("t_");
    const fileKey = `take_${id}`;
    await saveFile(fileKey, blob);
    const when = new Date().toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const take: Take = {
      id, name: `Rehearsal ${when}`, fileKey, mime: blob.type, duration: length, kind: "rehearsal", origin: "recorded", createdAt: Date.now(),
      ...(musicIn ? { start, synced: "recorded" as const } : { start: 0, synced: "unsynced" as const }),
    };
    useProject.getState().commit((p) => ({ ...p, takes: [...p.takes, take] }));
    onSaved(take, blob);
  }
  const { rec, start, stop } = useRecorder(save, setNotice);
  const busy = rec.kind !== "idle";
  const close = () => {
    if (busy) stop();
    else onClose();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal rh-recorder" role="dialog" aria-label="Record a rehearsal video">
        <header className="modal-head">
          <h2>Record a rehearsal video</h2>
          <button className="icon-btn" aria-label="Close" title="Close (Esc)" disabled={rec.kind === "saving"} onClick={close}><Icon name="x" /></button>
        </header>
        <div className={`rh-recorder-video${mirror ? " mirrored" : ""}`}>
          {error ? <p className="video-empty">{error}</p> : <video ref={preview} autoPlay muted playsInline />}
          {rec.kind === "countdown" && <div className="rh-recorder-count" aria-live="assertive">{rec.left}</div>}
          {rec.kind === "recording" && <span className="rec-dot">REC</span>}
          {rec.kind === "saving" && <div className="rh-recorder-count small">Saving…</div>}
        </div>
        <div className="row rh-recorder-controls">
          <button
            className={`btn record-btn${busy ? " recording" : ""}`}
            disabled={!camera || rec.kind === "saving"}
            onClick={() => (rec.kind === "idle" ? camera && void start({ camera, from: 0, countdown, withMic, withMusic }) : stop())}
          >
            <span className="record-icon" /> {rec.kind === "idle" ? "Record" : rec.kind === "countdown" ? "Cancel" : "Stop"}
          </button>
          <div className="seg" role="group" aria-label="Countdown">
            <span className="seg-label">Countdown</span>
            {COUNTDOWNS.map((c) => <button key={c} aria-pressed={countdown === c} disabled={busy} onClick={() => setCountdown(c)}>{c ? `${c}s` : "none"}</button>)}
          </div>
          {hasMusic && <button className={`toggle${withMusic ? " toggle-on" : ""}`} aria-pressed={withMusic} disabled={busy} title="Play the music cut from the top and record it into the video" onClick={() => setWithMusic(!withMusic)}>Music</button>}
          <button className={`toggle${withMic ? " toggle-on" : ""}`} aria-pressed={withMic} disabled={busy} title="Also record the room's sound" onClick={() => setWithMic(!withMic)}>Microphone</button>
          <button className={`toggle${mirror ? " toggle-on" : ""}`} aria-pressed={mirror} onClick={() => setMirror(!mirror)}>Mirror</button>
        </div>
        <p className="muted small">
          {withMusic ? "The music cut plays from the top and is recorded into the video, so it's lined up with the counts. It stops when the music ends, or press Stop." : "Press Stop when you're done."}
          {" "}The video is added to Rehearsal, and saved to Drive when you're signed in to Google.
        </p>
        {notice && <p className="small share-error">{notice}</p>}
      </div>
    </div>
  );
}
