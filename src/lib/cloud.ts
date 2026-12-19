import { getAuth, GoogleAuthProvider, signInWithCredential, signOut as firebaseSignOut, type Auth } from "firebase/auth";
import {
  collection, deleteDoc, doc, getDoc, getDocs, initializeFirestore, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc, where, writeBatch,
  type Firestore, type Unsubscribe,
} from "firebase/firestore";
import { create } from "zustand";
import { EVERYONE, reachedDancers } from "./comments";
import { describeChanges, formationsBefore, nextEntry, type Change, type HistoryEntry } from "./changes";
import { firebaseApp, firebaseConfigured } from "./firebase";
import { getToken, useGoogle } from "./google/auth";
import { saveProject } from "./storage";
import { useProject } from "./store";
import { stages, type Comment, type Note, type Project, type Reply, type Role, type StageId } from "./types";
import { uid } from "./util";

// Shared dances, kept in Firebase (Firestore) so everyone sees the same dance and comments live. Videos and songs stay
// in Google Drive; this holds the dance itself. Each browser keeps its own copy (IndexedDB) and syncs it:
//
//   dances/{id}             who has access (people, link, dancersSee) and the dance, without its notes and final edit
//   dances/{id}/parts/notes the notes; dances/{id}/parts/final the final edit (apart, so they can be kept from dancers)
//   dances/{id}/comments/*  one per rehearsal comment
//   dances/{id}/replies/*   one per reply (apart from the comment, so a tagged dancer can reply without being able to
//                           change the comment)
//   dances/{id}/requests/*  people asking for access, by their Firebase user id
//   dances/{id}/suggestions/* notes suggested by assistant choreographers, until an editor approves (moves it into
//                           the notes) or turns it down (deletes it); the choreography team only
//   dances/{id}/history/*   who changed what, in plain words (an entry gathers one person's edits over a couple of
//                           minutes); only the choreography team can read it, since it can mention hidden notes
//
// Who may read and write what is enforced by Firestore's security rules (firestore.rules), not just by the app.

export type LinkAccess = "off" | "view" | "comment";

export interface Person {
  role: Exclude<Role, "owner">;
  name?: string;
  dancerId?: string; // which dancer in the cast this person is, so @tags reach them
}

export interface DanceDoc {
  owner: string; // Firebase user id
  ownerEmail: string;
  ownerName: string;
  name: string;
  link: LinkAccess;
  people: Record<string, Person>; // by email (lowercase)
  emails: string[]; // the same emails, for "shared with me"
  dancersSee: StageId[];
  project: string; // the dance as JSON, without comments, notes and final edit
  rev: number;
  client: string; // the browser that wrote the last change
  updatedBy: { email: string; name: string };
}

export type { HistoryEntry } from "./changes";

export interface AccessRequest {
  uid: string;
  email: string;
  name: string;
  at: number;
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: "Owner",
  co: "Co-choreographer",
  assistant: "Assistant choreographer",
  dancer: "Dancer",
  viewer: "Viewer",
};
export const ROLE_HINTS: Record<Role, string> = {
  owner: "Shares the dance",
  co: "Can edit everything",
  assistant: "Can comment and suggest notes",
  dancer: "Can comment",
  viewer: "Can only look",
};

export const canEdit = (role?: Role | null) => !role || role === "owner" || role === "co";
export const canComment = (role?: Role | null) => !role || role !== "viewer";
export const ALL_STAGES = stages.map((s) => s.id);

// ---- Firebase sign-in: the same Google account as Drive, from the sign-in server's ID token ----

let db: Firestore | null = null;
let auth: Auth | null = null;
const CLIENT = uid("b_"); // this browser tab, so it can tell its own writes from others'

function firebase() {
  if (!firebaseConfigured) throw new Error("Sharing isn't set up: add the VITE_FIREBASE_ settings to .env.local.");
  if (!db || !auth) {
    db = initializeFirestore(firebaseApp(), { ignoreUndefinedProperties: true });
    auth = getAuth(firebaseApp());
  }
  return { db, auth };
}

export class NeedsSignIn extends Error {
  constructor() {
    super("Sign in with Google to open shared dances.");
  }
}

