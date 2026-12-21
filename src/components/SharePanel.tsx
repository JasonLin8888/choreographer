import { useEffect, useState } from "react";
import {
  ALL_STAGES, answerRequest, NeedsSignIn, ROLE_HINTS, ROLE_LABELS, makePrivate, shareDance, shareLink, updateSharing, useSync, watchRequests,
  type AccessRequest, type LinkAccess, type Person,
} from "../lib/cloud";
import { saveSongs } from "../lib/driveSync";
import { firebaseConfigured } from "../lib/firebase";
import { isConfigured, signIn, useGoogle } from "../lib/google/auth";
import { useProject } from "../lib/store";
import { stages, type Project, type StageId } from "../lib/types";
import { Icon } from "./Icon";

// Sharing a dance, like Google Docs: it starts private; invite people by email with a role, or let anyone with the
// link view or comment. People who open the link without access can ask for it, and the owner answers here. The owner
// also picks which stages dancers (and viewers) can open.

const INVITE_ROLES: Person["role"][] = ["co", "assistant", "dancer", "viewer"];

export function ShareButton() {
  // Every dance is online; it counts as shared once anyone besides the owner has access.
  const shared = useProject((s) => Boolean(s.project?.share && (s.project.share.role !== "owner" || s.project.share.open)));
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={`btn btn-sm share-btn${shared ? " is-shared" : ""}`} onClick={() => setOpen(true)} title={shared ? "Shared: see who has access" : "Share this dance"}>
        <Icon name={shared ? "people" : "lock"} size={15} /> Share
      </button>
      {open && <ShareDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ onClose }: { onClose: () => void }) {
  const project = useProject((s) => s.project)!;
  const session = useGoogle((s) => s.session);
  const share = project.share;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal share-dialog" role="dialog" aria-label={`Share ${project.name}`}>
        <header className="modal-head">
          <h2>Share “{project.name}”</h2>
          <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </header>
        {!isConfigured() || !firebaseConfigured ? (
          <p className="muted small">Sharing isn't set up yet: it needs the Google sign-in and Firebase settings in .env.local (see .env.example).</p>
        ) : !session || session.fake ? (
          <div className="share-section">
            <p className="small">Sign in with Google to share this dance. Everyone you share it with signs in with their Google account too, which also lets them watch the rehearsal videos from Drive.</p>
            <button className="btn btn-primary" onClick={() => signIn()}>Sign in with Google</button>
          </div>
        ) : !share ? (
          <StartSharing project={project} />
        ) : share.role === "owner" ? (
          <OwnerSettings project={project} />
        ) : (
          <div className="share-section">
            <p className="small">Shared by <strong>{share.owner}</strong>. You're {share.role === "assistant" ? "an" : "a"} <strong>{ROLE_LABELS[share.role].toLowerCase()}</strong>: {ROLE_HINTS[share.role].toLowerCase()}.</p>
            <CopyLink id={project.id} />
          </div>
        )}
      </div>
    </div>
  );
}

function StartSharing({ project }: { project: Project }) {
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const songsOnlyHere = project.sources.filter((s) => !s.driveId).length;
  const videosOnlyHere = project.takes.filter((t) => !t.driveId).length;

  const start = async () => {
    setError(null);
    try {
      if (songsOnlyHere && project.drive) {
        setWorking("Saving the songs to Drive…");
        await saveSongs((name) => setWorking(`Saving ${name} to Drive…`));
      }
      setWorking("Sharing…");
      await shareDance(useProject.getState().project!);
    } catch (e) {
      setError(e instanceof NeedsSignIn ? e.message : `Couldn't share the dance: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setWorking(null);
    }
  };

  return (
    <div className="share-section">
      <p className="small">Share this dance with your co-choreographers and dancers. It stays private until you invite people or turn on link sharing, and changes show up for everyone right away.</p>
      {(songsOnlyHere > 0 || videosOnlyHere > 0) && (
        <p className="small share-warning">
          {songsOnlyHere > 0 && (project.drive
            ? `${songsOnlyHere} song${songsOnlyHere > 1 ? "s are" : " is"} only on this computer; ${songsOnlyHere > 1 ? "they're" : "it's"} saved to the dance's Drive folder when you share, so others can play the music. `
            : `${songsOnlyHere} song${songsOnlyHere > 1 ? "s are" : " is"} only on this computer: link the dance to a Drive folder (the Drive button) so others can play the music. `)}
          {videosOnlyHere > 0 && `${videosOnlyHere} video${videosOnlyHere > 1 ? "s are" : " is"} only on this computer; others see ${videosOnlyHere > 1 ? "their" : "its"} comments but can't play ${videosOnlyHere > 1 ? "them" : "it"} until ${videosOnlyHere > 1 ? "they're" : "it's"} saved to Drive.`}
        </p>
      )}
      <button className="btn btn-primary" disabled={!!working} onClick={() => void start()}><Icon name="people" size={16} /> {working ?? "Share this dance"}</button>
      {error && <p className="small share-error">{error}</p>}
    </div>
  );
}

