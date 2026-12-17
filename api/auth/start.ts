import { SCOPES, json, redirectUri, safeReturn, settings, stateCookie } from "../_lib/google.js";

// Sign in: send the person to Google's consent page. `return` is the app page to come back to.
export async function GET(request: Request) {
  const { clientId, missing } = settings();
  if (missing.length) return json({ error: `The sign-in server is missing ${missing.join(", ")}.` }, 500);
  const url = new URL(request.url);
  const state = `${crypto.randomUUID()}|${safeReturn(url.searchParams.get("return"))}`;
  const google = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  google.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(request),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline", // ask for a refresh token
    prompt: "consent select_account", // Google only sends a refresh token on consent
    include_granted_scopes: "true",
    state,
    ...(url.searchParams.get("hint") ? { login_hint: url.searchParams.get("hint")! } : {}),
  }).toString();
  return new Response(null, { status: 302, headers: { Location: google.toString(), "Set-Cookie": stateCookie(state), "Cache-Control": "no-store" } });
}
