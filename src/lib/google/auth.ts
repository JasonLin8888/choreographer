import { create } from "zustand";

// Google sign-in, through the app's small sign-in server (api/auth/, Vercel functions). Signing in leaves the app for
// Google's consent page and comes back; the server then keeps the person signed in (an encrypted cookie holding Google's
// refresh token) and hands the page a fresh hour-long access token whenever it asks, without any popup. The page keeps
// only that short-lived token, in memory.
//
// In development, __choreo.fakeDrive() signs in a made-up user against a fake Drive, for testing without Google.

export const CLIENT_ID: string = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? "";

export interface GoogleUser {
  name: string;
  email: string;
  picture?: string;
}

interface Session {
  token: string;
  expires: number; // ms since epoch
  idToken?: string; // for signing in to Firebase with the same Google account (part 2)
  user: GoogleUser;
  fake?: boolean;
}

interface State {
  session: Session | null;
  checked: boolean; // asked the server whether someone is signed in
  expired: boolean; // was signed in, but Google no longer accepts the sign-in: sign in again
  serverMissing: boolean; // the sign-in server isn't set up (its secrets are missing)
  busy: boolean;
  error: string | null;
}

const HINT = "choreographer-google-hint";

export const useGoogle = create<State>(() => ({ session: null, checked: false, expired: false, serverMissing: false, busy: false, error: null }));

export const isConfigured = () => (Boolean(CLIENT_ID) && !useGoogle.getState().serverMissing) || Boolean(useGoogle.getState().session?.fake);

export class SignInNeeded extends Error {
  constructor() {
    super("You're signed out of Google. Sign in again with the Drive button at the top.");
  }
}

// Ask the sign-in server for a fresh token. Several callers at once share one request.
let refreshing: Promise<Session | null> | null = null;
function refresh(): Promise<Session | null> {
  refreshing ??= (async () => {
    const res = await fetch("/api/auth/token", { method: "POST", credentials: "same-origin" });
    const body = await res.json().catch(() => ({}));
    if (res.status === 503) {
      useGoogle.setState({ serverMissing: true, session: null });
      return null;
    }
    if (res.status === 401) {
      const had = Boolean(useGoogle.getState().session);
      useGoogle.setState({ session: null, expired: had });
      return null;
    }
    if (!res.ok) throw new Error(body.error || `The sign-in server said ${res.status}.`);
    const session: Session = { token: body.token, expires: Date.now() + (body.expiresIn ?? 3600) * 1000, idToken: body.idToken, user: body.user };
    try {
      localStorage.setItem(HINT, session.user.email);
    } catch {
      // no hint next time
    }
    useGoogle.setState({ session, expired: false, serverMissing: false });
    return session;
  })().finally(() => (refreshing = null));
  return refreshing;
}

// On opening the app: is someone signed in? And did a sign-in just come back with a problem?
export async function checkSignIn() {
  const params = new URLSearchParams(location.search);
  const problem = params.get("signin_error");
  if (problem) {
    useGoogle.setState({ error: problem });
    history.replaceState(null, "", location.pathname + location.hash);
  }
  if (!CLIENT_ID) return useGoogle.setState({ checked: true });
  try {
    await refresh();
  } catch (e) {
    useGoogle.setState({ error: e instanceof Error ? e.message : String(e) });
  }
  useGoogle.setState({ checked: true });
}

// Leave for Google's consent page; it comes back to this same page.
export function signIn() {
  if (!CLIENT_ID) {
    useGoogle.setState({ error: "Google sign-in isn't set up yet: the app needs its Google client ID (VITE_GOOGLE_CLIENT_ID)." });
    return;
  }
  let hint = "";
  try {
    hint = localStorage.getItem(HINT) ?? "";
  } catch {
    // no hint
  }
  useGoogle.setState({ busy: true, error: null });
  const params = new URLSearchParams({ return: location.pathname + location.hash, ...(hint ? { hint } : {}) });
  location.assign(`/api/auth/start?${params}`);
}

export async function signOut() {
  const { session } = useGoogle.getState();
  try {
    localStorage.removeItem(HINT);
  } catch {
    // nothing to forget
  }
  useGoogle.setState({ session: null, expired: false, error: null });
  if (session && !session.fake) await fetch("/api/auth/signout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
}

// The access token for a Drive request, renewed by the server when it's about to run out.
export async function getToken(): Promise<string> {
  const { session } = useGoogle.getState();
  if (session && (session.fake || session.expires > Date.now() + 60_000)) return session.token;
  const fresh = await refresh();
  if (!fresh) throw new SignInNeeded();
  return fresh.token;
}

// Development: a made-up signed-in user (see drive.ts's fake Drive).
export function fakeSignIn(user: GoogleUser) {
  useGoogle.setState({ session: { token: "fake", expires: Date.now() + 24 * 3600_000, user, fake: true }, checked: true, expired: false, error: null });
}