// Signed in to Firebase as the person signed in to Google. Firebase remembers its sign-in, so this only talks to
// Google when the account changes. Parts of the page ask at the same time; they share one sign-in, since the first
// sign-in of a new account creates its Firebase user, and doing that twice at once fails ("duplicate-raw-id").
let signingIn: Promise<{ uid: string; email: string; name: string }> | null = null;
export function cloudUser() {
  signingIn ??= signInToFirebase().finally(() => { signingIn = null; });
  return signingIn;
}

async function signInToFirebase() {
  const { auth } = firebase();
  await auth.authStateReady();
  const google = useGoogle.getState();
  if (!google.checked) await new Promise<void>((resolve) => { const stop = useGoogle.subscribe((s) => { if (s.checked) { stop(); resolve(); } }); });
  const session = useGoogle.getState().session;
  if (!session || session.fake) {
    if (auth.currentUser) await firebaseSignOut(auth);
    throw new NeedsSignIn();
  }
  const email = session.user.email.toLowerCase();
  if (auth.currentUser?.email?.toLowerCase() === email) return { uid: auth.currentUser.uid, email, name: session.user.name };
  await getToken(); // a fresh ID token comes with a fresh access token
  const idToken = useGoogle.getState().session?.idToken;
  if (!idToken) throw new NeedsSignIn();
  try {
    const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return { uid: user.uid, email, name: session.user.name };
  } catch (e) {
    // Another tab created this account's Firebase user at the same moment: it exists now, so try once more.
    if ((e as { code?: string }).code !== "auth/duplicate-raw-id") throw e;
    const { user } = await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
    return { uid: user.uid, email, name: session.user.name };
  }
}

export async function cloudSignOut() {
  if (auth?.currentUser) await firebaseSignOut(auth);
}

// ---- turning a dance into documents and back ----

// The same data always gives the same text (keys in order), so comparing what was last synced is reliable.
function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]])) : v));
}

const PERSONAL: (keyof Project)[] = ["stage", "updatedAt", "share", "comments", "notes", "edit", "suggestions", "ownerEmail"]; // not shared, or kept apart
function main(project: Project) {
  const out: Record<string, unknown> = { ...project };
  for (const key of PERSONAL) delete out[key];
  return out;
}
const notesPart = (p: Project) => ({ notes: p.notes });
const finalPart = (p: Project) => ({ edit: p.edit });

type CommentDoc = Omit<Comment, "replies" | "marks"> & { marks: string; taggedEmails: string[]; everyone: boolean };
type ReplyDoc = Reply & { commentId: string };

// taggedEmails: everyone the comment reaches (tagged, in a tagged group, or tagged with @everyone).
function commentDoc(c: Comment, people: Record<string, Person>, cast: Pick<Project, "dancers" | "groups">): CommentDoc {
  const { replies: _r, marks, ...rest } = c;
  const reached = new Set(reachedDancers(c.dancerIds, cast));
  const taggedEmails = Object.entries(people).filter(([, p]) => p.dancerId && reached.has(p.dancerId)).map(([email]) => email);
  return { ...rest, marks: JSON.stringify(marks), taggedEmails, everyone: c.dancerIds.includes(EVERYONE) };
}

function fromCommentDoc(d: CommentDoc, replies: Reply[]): Comment {
  const { marks, taggedEmails: _t, everyone: _e, ...rest } = d;
  return { ...rest, marks: JSON.parse(marks || "[]"), replies };
}

// Shared with anyone besides the owner.
const isOpen = (d: Pick<DanceDoc, "link" | "people">) => d.link !== "off" || Object.keys(d.people).length > 0;

function roleIn(d: DanceDoc, me: { uid: string; email: string }): Role | null {
  if (d.owner === me.uid) return "owner";
  const person = d.people[me.email];
  if (person) return person.role;
  return d.link === "comment" ? "dancer" : d.link === "view" ? "viewer" : null;
}

// ---- sharing a dance ----

