import { useEffect, useState } from "react";
import Home from "./screens/Home";
import ProjectScreen from "./screens/ProjectScreen";
import { TourBubble } from "./components/Tour";
import type { StageId } from "./lib/types";

// Two screens, chosen by the address: #/ is home, #/p/<project id>/<stage> is a project open at a stage.
export type Route = { name: "home" } | { name: "project"; id: string; stage?: StageId };

function parse(hash: string): Route {
  const [, kind, id, stage] = hash.replace(/^#/, "").split("/");
  if (kind === "p" && id) return { name: "project", id, stage: (stage as StageId) || undefined };
  return { name: "home" };
}

export function go(route: Route) {
  window.location.hash = route.name === "home" ? "/" : `/p/${route.id}${route.stage ? `/${route.stage}` : ""}`;
}

export default function App() {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const onHash = () => setRoute(parse(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return (
    <>
      {route.name === "project" ? <ProjectScreen key={route.id} id={route.id} stage={route.stage} /> : <Home />}
      <TourBubble />
    </>
  );
}
