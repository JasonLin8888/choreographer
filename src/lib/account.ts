import { isConfigured, useGoogle } from "./google/auth";
import type { Project } from "./types";

// Dances belong to a Google account: making one needs a sign-in, and a browser only lists and opens the dances of the
// account signed in there (several people can use the same computer). Without Google sign-in set up (development
// without the settings), everything works without an account, as before.

export const accountsOn = () => isConfigured();

export const myEmail = () => useGoogle.getState().session?.user.email.toLowerCase() ?? null;

// Wait until the page has asked the sign-in server whether someone is signed in.
export function signInChecked(): Promise<void> {
  if (useGoogle.getState().checked) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useGoogle.subscribe((s) => {
      if (!s.checked) return;
      stop();
      resolve();
    });
  });
}

// Whose dance this is, for this browser's list: dances others shared aren't "mine"; a dance made before accounts (no
// owner yet) goes to the first account that signs in here.
export function ownedBy(project: Project, email: string | null) {
  if (project.share && project.share.role !== "owner") return false;
  return !project.ownerEmail || project.ownerEmail === email;
}