export async function shareDance(project: Project): Promise<void> {
  const me = await cloudUser();
  const { db } = firebase();
  const dance: DanceDoc = {
    owner: me.uid, ownerEmail: me.email, ownerName: me.name, name: project.name, link: "off", people: {}, emails: [me.email], dancersSee: ALL_STAGES,
    project: stable(main(project)), rev: 1, client: CLIENT, updatedBy: { email: me.email, name: me.name },
  };
  // The dance first: the rules for its notes and comments look it up to see who may write them.
  await setDoc(doc(db, "dances", project.id), { ...dance, updatedAt: serverTimestamp() });
  const batch = writeBatch(db);
  batch.set(doc(db, "dances", project.id, "parts", "notes"), { json: stable(notesPart(project)) });
  batch.set(doc(db, "dances", project.id, "parts", "final"), { json: stable(finalPart(project)) });
  for (const c of project.comments) {
    const author = c.authorEmail ?? me.email;
    batch.set(doc(db, "dances", project.id, "comments", c.id), { ...commentDoc({ ...c, authorEmail: author }, {}, project) });
    for (const r of c.replies) batch.set(doc(db, "dances", project.id, "replies", r.id), { ...r, authorEmail: r.authorEmail ?? me.email, commentId: c.id });
  }
  await batch.commit();
  const share = { role: "owner" as const, owner: me.name, dancersSee: ALL_STAGES, syncedAt: Date.now(), open: false };
  const now = useProject.getState().project;
  if (now?.id === project.id) {
    useProject.setState({ project: { ...now, share } });
    await saveProject(useProject.getState().project!);
    startSync(project.id);
  } else await saveProject({ ...project, share });
}

// Every dance of a signed-in choreographer is kept online, private to them until they share it: it opens on any
// computer they sign in on. (Online is the same as "shared with nobody yet".)
export const putOnline = shareDance;

// Stop sharing with others: the dance stays online, private again.
export async function makePrivate(id: string) {
  await updateSharing(id, { people: {}, link: "off" });
}

// Delete the dance online: its documents, comments and history (the songs and videos stay in Drive).
export async function deleteOnline(id: string) {
  const { db } = firebase();
  for (const sub of ["comments", "replies", "requests", "parts", "history"]) {
    const all = await getDocs(collection(db, "dances", id, sub));
    await Promise.all(all.docs.map((d) => deleteDoc(d.ref)));
  }
  await deleteDoc(doc(db, "dances", id));
  stopSync();
  useProject.setState((s) => (s.project?.id === id ? { project: { ...s.project, share: null }, guard: null } : s));
  const now = useProject.getState().project;
  if (now?.id === id) await saveProject(now);
}

export async function updateSharing(id: string, change: Partial<Pick<DanceDoc, "link" | "people" | "dancersSee">>) {
  const { db } = firebase();
  const patch: Record<string, unknown> = { ...change };
  if (change.people) patch.emails = [...new Set([...Object.keys(change.people), ...(useSync.getState().ownerEmail ? [useSync.getState().ownerEmail] : [])])];
  await updateDoc(doc(db, "dances", id), patch);
}

export async function requestAccess(id: string) {
  const me = await cloudUser();
  const { db } = firebase();
  await setDoc(doc(db, "dances", id, "requests", me.uid), { email: me.email, name: me.name, at: Date.now() });
}

export async function answerRequest(id: string, request: AccessRequest, role: Person["role"] | null, people: Record<string, Person>) {
  const { db } = firebase();
  if (role) await updateSharing(id, { people: { ...people, [request.email]: { ...people[request.email], role, name: request.name } } });
  await deleteDoc(doc(db, "dances", id, "requests", request.uid));
}

export function watchRequests(id: string, onChange: (requests: AccessRequest[]) => void): Unsubscribe {
  const { db } = firebase();
  return onSnapshot(collection(db, "dances", id, "requests"), (snap) => onChange(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<AccessRequest, "uid">) })).sort((a, b) => a.at - b.at)), () => onChange([]));
}

// The dances online for this account: its own (the owner's email is in the list too) and those others shared with
// it by email (dances opened through "anyone with the link" are kept in this browser).
export async function onlineDances(): Promise<{ id: string; name: string; ownerName: string; role: Role; updatedAt: number }[]> {
  const me = await cloudUser();
  const { db } = firebase();
  const snap = await getDocs(query(collection(db, "dances"), where("emails", "array-contains", me.email)));
  return snap.docs.map((d) => {
    const data = d.data() as DanceDoc & { updatedAt?: { toMillis(): number } };
    const role: Role = data.owner === me.uid ? "owner" : data.people[me.email]?.role ?? "viewer";
    return { id: d.id, name: data.name, ownerName: data.ownerName, role, updatedAt: data.updatedAt?.toMillis() ?? 0 };
  });
}

