import { clearSession, json, readSession } from "../_lib/google.js";

// Sign out: tell Google to forget the refresh token and drop the cookie.
export async function POST(request: Request) {
  const refresh = await readSession(request);
  if (refresh) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: "POST" }).catch(() => undefined);
  return json({ ok: true }, 200, { "Set-Cookie": clearSession() });
}
