// Checking who's asking, for server functions outside api/auth (the sign-in cookie is only sent to /api/auth/*). The
// page sends the Google ID token it got from /api/auth/token ("Authorization: Bearer <id token>"); this checks Google
// signed it (RS256, against Google's published keys), that it was made for this app's client ID, and that it hasn't
// run out (an hour). Returns { email, name } or null.

const CERTS = "https://www.googleapis.com/oauth2/v3/certs";
let keys = { at: 0, byKid: new Map() };

async function googleKey(kid) {
  if (!keys.byKid.has(kid) || Date.now() - keys.at > 6 * 3600_000) {
    const res = await fetch(CERTS);
    if (!res.ok) throw new Error(`Google's keys: ${res.status}`);
    const { keys: list } = await res.json();
    const byKid = new Map();
    for (const jwk of list) byKid.set(jwk.kid, await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
    keys = { at: Date.now(), byKid };
  }
  return keys.byKid.get(kid) ?? null;
}

export async function verifyIdToken(token) {
  const clientId = process.env.VITE_GOOGLE_CLIENT_ID ?? "";
  if (!token || !clientId) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
    if (header.alg !== "RS256") return null;
    const key = await googleKey(header.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, Buffer.from(parts[2], "base64url"), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const now = Date.now() / 1000;
    if (claims.aud !== clientId) return null;
    if (claims.iss !== "accounts.google.com" && claims.iss !== "https://accounts.google.com") return null;
    if (!(claims.exp > now - 60)) return null;
    if (!claims.email || claims.email_verified === false) return null;
    return { email: String(claims.email).toLowerCase(), name: claims.name || claims.email };
  } catch {
    return null;
  }
}

export function bearer(request) {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}