// ---- opening a shared dance ----

export type OpenResult = { project: Project } | { denied: true } | { missing: true };

// The shared dance as a project, for a browser that doesn't have it yet (or to refresh its copy).
export async function fetchDance(id: string, local?: Project | null): Promise<OpenResult> {
  const me = await cloudUser();
  const { db } = firebase();
  let snap;
  try {
    snap = await getDoc(doc(db, "dances", id));
  } catch (e) {
    if ((e as { code?: string }).code === "permission-denied") return { denied: true };
    throw e;
  }
  if (!snap.exists()) return { missing: true };
  const d = snap.data() as DanceDoc;
  const role = roleIn(d, me)!;
  const seeAll = role !== "dancer" && role !== "viewer";
  const part = async (name: string) => {
    if (!seeAll && !d.dancersSee.includes(name as StageId)) return null;
    const p = await getDoc(doc(db, "dances", id, "parts", name));
    return p.exists() ? JSON.parse(p.data().json) : null;
  };
  const team = role === "owner" || role === "co" || role === "assistant";
  const [notes, final, comments, suggestions] = await Promise.all([
    part("notes"), part("final"), loadComments(id),
    team ? getDocs(collection(db, "dances", id, "suggestions")).then((q) => q.docs.map((x) => x.data() as Note), () => [] as Note[]) : [] as Note[],
  ]);
  const base: Project = local ?? ({ stage: "rehearsal" } as Project);
  const project: Project = {
    ...base,
    ...(JSON.parse(d.project) as Project),
    id,
    notes: notes?.notes ?? [],
    suggestions,
    edit: final?.edit ?? null,
    comments,
    stage: base.stage ?? "rehearsal",
    updatedAt: Date.now(),
    share: { role, owner: d.ownerName, dancersSee: d.dancersSee, syncedAt: Date.now(), open: isOpen(d) },
    ...(role === "owner" ? { ownerEmail: me.email } : {}),
  };
  return { project };
}

async function loadComments(id: string) {
  const { db } = firebase();
  const [cs, rs] = await Promise.all([getDocs(collection(db, "dances", id, "comments")), getDocs(collection(db, "dances", id, "replies"))]);
  return assemble(cs.docs.map((d) => d.data() as CommentDoc), rs.docs.map((d) => d.data() as ReplyDoc));
}

function assemble(comments: CommentDoc[], replies: ReplyDoc[]): Comment[] {
  return comments
    .map((c) => fromCommentDoc(c, replies.filter((r) => r.commentId === c.id).sort((a, b) => a.createdAt - b.createdAt).map(({ commentId: _c, ...r }) => r)))
    .sort((a, b) => a.createdAt - b.createdAt);
}

// ---- live sync ----

interface SyncState {
  id: string | null;
  status: "idle" | "syncing" | "saved" | "offline" | "error";
  error: string | null;
  lastEdit: { name: string; email: string } | null; // who made the latest change to the dance
  people: Record<string, Person>;
  link: LinkAccess;
  ownerEmail: string;
  history: HistoryEntry[]; // newest first (the choreography team only)
}
export const useSync = create<SyncState>(() => ({ id: null, status: "idle", error: null, lastEdit: null, people: {}, link: "off", ownerEmail: "", history: [] }));

// Who last changed something (a formation, note, video...), from the history.
export function lastEditOf(history: HistoryEntry[], id: string): HistoryEntry | undefined {
  return history.find((e) => e.changes.some((c) => c.ids.includes(id)));
}

let stop: (() => void) | null = null;

export function stopSync() {
  stop?.();
  stop = null;
  useSync.setState({ id: null, status: "idle", error: null, lastEdit: null, history: [] });
}

