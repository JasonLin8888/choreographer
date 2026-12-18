import { useEffect, useState } from "react";
import { useSync } from "./cloud";
import { useGoogle } from "./google/auth";
import { useProject } from "./store";

// Which dancer in the cast "I" am, in a shared dance: the choreographer matches people to dancers in the Share screen;
// someone who came in by the link (or wasn't matched) can say who they are, remembered in this browser.

const key = (danceId: string) => `groovy-me-${danceId}`;

export function useMyDancer(): [string | null, (id: string | null) => void] {
  const project = useProject((s) => s.project);
  const email = useGoogle((s) => s.session?.user.email.toLowerCase() ?? "");
  const matched = useSync((s) => (email ? s.people[email]?.dancerId : undefined));
  const id = project?.id ?? "";
  const [picked, setPicked] = useState<string | null>(() => (id ? localStorage.getItem(key(id)) : null));
  useEffect(() => setPicked(id ? localStorage.getItem(key(id)) : null), [id]);
  const set = (dancerId: string | null) => {
    if (!id) return;
    if (dancerId) localStorage.setItem(key(id), dancerId);
    else localStorage.removeItem(key(id));
    setPicked(dancerId);
    window.dispatchEvent(new Event("groovy-me"));
  };
  // Other places on the page that use this hear about a change.
  useEffect(() => {
    const on = () => setPicked(id ? localStorage.getItem(key(id)) : null);
    window.addEventListener("groovy-me", on);
    return () => window.removeEventListener("groovy-me", on);
  }, [id]);
  const known = (d: string | null | undefined) => (d && project?.dancers.some((x) => x.id === d) ? d : null);
  if (!project?.share) return [null, set];
  return [known(matched) ?? known(picked), set];
}
