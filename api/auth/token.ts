import { clearSession, googleToken, json, readSession, settings, userFrom } from "../_lib/google.js";

// A fresh access token (good for an hour) from the signed-in person's refresh token, with who they are. 401 when no one
// is signed in (or Google no longer accepts the refresh token: the person removed the app's access, or it went unused
// for six months).
export async function POST(request: Request) {
  if (settings().missing.length) return json({ error: "not-configured" }, 503);
  const refresh = await readSession(request);
  if (!refresh) return json({ error: "signed-out" }, 401);
  try {
    const tokens = await googleToken({ refresh_token: refresh, grant_type: "refresh_token" });
    return json({ token: tokens.access_token, expiresIn: tokens.expires_in, idToken: tokens.id_token, user: userFrom(tokens.id_token) });
  } catch (e) {
    if ((e as { code?: string }).code === "invalid_grant") return json({ error: "signed-out" }, 401, { "Set-Cookie": clearSession() });
    return json({ error: e instanceof Error ? e.message : "Google didn't answer." }, 502);
  }
}