// Keep the open (shared) dance in step with Firebase both ways until stopSync().
export function startSync(id: string) {
  stopSync();
  const { db } = firebase();
  const unsubs: Unsubscribe[] = [];
  let me: { uid: string; email: string; name: string } | null = null;
  let synced = { main: "", notes: "", final: "" };
  let syncedComments = new Map<string, string>(); // comment id → its doc as text
  let syncedReplies = new Set<string>();
  let syncedSuggestions = new Map<string, string>(); // suggestion id → its doc as text
  let commentDocs: CommentDoc[] = [];
  let replyDocs: ReplyDoc[] = [];
  let dance: DanceDoc | null = null;
  let rev = 0;
  // Nothing goes up until the shared version of it has come down, so an older copy here can't overwrite it.
  const loaded = { notes: false, final: false, comments: false, suggestions: false };
  let timer: number | undefined;
  let stopped = false;
  let entry: HistoryEntry | null = null; // this browser's latest history entry, which new edits join for a while

  // Note who changed what. Edits within two minutes of the last ones join the same entry.
  function record(changes: Change[], before: Record<string, string>, formations: Project["formations"] = []) {
    if (!changes.length || !me) return;
    entry = nextEntry(entry, { email: me.email, name: me.name }, changes, before, formations);
    const { id: entryId, ...data } = entry;
    void setDoc(doc(db, "dances", id, "history", entryId), data).catch((e) => console.warn("Groovy: couldn't save the history", e));
  }
  useSync.setState({ id, status: "syncing", error: null });

  const project = () => {
    const p = useProject.getState().project;
    return p?.id === id ? p : null;
  };
  const receive = (change: (p: Project) => Project) => {
    const p = project();
    if (!p) return;
    const next = change(p);
    useProject.setState({ project: next });
    void saveProject(next);
  };
  const fail = (e: unknown) => {
    const code = (e as { code?: string }).code;
    useSync.setState({ status: code === "unavailable" ? "offline" : "error", error: code === "permission-denied" ? "You can't change that in this dance." : String((e as Error).message ?? e) });
  };

  // Changes made here go up, shortly after they're made.
  async function push() {
    const p = project();
    if (!p || !me || !dance || stopped) return;
    const role = p.share?.role ?? null;
    const writes: Promise<unknown>[] = [];
    if (canEdit(role)) {
      const changes: Change[] = [];
      let before: Record<string, string> = {};
      const m = stable(main(p));
      if (m !== synced.main) {
        if (synced.main) {
          const old = JSON.parse(synced.main) as Project;
          changes.push(...describeChanges(old, main(p)));
          before = formationsBefore(old, p);
        }
        synced.main = m;
        rev += 1;
        writes.push(updateDoc(doc(db, "dances", id), { project: m, name: p.name, rev, client: CLIENT, updatedBy: { email: me.email, name: me.name }, updatedAt: serverTimestamp() }));
      }
      const n = stable(notesPart(p));
      if (loaded.notes && n !== synced.notes) {
        if (synced.notes) changes.push(...describeChanges(JSON.parse(synced.notes), notesPart(p)));
        synced.notes = n;
        writes.push(setDoc(doc(db, "dances", id, "parts", "notes"), { json: n }));
      }
      const f = stable(finalPart(p));
      if (loaded.final && f !== synced.final) {
        if (synced.final) changes.push(...describeChanges(JSON.parse(synced.final), finalPart(p)));
        synced.final = f;
        writes.push(setDoc(doc(db, "dances", id, "parts", "final"), { json: f }));
      }
      record(changes, before, p.formations);
    }
    // Suggested notes: an assistant writes their own; an editor approves (the note goes into the notes above) or turns
    // one down, which deletes it.
    if ((canEdit(role) || role === "assistant") && loaded.suggestions) {
      const here = new Map((p.suggestions ?? []).map((x) => [x.id, x]));
      for (const [sid, x] of here) {
        if (x.suggestedBy !== me.email) continue;
        const text = stable(x);
        if (syncedSuggestions.get(sid) === text) continue;
        syncedSuggestions.set(sid, text);
        writes.push(setDoc(doc(db, "dances", id, "suggestions", sid), JSON.parse(text)));
      }
      for (const [sid, text] of syncedSuggestions) {
        if (here.has(sid)) continue;
        syncedSuggestions.delete(sid);
        if (canEdit(role) || (JSON.parse(text) as Note).suggestedBy === me.email) writes.push(deleteDoc(doc(db, "dances", id, "suggestions", sid)));
      }
    }
    if (canComment(role) && loaded.comments) {
      const people = dance.people;
      const seen = new Set<string>();
      for (const c of p.comments) {
        seen.add(c.id);
        const mine = c.authorEmail === me.email || !c.authorEmail;
        if (canEdit(role) || mine) {
          const text = stable(commentDoc({ ...c, authorEmail: c.authorEmail ?? me.email }, people, p));
          if (syncedComments.get(c.id) !== text) {
            syncedComments.set(c.id, text);
            writes.push(setDoc(doc(db, "dances", id, "comments", c.id), JSON.parse(text)));
          }
        }
        for (const r of c.replies) {
          if (syncedReplies.has(r.id)) continue;
          syncedReplies.add(r.id);
          writes.push(setDoc(doc(db, "dances", id, "replies", r.id), { ...r, authorEmail: r.authorEmail ?? me.email, commentId: c.id }));
        }
      }
      for (const [cid] of syncedComments) {
        if (seen.has(cid)) continue;
        syncedComments.delete(cid);
        writes.push(deleteDoc(doc(db, "dances", id, "comments", cid)));
      }
      const replyIds = new Set(p.comments.flatMap((c) => c.replies.map((r) => r.id)));
      for (const rid of syncedReplies) {
        if (replyIds.has(rid)) continue; // gone here: deleted, or its comment was
        syncedReplies.delete(rid);
        writes.push(deleteDoc(doc(db, "dances", id, "replies", rid)));
      }
    }
    if (!writes.length) return;
    useSync.setState({ status: "syncing" });
    try {
      await Promise.all(writes);
      useSync.setState({ status: "saved", error: null });
      receive((x) => ({ ...x, share: x.share && { ...x.share, syncedAt: Date.now() } }));
    } catch (e) {
      fail(e);
      // Put back what the shared dance says, so this copy doesn't keep a change that wasn't allowed.
      if (dance) applyDance(dance, true);
      applyComments();
      applySuggestions();
    }
  }
  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => void push(), 600);
  };

  // Changes from others come down.
  function applyDance(d: DanceDoc, force = false) {
    dance = d;
    rev = Math.max(rev, d.rev);
    useSync.setState({ lastEdit: d.updatedBy, people: d.people, link: d.link, ownerEmail: d.ownerEmail });
    if (!me) return;
    const role = roleIn(d, me);
    if (!role) {
      useSync.setState({ status: "error", error: "You no longer have access to this dance." });
      return;
    }
    const remote = stable(JSON.parse(d.project));
    const changed = remote !== synced.main;
    if (force || (changed && d.client !== CLIENT)) {
      synced.main = remote;
      receive((p) => ({ ...p, ...(JSON.parse(d.project) as Project), id, share: { role, owner: d.ownerName, dancersSee: d.dancersSee, syncedAt: Date.now(), open: isOpen(d) } }));
    } else {
      receive((p) => (p.share?.role === role && stable(p.share.dancersSee) === stable(d.dancersSee) && p.share.open === isOpen(d) ? p : { ...p, share: { role, owner: d.ownerName, dancersSee: d.dancersSee, syncedAt: p.share?.syncedAt ?? Date.now(), open: isOpen(d) } }));
    }
    // Dances shared before every dance went online didn't list the owner's email (needed to find your own dances).
    if (role === "owner" && !d.emails.includes(d.ownerEmail)) void updateDoc(doc(db, "dances", id), { emails: [...d.emails, d.ownerEmail] }).catch(() => undefined);
    useProject.setState({ guard: canEdit(role) ? null : guardFor(role, me.email) });
  }
  function applyComments() {
    if (!dance) return;
    const comments = assemble(commentDocs, replyDocs);
    syncedComments = new Map(commentDocs.map((c) => [c.id, stable(c)]));
    syncedReplies = new Set(replyDocs.map((r) => r.id));
    receive((p) => (stable(p.comments) === stable(comments) ? p : { ...p, comments }));
  }

  let suggestionDocs: Note[] = [];
  function applySuggestions() {
    if (!loaded.suggestions) return;
    syncedSuggestions = new Map(suggestionDocs.map((x) => [x.id, stable(x)]));
    const list = [...suggestionDocs].sort((a, b) => a.createdAt - b.createdAt);
    receive((p) => (stable(p.suggestions ?? []) === stable(list) ? p : { ...p, suggestions: list }));
  }

  void (async () => {
    try {
      me = await cloudUser();
    } catch (e) {
      fail(e);
      return;
    }
    if (stopped) return;
    // First: is there a newer shared version than this copy, or changes here that never went up?
    const first = await getDoc(doc(db, "dances", id)).catch((e) => { fail(e); return null; });
    if (!first?.exists() || stopped) {
      if (first && !first.exists()) useSync.setState({ status: "error", error: "This dance isn't shared anymore." });
      return;
    }
    const d = first.data() as DanceDoc & { updatedAt?: { toMillis(): number } };
    const p = project();
    const remoteTime = d.updatedAt?.toMillis() ?? 0;
    const localNewer = p && p.share && p.updatedAt > p.share.syncedAt && p.share.syncedAt >= remoteTime;
    if (localNewer) {
      // Edited here while offline: keep this copy's version; it goes up below.
      synced.main = stable(JSON.parse(d.project));
      dance = d;
      rev = d.rev;
      useSync.setState({ lastEdit: d.updatedBy, people: d.people, link: d.link, ownerEmail: d.ownerEmail });
      useProject.setState({ guard: canEdit(roleIn(d, me)) ? null : guardFor(roleIn(d, me)!, me.email) });
    } else applyDance(d, true);
    const role = roleIn(d, me);
    const seeAll = role !== "dancer" && role !== "viewer";
    // The owner's name as Google has it now (shown to everyone as "Shared by …").
    if (role === "owner" && d.ownerName !== me.name) void updateDoc(doc(db, "dances", id), { ownerName: me.name }).catch(() => undefined);

    unsubs.push(onSnapshot(doc(db, "dances", id), (snap) => {
      if (!snap.exists()) return useSync.setState({ status: "error", error: "This dance isn't shared anymore." });
      applyDance(snap.data() as DanceDoc); // its own writes too: sharing settings changed here show up at once
    }, fail));
    for (const name of ["notes", "final"] as const) {
      if (!seeAll && !d.dancersSee.includes(name)) continue;
      unsubs.push(onSnapshot(doc(db, "dances", id, "parts", name), (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const first = !loaded[name];
        loaded[name] = true;
        if (!snap.exists()) return void (first && schedule());
        const json = snap.data().json as string;
        const text = stable(JSON.parse(json));
        if (first && localNewer) {
          synced[name] = text; // this copy's version goes up instead
          return schedule();
        }
        if (text === synced[name]) return;
        synced[name] = text;
        receive((x) => ({ ...x, ...JSON.parse(json) }));
      }, () => undefined));
    }
    if (seeAll && role !== null) {
      unsubs.push(onSnapshot(query(collection(db, "dances", id, "history"), orderBy("at", "desc"), limit(300)), (snap) => {
        useSync.setState({ history: snap.docs.map((x) => ({ id: x.id, ...(x.data() as Omit<HistoryEntry, "id">) })) });
      }, (e) => console.warn("Groovy: couldn't read the history", e)));
    }
    if (seeAll && role !== null) {
      unsubs.push(onSnapshot(collection(db, "dances", id, "suggestions"), (snap) => {
        if (snap.metadata.hasPendingWrites) return;
        const first = !loaded.suggestions;
        suggestionDocs = snap.docs.map((x) => x.data() as Note);
        loaded.suggestions = true;
        if (first) {
          // Suggestions made here while offline go up.
          const since = p?.share?.syncedAt ?? Infinity;
          const offline = (p?.suggestions ?? []).filter((x) => x.suggestedBy === me!.email && x.createdAt > since && !suggestionDocs.some((y) => y.id === x.id));
          syncedSuggestions = new Map(suggestionDocs.map((x) => [x.id, stable(x)]));
          receive((x) => ({ ...x, suggestions: [...suggestionDocs, ...offline].sort((a, b) => a.createdAt - b.createdAt) }));
          if (offline.length) schedule();
        } else applySuggestions();
      }, (e) => console.warn("Groovy: couldn't read the suggestions", e)));
    }
    const got = { comments: false, replies: false };
    const commentsIn = () => {
      if (!got.comments || !got.replies) return;
      const first = !loaded.comments;
      loaded.comments = true;
      applyComments();
      if (first) {
        // Comments and replies written here while offline (newer than the last sync) are kept and go up; everything
        // else is as the shared dance has it.
        const since = p?.share?.syncedAt ?? Infinity;
        const remote = useProject.getState().project?.comments ?? [];
        const offline = (p?.comments ?? []).filter((c) => !remote.some((r) => r.id === c.id) && c.createdAt > since);
        const offlineReplies = (p?.comments ?? []).flatMap((c) => c.replies.filter((r) => r.createdAt > since).map((r) => ({ ...r, commentId: c.id })));
        if (offline.length || offlineReplies.length) {
          receive((x) => ({
            ...x,
            comments: [...x.comments, ...offline].map((c) => ({ ...c, replies: [...c.replies, ...offlineReplies.filter((r) => r.commentId === c.id && !c.replies.some((y) => y.id === r.id)).map(({ commentId: _c, ...r }) => r)] })),
          }));
          schedule();
        }
      }
    };
    unsubs.push(onSnapshot(collection(db, "dances", id, "comments"), (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      commentDocs = snap.docs.map((x) => x.data() as CommentDoc);
      got.comments = true;
      commentsIn();
    }, fail));
    unsubs.push(onSnapshot(collection(db, "dances", id, "replies"), (snap) => {
      if (snap.metadata.hasPendingWrites) return;
      replyDocs = snap.docs.map((x) => x.data() as ReplyDoc);
      got.replies = true;
      commentsIn();
    }, fail));
    unsubs.push(useProject.subscribe((s, before) => {
      if (s.project !== before.project && s.project?.id === id) schedule();
    }));
    useSync.setState({ status: "saved" });
    if (localNewer) schedule();
  })();

  stop = () => {
    stopped = true;
    window.clearTimeout(timer);
    void push();
    unsubs.forEach((u) => u());
    useProject.setState({ guard: null });
  };
}