function OwnerSettings({ project }: { project: Project }) {
  const people = useSync((s) => s.people);
  const link = useSync((s) => s.link);
  const session = useGoogle((s) => s.session)!;
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Person["role"]>("dancer");
  const [dancerId, setDancerId] = useState("");
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [answerRoles, setAnswerRoles] = useState<Record<string, Person["role"]>>({});
  const [error, setError] = useState<string | null>(null);
  const dancersSee = project.share?.dancersSee ?? ALL_STAGES;

  useEffect(() => watchRequests(project.id, setRequests), [project.id]);

  const run = async (job: () => Promise<unknown>) => {
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const setPeople = (next: Record<string, Person>) => run(() => updateSharing(project.id, { people: next }));

  const invite = () => {
    const address = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return setError("That doesn't look like an email address.");
    if (address === session.user.email.toLowerCase()) return setError("That's you: you own this dance.");
    const guess = project.dancers.find((d) => d.id === dancerId);
    void setPeople({ ...people, [address]: { role, ...(role === "dancer" && guess ? { dancerId: guess.id, name: guess.name } : {}) } });
    setEmail("");
    setDancerId("");
  };

  // Each dancer in the cast can be matched to one person.
  const takenDancers = new Set(Object.values(people).map((p) => p.dancerId).filter(Boolean));
  const castOptions = (current?: string) => project.dancers.filter((d) => d.id === current || !takenDancers.has(d.id));

  const toggleStage = (id: StageId) => void run(() => updateSharing(project.id, { dancersSee: dancersSee.includes(id) ? dancersSee.filter((s) => s !== id) : ALL_STAGES.filter((s) => s === id || dancersSee.includes(s)) }));

  // Groovy doesn't send email itself: a Gmail draft to everyone invited (everyone here uses Google), or the message to copy.
  const message = `Here's “${project.name}” in Groovy: ${shareLink(project.id)}\n\nOpen it and sign in with the Google account this email was sent to.`;
  const gmail = () => {
    const params = new URLSearchParams({ view: "cm", fs: "1", to: Object.keys(people).join(","), su: `“${project.name}” on Groovy`, body: message });
    return `https://mail.google.com/mail/?${params}`;
  };
  const [copied, setCopied] = useState(false);

  return (
    <>
      <div className="share-section">
        <div className="share-invite">
          <input type="email" placeholder="Add people by email" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") invite(); }} />
          <select value={role} onChange={(e) => setRole(e.target.value as Person["role"])} aria-label="Role">
            {INVITE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
          {role === "dancer" && project.dancers.length > 0 && (
            <select value={dancerId} onChange={(e) => setDancerId(e.target.value)} aria-label="Which dancer in the cast">
              <option value="">Who in the cast?</option>
              {castOptions().map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          )}
          <button className="btn btn-primary btn-sm" disabled={!email.trim()} onClick={invite}>Invite</button>
        </div>
        <p className="muted small">Groovy doesn't send emails: after inviting, send people the link.</p>
        <div className="row">
          <a className="btn btn-sm" href={gmail()} target="_blank" rel="noreferrer" aria-disabled={!Object.keys(people).length}><Icon name="external" size={15} /> Email everyone with Gmail</a>
          <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(message).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}><Icon name="copy" size={15} /> {copied ? "Message copied" : "Copy invite message"}</button>
        </div>
      </div>

      {requests.length > 0 && (
        <div className="share-section">
          <h3>Asking for access</h3>
          <ul className="share-people">
            {requests.map((r) => (
              <li key={r.uid}>
                <Who name={r.name} email={r.email} />
                <select value={answerRoles[r.uid] ?? "dancer"} onChange={(e) => setAnswerRoles({ ...answerRoles, [r.uid]: e.target.value as Person["role"] })} aria-label={`Role for ${r.name}`}>
                  {INVITE_ROLES.map((x) => <option key={x} value={x}>{ROLE_LABELS[x]}</option>)}
                </select>
                <button className="btn btn-sm btn-primary" onClick={() => void run(() => answerRequest(project.id, r, answerRoles[r.uid] ?? "dancer", people))}>Let in</button>
                <button className="btn btn-sm btn-ghost" onClick={() => void run(() => answerRequest(project.id, r, null, people))}>Decline</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="share-section">
        <h3>People with access</h3>
        <ul className="share-people">
          <li>
            <Who name={`${session.user.name} (you)`} email={session.user.email} />
            <span className="muted small share-role-fixed">Owner</span>
          </li>
          {Object.entries(people).sort(([a], [b]) => a.localeCompare(b)).map(([address, person]) => (
            <li key={address}>
              <Who name={person.name ?? address} email={person.name ? address : undefined} />
              {person.role === "dancer" && project.dancers.length > 0 && (
                <select value={person.dancerId ?? ""} aria-label={`Who ${address} is in the cast`} onChange={(e) => {
                  const d = project.dancers.find((x) => x.id === e.target.value);
                  void setPeople({ ...people, [address]: { ...person, dancerId: d?.id, name: person.name ?? d?.name } });
                }}>
                  <option value="">Not in the cast</option>
                  {castOptions(person.dancerId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              )}
              <select value={person.role} aria-label={`Role for ${address}`} onChange={(e) => void setPeople({ ...people, [address]: { ...person, role: e.target.value as Person["role"] } })}>
                {INVITE_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
              <button className="icon-btn share-remove" title={`Remove ${person.name ?? address}`} aria-label={`Remove ${person.name ?? address}`} onClick={() => {
                const { [address]: _gone, ...rest } = people;
                void setPeople(rest);
              }}>
                <Icon name="trash" size={16} />
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className="share-section">
        <h3>General access</h3>
        <div className="share-general">
          <Icon name={link === "off" ? "lock" : "globe"} size={18} />
          <select className="share-general-select" value={link === "off" ? "off" : "on"} aria-label="General access" onChange={(e) => void run(() => updateSharing(project.id, { link: e.target.value === "off" ? "off" : "view" }))}>
            <option value="off">Only people with access</option>
            <option value="on">Anyone with the link</option>
          </select>
          {link !== "off" && (
            <select value={link} aria-label="What anyone with the link can do" onChange={(e) => void run(() => updateSharing(project.id, { link: e.target.value as LinkAccess }))}>
              <option value="view">Viewer</option>
              <option value="comment">Can comment</option>
            </select>
          )}
        </div>
        <p className="muted small">{link === "off" ? "Others who open the link can ask you for access." : `Anyone signed in to Google with the link can ${link === "view" ? "look at" : "look at and comment on"} this dance.`}</p>
      </div>

      <div className="share-section">
        <h3><Icon name="eye" size={15} /> Dancers and viewers can see</h3>
        <div className="share-stages">
          {stages.map((s) => (
            <label key={s.id} className="share-stage">
              <input type="checkbox" checked={dancersSee.includes(s.id)} onChange={() => toggleStage(s.id)} /> {s.label}
            </label>
          ))}
        </div>
        <p className="muted small">Co-choreographers and assistants always see everything.</p>
      </div>

      <div className="share-section share-foot">
        <CopyLink id={project.id} />
        {project.share?.open && <button className="btn btn-sm btn-ghost btn-danger" onClick={() => { if (window.confirm("Stop sharing? Everyone else loses access; the dance stays in your account.")) void run(() => makePrivate(project.id)); }}>Stop sharing</button>}
      </div>
      {error && <p className="small share-error">{error}</p>}
    </>
  );
}

function Who({ name, email }: { name: string; email?: string }) {
  return (
    <div className="share-who">
      <span className="drive-avatar">{name[0]?.toUpperCase()}</span>
      <div>
        <strong className="small">{name}</strong>
        {email && <p className="muted small">{email}</p>}
      </div>
    </div>
  );
}

function CopyLink({ id }: { id: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button className="btn btn-sm" onClick={() => void navigator.clipboard.writeText(shareLink(id)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); })}>
      <Icon name="link" size={15} /> {copied ? "Link copied" : "Copy link"}
    </button>
  );
}
