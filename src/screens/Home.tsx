import { useEffect, useRef, useState } from "react";
import { go } from "../App";
import { timelineDuration } from "../lib/counts";
import { newProject } from "../lib/project";
import { deleteProject, listProjects, saveProject } from "../lib/storage";
import { stages, type Project } from "../lib/types";
import { formatTime, relativeDate } from "../lib/util";
import { Icon } from "../components/Icon";
import { deleteOnline, onlineDances, putOnline, ROLE_LABELS } from "../lib/cloud";
import { firebaseConfigured } from "../lib/firebase";
import { signIn, signOut, useGoogle } from "../lib/google/auth";
import { accountsOn, ownedBy } from "../lib/account";
import { ThemeToggle } from "../components/ThemeToggle";
import { TourButton, useAutoTour } from "../components/Tour";
import { deleteLocalHistory } from "../lib/localHistory";
import type { Role } from "../lib/types";

type SharedEntry = { id: string; name: string; ownerName: string; role: Role; local?: Project; updatedAt?: number };

export default function Home() {
  const [projects, setProjects] = useState<Project[] | null>(null);
  useAutoTour("home");
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");

  const signedIn = useGoogle((s) => Boolean(s.session && !s.session.fake));
  const session = useGoogle((s) => s.session);
  const checked = useGoogle((s) => s.checked);
  const busy = useGoogle((s) => s.busy);
  const email = session?.user.email.toLowerCase() ?? null;
  // Dances belong to a Google account: signed out, there's nothing to list or start until you sign in.
  const gated = accountsOn();
  const locked = gated && !session;

  useEffect(() => {
    listProjects().then(setProjects);
  }, []);
  // Dances made before accounts (no owner) go to the account that signs in here.
  useEffect(() => {
    if (!email || !projects) return;
    const unowned = projects.filter((p) => !p.ownerEmail && (!p.share || p.share.role === "owner"));
    if (!unowned.length) return;
    const claimed = unowned.map((p) => ({ ...p, ownerEmail: email }));
    void Promise.all(claimed.map(saveProject));
    setProjects((list) => list?.map((p) => claimed.find((c) => c.id === p.id) ?? p) ?? null);
  }, [email, projects]);
  // Dances of this account that are only in this browser go online (the music follows when each is next opened).
  const uploading = useRef(false);
  useEffect(() => {
    if (!firebaseConfigured || !signedIn || !email || !projects || uploading.current) return;
    const offline = projects.filter((p) => !p.share && p.ownerEmail === email);
    if (!offline.length) return;
    uploading.current = true;
    void (async () => {
      for (const p of offline) {
        try {
          await putOnline(p);
        } catch (e) {
          console.warn("Groovy: couldn't put a dance online", e);
        }
      }
      setProjects(await listProjects());
      uploading.current = false;
    })();
  }, [signedIn, email, projects]);

  // The account's dances online: its own (made on other computers, too) and those others shared with it.
  const [online, setOnline] = useState<SharedEntry[]>([]);
  useEffect(() => {
    if (!firebaseConfigured || !signedIn) return setOnline([]);
    onlineDances().then(setOnline, () => setOnline([]));
  }, [signedIn]);
  const remote = online.filter((r) => r.role !== "owner");
  // My own dances online that aren't in this browser yet: they open (and download) from the list like any other.
  const mineOnline = online.filter((r) => r.role === "owner" && !projects?.some((p) => p.id === r.id));

  const mine = projects?.filter((p) => (gated ? !locked && ownedBy(p, email) : !p.share || p.share.role === "owner")) ?? null;
  const sharedHere = locked ? [] : (projects ?? []).filter((p) => p.share && p.share.role !== "owner");
  const shared: SharedEntry[] = [
    ...remote.map((r) => ({ ...r, local: sharedHere.find((p) => p.id === r.id) })),
    ...sharedHere.filter((p) => !remote.some((r) => r.id === p.id)).map((p) => ({ id: p.id, name: p.name, ownerName: p.share!.owner, role: p.share!.role, local: p })),
  ];

  const named = name.trim();
  async function create() {
    if (!named || locked) return;
    const project = { ...newProject(named), ...(email ? { ownerEmail: email } : {}) };
    await saveProject(project);
    go({ name: "project", id: project.id, stage: "music" });
  }

  async function remove(project: Project | SharedEntry) {
    const local = "sources" in project ? project : projects?.find((p) => p.id === project.id);
    const theirs = local?.share ? local.share.role !== "owner" : "role" in project && project.role !== "owner";
    const isOnline = Boolean(local?.share) || !local;
    const question = theirs
      ? `Remove “${project.name}” from this browser? It stays shared with you, and you can open it again from its link.`
      : isOnline
        ? `Delete “${project.name}”? It's deleted from your account on every computer${local?.share?.open ? ", and everyone you shared it with loses it" : ""}. Its songs and videos stay in your Drive. This can't be undone.`
        : `Delete “${project.name}” and its music from this browser? This can't be undone.`;
    if (!window.confirm(question)) return;
    if (!theirs && isOnline) {
      try {
        await deleteOnline(project.id);
      } catch (e) {
        return window.alert(`Couldn't delete the dance online: ${e instanceof Error ? e.message : e}`);
      }
      setOnline((list) => list.filter((r) => r.id !== project.id));
    }
    if (!local) return;
    await deleteProject(local);
    void deleteLocalHistory(project.id);
    setProjects((list) => list?.filter((p) => p.id !== project.id) ?? null);
  }

  return (
    <main className="home">
      <header className="home-header">
        <div className="brand"><img src="/icon.svg" alt="" /> Groovy</div>
        <div className="home-account">
          {gated && checked && (session ? (
            <>
              {session.user.picture ? <img className="account-photo" src={session.user.picture} alt="" referrerPolicy="no-referrer" /> : <span className="drive-avatar">{session.user.name[0]}</span>}
              <span className="small">{session.user.name}</span>
              <button className="btn btn-sm btn-ghost" onClick={() => void signOut()}>Sign out</button>
            </>
          ) : (
            <button className="btn btn-sm" disabled={busy} onClick={() => signIn()}>{busy ? "Going to Google…" : "Sign in with Google"}</button>
          ))}
          <TourButton id="home" />
          <ThemeToggle />
        </div>
      </header>

      <section className="home-hero">
        <p className="home-tagline">Get groovy.</p>
        <h1>From the music cut<br />to the final recording.</h1>
        <p>Cut your music on the counts, build the choreography on top of it, then teach, block, and clean it, all in one place.</p>
        {locked ? (
          <>
            <button className="btn btn-primary btn-lg" data-tour="home-signin" disabled={!checked || busy} onClick={() => signIn()}>{busy ? "Going to Google…" : "Sign in with Google to start"}</button>
            <p className="muted small home-signin-why">Your dances are kept with your Google account, so they're yours even when others use this computer, and you can share them with your troupe.</p>
          </>
        ) : naming ? (
          <form className="new-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
            <input autoFocus required placeholder="Name your dance" aria-label="Dance name" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Escape" && setNaming(false)} />
            <button className="btn btn-primary" type="submit" disabled={!named} title={named ? undefined : "Give the dance a name first"}>Create</button>
            <button className="btn btn-ghost" type="button" onClick={() => setNaming(false)}>Cancel</button>
          </form>
        ) : (
          <button className="btn btn-primary btn-lg" data-tour="home-new" onClick={() => setNaming(true)}><Icon name="plus" /> New dance</button>
        )}
      </section>

      <section className="home-projects" aria-labelledby="recent" data-tour="home-dances">
        <h2 id="recent">Your dances</h2>
        {locked ? (
          <p className="muted">{checked ? "Sign in to see your dances." : ""}</p>
        ) : mine === null ? null : mine.length + mineOnline.length === 0 ? (
          <p className="muted">No dances yet. Start one above.</p>
        ) : (
          <ul className="project-grid">
            {mineOnline.map((entry) => (
              <li key={entry.id} className="project-card">
                <button className="project-open" onClick={() => go({ name: "project", id: entry.id })}>
                  <span className="project-stage">Online</span>
                  <strong>{entry.name}</strong>
                  <span className="muted">Not on this computer yet{entry.updatedAt ? ` · ${relativeDate(entry.updatedAt)}` : ""}</span>
                </button>
                <button className="icon-btn project-delete" title="Delete" aria-label={`Delete ${entry.name}`} onClick={() => void remove(entry)}><Icon name="trash" /></button>
              </li>
            ))}
            {mine.map((project) => (
              <li key={project.id} className="project-card">
                <button className="project-open" onClick={() => go({ name: "project", id: project.id, stage: project.stage })}>
                  <span className="project-stage">{stages.find((s) => s.id === project.stage)?.label}</span>
                  <strong>{project.name}{project.share?.open && <span className="project-shared" title="Shared"><Icon name="people" size={14} /></span>}</strong>
                  <span className="muted">
                    {project.sources.length} song{project.sources.length === 1 ? "" : "s"}
                    {project.clips.length > 0 && ` · ${formatTime(timelineDuration(project))} cut`}
                    {` · ${relativeDate(project.updatedAt)}`}
                  </span>
                </button>
                <button className="icon-btn project-delete" title="Delete" aria-label={`Delete ${project.name}`} onClick={() => void remove(project)}><Icon name="trash" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {shared.length > 0 && (
        <section className="home-projects" aria-labelledby="shared" data-tour="home-shared">
          <h2 id="shared">Shared with you</h2>
          <ul className="project-grid">
            {shared.map((entry) => (
              <li key={entry.id} className="project-card">
                <button className="project-open" onClick={() => go({ name: "project", id: entry.id, stage: entry.local?.stage })}>
                  <span className="project-stage">{ROLE_LABELS[entry.role]}</span>
                  <strong>{entry.name}</strong>
                  <span className="muted">Shared by {entry.ownerName}{entry.local ? ` · ${relativeDate(entry.local.updatedAt)}` : ""}</span>
                </button>
                {entry.local && <button className="icon-btn project-delete" title="Remove from this browser" aria-label={`Remove ${entry.name} from this browser`} onClick={() => void remove(entry.local!)}><Icon name="x" /></button>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
