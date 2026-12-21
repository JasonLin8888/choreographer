import { useEffect, useRef, useState } from "react";
import { isConfigured, signIn, signOut, useGoogle } from "../lib/google/auth";
import { folderIdFrom } from "../lib/google/drive";
import { linkFolder, saveSongs, unlinkFolder } from "../lib/driveSync";
import { useProject } from "../lib/store";
import { Icon } from "./Icon";

// The Google Drive button in the header: sign in with Google, link the dance to the troupe's Drive folder, and save the
// dance's songs there. Rehearsal adds the folder's videos on its own.

export function DriveButton() {
  const session = useGoogle((s) => s.session);
  const expired = useGoogle((s) => s.expired);
  const link = useProject((s) => s.project?.drive);
  const [open, setOpen] = useState(() => Boolean(useGoogle.getState().error)); // a sign-in that came back with a problem
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [open]);

  if (expired && !session)
    return <button className="btn btn-sm drive-reconnect" title="Google no longer accepts your sign-in (for example, the app's access was removed)" onClick={() => signIn()}><Icon name="drive" size={15} /> Sign in to Google again</button>;

  return (
    <div className="drive-menu" ref={box}>
      <button className={`icon-btn${link ? " drive-linked" : ""}`} title={link ? `Linked to Drive: ${link.folderName}` : "Google Drive"} aria-label="Google Drive" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="drive" />
      </button>
      {open && <DrivePanel />}
    </div>
  );
}

function DrivePanel() {
  const project = useProject((s) => s.project)!;
  const { session, busy, error } = useGoogle();
  const link = project.drive;
  const [pasted, setPasted] = useState("");
  const [working, setWorking] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const unsaved = project.sources.filter((s) => !s.driveId);

  async function run(label: string, job: () => Promise<string | void>) {
    setWorking(label);
    setMessage(null);
    try {
      const done = await job();
      if (done) setMessage(done);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setWorking(null);
    }
  }

  const link_ = () =>
    run("Linking…", async () => {
      const id = folderIdFrom(pasted);
      if (!id) return "That doesn't look like a Drive folder link. Open the folder in Drive and copy the address.";
      const linked = await linkFolder(id);
      setPasted("");
      return `Linked to ${linked.folderName}. Its videos show up in Rehearsal.`;
    });

  return (
    <div className="drive-panel" role="dialog" aria-label="Google Drive">
      <h3><Icon name="drive" size={16} /> Google Drive</h3>
      {!isConfigured() ? (
        <p className="muted small">Google sign-in isn't set up yet. The sign-in server needs its settings (VITE_GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and AUTH_COOKIE_SECRET; see .env.example).</p>
      ) : !session ? (
        <>
          <p className="muted small">Sign in with Google to open the troupe's rehearsal videos from Drive and save this dance's music there. You stay signed in until you sign out.</p>
          <button className="btn btn-primary" disabled={busy} onClick={() => signIn()}>{busy ? "Going to Google…" : "Sign in with Google"}</button>
        </>
      ) : (
        <>
          <div className="drive-user">
            {session.user.picture ? <img src={session.user.picture} alt="" referrerPolicy="no-referrer" /> : <span className="drive-avatar">{session.user.name[0]}</span>}
            <div className="grow">
              <strong>{session.user.name}</strong>
              <p className="muted small">{session.user.email}</p>
            </div>
            <button className="btn btn-sm btn-ghost" onClick={() => void signOut()}>Sign out</button>
          </div>

          {link ? (
            <div className="drive-section">
              <p className="small">This dance is linked to</p>
              <p className="drive-folder">
                <Icon name="drive" size={15} /> <strong className="grow">{link.folderName}</strong>
                {link.url && <a className="link small" href={link.url} target="_blank" rel="noreferrer">Open in Drive</a>}
              </p>
              <p className="muted small">Its videos (and the videos in its folders) show up in Rehearsal.</p>
              <p className="muted small">
                {link.saveFolderId && !link.saveInside
                  ? `You can't add files to that folder, so Groovy saves songs, uploads and exports into “${link.saveFolderName}” in your Drive.`
                  : "Groovy saves songs, uploads and exports into a “Groovy” folder inside it, so they stay apart from the troupe's videos."}
              </p>
              <div className="row">
                <span className="small grow">{project.sources.length ? (unsaved.length ? `${unsaved.length} of ${project.sources.length} song${project.sources.length > 1 ? "s" : ""} only on this computer` : project.sources.length === 1 ? "The song is in Drive" : `All ${project.sources.length} songs are in Drive`) : "No songs yet"}</span>
                {unsaved.length > 0 && <button className="btn btn-sm" disabled={!!working} onClick={() => void run("Saving…", async () => { const n = await saveSongs((name) => setWorking(`Saving ${name} to Drive…`)); return `Saved ${n} song${n === 1 ? "" : "s"} to Drive.`; })}>Save to Drive</button>}
              </div>
              <button className="btn btn-sm btn-ghost" onClick={() => { if (window.confirm(`Unlink ${link.folderName}? Videos already added stay in Rehearsal.`)) { unlinkFolder(); setMessage(`Unlinked ${link.folderName}. Videos already added stay in Rehearsal.`); } }}>Unlink folder</button>
            </div>
          ) : (
            <div className="drive-section">
              <label className="small" htmlFor="drive-link">Link this dance to the rehearsal videos folder: paste the folder's link from Drive</label>
              <div className="row">
                <input id="drive-link" className="grow" value={pasted} placeholder="https://drive.google.com/drive/folders/…" onChange={(e) => setPasted(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") void link_(); }} />
                <button className="btn btn-sm btn-primary" disabled={!pasted.trim() || !!working} onClick={() => void link_()}>Link</button>
              </div>
            </div>
          )}
        </>
      )}
      {working && <p className="muted small">{working}</p>}
      {(message || error) && <p className="small drive-message">{message || error}</p>}
    </div>
  );
}
