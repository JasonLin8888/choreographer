import { useEffect, useState } from "react";
import { useProject } from "./store";
import type { Layer, Project } from "./types";

// Layers: several choreographies at the same time on the same music (a hip-hop group in front, floor work, a smooth
// group behind). The layer you're working on is remembered per dance in this browser and shared by Record, Notes
// and Demo: new takes, clips and notes go in it, and the lists show it (and what's for everyone). With no layers,
// nothing changes anywhere.

export const LAYER_COLORS = ["#7c8cff", "#ff8a65", "#4dd0a1", "#f06292", "#ffd54f", "#64b5f6", "#ba68c8", "#a1887f"];

const key = (danceId: string) => `groovy-layer-${danceId}`;

// The layer being worked on: an id, or null for all of them.
export function useCurrentLayer(): [string | null, (id: string | null) => void] {
  const project = useProject((s) => s.project);
  const id = project?.id ?? "";
  const [current, setCurrent] = useState<string | null>(() => (id ? localStorage.getItem(key(id)) : null));
  useEffect(() => setCurrent(id ? localStorage.getItem(key(id)) : null), [id]);
  useEffect(() => {
    const on = () => setCurrent(id ? localStorage.getItem(key(id)) : null);
    window.addEventListener("groovy-layer", on);
    return () => window.removeEventListener("groovy-layer", on);
  }, [id]);
  const set = (layerId: string | null) => {
    if (!id) return;
    if (layerId) localStorage.setItem(key(id), layerId);
    else localStorage.removeItem(key(id));
    setCurrent(layerId);
    window.dispatchEvent(new Event("groovy-layer"));
  };
  const known = current && project?.layers?.some((l) => l.id === current) ? current : null;
  return [known, set];
}

export const layersOf = (p: Pick<Project, "layers">) => p.layers ?? [];
export const layerById = (p: Pick<Project, "layers">, id: string | null | undefined): Layer | undefined => (id ? p.layers?.find((l) => l.id === id) : undefined);

// Shown when working on a layer: what's in it, and what isn't in any layer (for everyone).
export const inLayer = (layerId: string | null, thing: { layerId?: string }) => !layerId || !thing.layerId || thing.layerId === layerId;
