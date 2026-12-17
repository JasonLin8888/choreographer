import { SCOPES, clearState, googleToken, readState, redirectUri, sessionCookie } from "../_lib/google.js";

// Google sends the person back here with a code. Trade it for tokens, keep the refresh token in the encrypted cookie,
// and go back to the app page they started from. Problems go back to that page with ?signin_error=… so it can say
// what happened.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") ?? "";
  const back = (path: string, error?: string, cookies: string[] = []) => {
    const hash = path.includes("#") ? path.slice(path.indexOf("#")) : "";
    const headers = new Headers({ Location: error ? `/?signin_error=${encodeURIComponent(error)}${hash}` : path, "Cache-Control": "no-store" });
    for (const c of [clearState(), ...cookies]) headers.append("Set-Cookie", c);
    return new Response(null, { status: 302, headers });
  };
  if (!state || state !== readState(request)) return back("/", "The sign-in took too long or was started in another tab. Try again.");
  const returnTo = state.slice(state.indexOf("|") + 1) || "/";
  const denied = url.searchParams.get("error");
  if (denied) return back(returnTo, denied === "access_denied" ? "Sign-in was cancelled." : denied);
  try {
    const tokens = await googleToken({ code: url.searchParams.get("code") ?? "", redirect_uri: redirectUri(request), grant_type: "authorization_code" });
    const granted = (tokens.scope ?? "").split(" ");
    if (!granted.includes(SCOPES[3])) return back(returnTo, "The app needs to see your Drive files to open rehearsal videos. Sign in again and leave the Drive boxes checked.");
    if (!tokens.refresh_token) return back(returnTo, "Google didn't let the app stay signed in. Try signing in again.");
    return back(returnTo, undefined, [await sessionCookie(tokens.refresh_token)]);
  } catch (e) {
    return back(returnTo, e instanceof Error ? e.message : "Sign-in failed.");
  }
}
