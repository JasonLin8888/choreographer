import { useGoogle } from "./google/auth";

// The name shown on notes. There are no accounts yet, so it's kept in this browser. When projects become shareable,
// co-choreographers' notes will carry their own names.

const KEY = "choreographer-author";

export function getAuthor() {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function setAuthor(name: string) {
  try {
    localStorage.setItem(KEY, name);
  } catch {
    // storage unavailable; the name just won't be remembered
  }
}

// Who's writing a note: in a shared dance, the Google account's name (so everyone sees who wrote it); otherwise the
// name typed in this browser.
export function authorFor(shared: boolean) {
  const user = useGoogle.getState().session?.user;
  return shared && user ? user.name : getAuthor().trim() || "Choreographer";
}

// A steady color for each name, for the little avatar circle.
export function authorHue(name: string) {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return Math.abs(hash) % 360;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
