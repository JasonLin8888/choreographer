// The sign-in server (Vercel functions in api/auth/; the dev server runs the same code, see vite.config.ts).
//
// Google only gives a long-lived "refresh token" to a server, since a web page can't keep it secret. So signing in goes
// through here: Google sends the person back to /api/auth/callback with a code, the server trades it (with the client
// secret) for a refresh token, and keeps that in an encrypted cookie the page can't read. From then on the page asks
// /api/auth/token for a fresh hour-long access token whenever it needs one, without any popup, until the person signs
// out (or doesn't use the app for about six months).
//
// Server settings (in .env.local for development, Vercel's Environment Variables when hosted):
//   VITE_GOOGLE_CLIENT_ID   the OAuth client's ID (also used by the page)
//   GOOGLE_CLIENT_SECRET    the OAuth client's secret: never in the code or the page
//   AUTH_COOKIE_SECRET      32 random bytes, base64, for encrypting the cookie

export const SCOPES = ["openid", "email", "profile", "https://www.googleapis.com/auth/drive.readonly", "https://www.googleapis.com/auth/drive.file"];
const COOKIE = "choreo_auth";
const STATE = "choreo_state";
const KEEP = 180 * 24 * 3600; // seconds

export function settings() {
  const clientId = process.env.VITE_GOOGLE_CLIENT_ID ?? "";
  const secret = process.env.GOOGLE_CLIENT_SECRET ?? "";
  const cookieKey = process.env.AUTH_COOKIE_SECRET ?? "";
  const missing = [!clientId && "VITE_GOOGLE_CLIENT_ID", !secret && "GOOGLE_CLIENT_SECRET", !cookieKey && "AUTH_COOKIE_SECRET"].filter(Boolean);
  return { clientId, secret, cookieKey, missing };
}

export const redirectUri = (request: Request) => `${new URL(request.url).origin}/api/auth/callback`;

export function json(body: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers } });
}

// ---- cookies ----

export function readCookie(request: Request, name: string) {
  const header = request.headers.get("cookie") ?? "";
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

const cookie = (name: string, value: string, maxAge: number, path = "/api/auth") => `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
export const stateCookie = (value: string) => cookie(STATE, value, 600);
export const clearState = () => cookie(STATE, "", 0);
export const readState = (request: Request) => readCookie(request, STATE);
export const clearSession = () => cookie(COOKIE, "", 0);

// ---- the encrypted refresh token (AES-GCM) ----

async function key(base64: string) {
  return crypto.subtle.importKey("raw", Buffer.from(base64, "base64"), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function sessionCookie(refreshToken: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(settings().cookieKey), new TextEncoder().encode(refreshToken)));
  return cookie(COOKIE, `${Buffer.from(iv).toString("base64url")}.${Buffer.from(sealed).toString("base64url")}`, KEEP);
}

export async function readSession(request: Request): Promise<string | null> {
  const value = readCookie(request, COOKIE);
  if (!value) return null;
  const [iv, sealed] = value.split(".");
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: Buffer.from(iv, "base64url") }, await key(settings().cookieKey), Buffer.from(sealed, "base64url"));
    return new TextDecoder().decode(plain);
  } catch {
    return null; // tampered with, or encrypted with an older key
  }
}

// ---- Google ----

export interface Tokens {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  id_token?: string;
  scope?: string;
}

export async function googleToken(params: Record<string, string>): Promise<Tokens> {
  const { clientId, secret } = settings();
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: clientId, client_secret: secret, ...params }),
  });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error_description || body.error || `Google said ${res.status}`), { code: body.error as string | undefined });
  return body;
}

// The person's name, email and picture, from the ID token Google just sent the server directly (so it's trusted).
export function userFrom(idToken: string | undefined) {
  if (!idToken) return null;
  const claims = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
  return { name: (claims.name as string) || (claims.email as string), email: claims.email as string, picture: claims.picture as string | undefined };
}

// Only send people back to a page of this app (no open redirects).
export function safeReturn(value: string | null) {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}