// What someone who can't edit everything may change: their own comments, replies, and which stage is open.
function guardFor(role: Role, email: string) {
  return (before: Project, after: Project): Project => {
    if (role === "viewer") return before.stage === after.stage ? before : { ...before, stage: after.stage };
    const comments = after.comments.flatMap((c): Comment[] => {
      const old = before.comments.find((x) => x.id === c.id);
      if (!old) return c.authorEmail === email ? [{ ...c, fixed: false }] : []; // a new comment of their own
      if (old.authorEmail === email) return [{ ...c, fixed: old.fixed, fixedBy: old.fixedBy }]; // their own, but not "fixed"
      // Someone else's comment: only new replies of their own (the rules check they may comment).
      const added = c.replies.filter((r) => !old.replies.some((x) => x.id === r.id) && r.authorEmail === email);
      const kept = old.replies.filter((r) => r.authorEmail !== email || c.replies.some((x) => x.id === r.id));
      return [{ ...old, replies: [...kept, ...added] }];
    });
    // Their own comments they deleted stay deleted; anyone else's come back.
    const restored = before.comments.filter((c) => c.authorEmail !== email && !after.comments.some((x) => x.id === c.id));
    // Assistants suggest notes: their own suggestions may change; everyone else's stay as they were.
    const suggestions = role === "assistant"
      ? [...(before.suggestions ?? []).filter((x) => x.suggestedBy !== email), ...(after.suggestions ?? []).filter((x) => x.suggestedBy === email)].sort((a, b) => a.createdAt - b.createdAt)
      : before.suggestions;
    const next = { ...before, stage: after.stage, comments: [...comments, ...restored].sort((a, b) => a.createdAt - b.createdAt), suggestions };
    return stable(next) === stable(before) ? before : next;
  };
}

export const shareLink = (id: string) => `${window.location.origin}/#/p/${id}`;
