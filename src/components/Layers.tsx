import { useEffect, useRef, useState } from "react";
import { LAYER_COLORS, useCurrentLayer } from "../lib/layers";
import { useProject } from "../lib/store";
import type { Layer } from "../lib/types";
import { uid } from "../lib/util";
import { Icon } from "./Icon";

// Picking the layer you're working on (All, or one), and making, renaming, coloring and deleting layers. With no
// layers yet, it's just a small "+ Layer" button, so a dance with one choreography looks as it always did.

export function LayerBar({ compact = false }: { compact?: boolean }) {
  const project = useProject((s) => s.project)!;
  const [current, setCurrent] = useCurrentLayer();
  const [managing, setManaging] = useState(false);
  const layers = project.layers ?? [];
  const add = () => {
    const layer: Layer = { id: uid("y_"), name: layers.length ? `Layer ${layers.length + 1}` : "Layer 1", color: LAYER_COLORS[layers.length % LAYER_COLORS.length] };
    useProject.getState().commit((p) => ({ ...p, layers: [...(p.layers ?? []), layer] }));
    setCurrent(layer.id);
    setManaging(true);
  };
  if (!layers.length) {
    return (
      <button className="btn btn-sm btn-ghost layer-add" data-tour="layers" onClick={add} title="Several choreographies at once on the same music (e.g. a hip-hop group in front, floor work, a smooth group behind): each gets its own takes, clips, notes and demo tracks">
        <Icon name="layers" size={14} /> {compact ? "Layer" : "Add a layer"}
      </button>
    );
  }
  return (
    <span className="layer-bar" data-tour="layers">
      <Icon name="layers" size={14} />
      <div className="seg" role="group" aria-label="Layer">
        <button aria-pressed={current === null} onClick={() => setCurrent(null)} title="Everything, from every layer">All</button>
        {layers.map((l) => (
          <button key={l.id} aria-pressed={current === l.id} onClick={() => setCurrent(l.id)} style={{ "--layer": l.color } as React.CSSProperties} className="layer-pick">
            <span className="layer-dot" />{l.name}
          </button>
        ))}
      </div>
      <button className="icon-btn" title="Edit layers" aria-label="Edit layers" onClick={() => setManaging(!managing)}><Icon name="pencil" size={13} /></button>
      {managing && <LayerManager onAdd={add} onClose={() => setManaging(false)} />}
    </span>
  );
}

function LayerManager({ onAdd, onClose }: { onAdd: () => void; onClose: () => void }) {
  const project = useProject((s) => s.project)!;
  const { commit } = useProject.getState();
  const [, setCurrent] = useCurrentLayer();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => !panel.current?.contains(e.target as Node) && !(e.target as Element).closest?.(".layer-bar") && onClose();
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [onClose]);
  const change = (id: string, fields: Partial<Layer>) => commit((p) => ({ ...p, layers: (p.layers ?? []).map((l) => (l.id === id ? { ...l, ...fields } : l)) }));
  const remove = (id: string) => {
    // Its takes, clips, notes and tracks stay; they're just not in a layer anymore.
    const strip = <T extends { layerId?: string }>(x: T): T => (x.layerId === id ? { ...x, layerId: undefined } : x);
    commit((p) => ({
      ...p,
      layers: (p.layers ?? []).filter((l) => l.id !== id),
      takes: p.takes.map(strip),
      notes: p.notes.map(strip),
      videoClips: p.videoClips?.map(strip),
      demos: p.demos?.map((d) => ({ ...d, trackLayers: d.trackLayers?.map((t) => (t === id ? null : t)) })),
    }));
    setCurrent(null);
  };
  return (
    <div className="layer-manager" ref={panel} role="dialog" aria-label="Layers">
      <p className="muted small">Each layer is a choreography running at the same time as the others. Takes, clips and notes you make go in the layer you've picked; "All" shows everything.</p>
      {(project.layers ?? []).map((l) => (
        <div key={l.id} className="layer-row">
          <input type="color" value={l.color} aria-label="Color" onChange={(e) => change(l.id, { color: e.target.value })} />
          <input className="layer-name" defaultValue={l.name} key={l.name} aria-label="Layer name" onBlur={(e) => e.target.value.trim() && change(l.id, { name: e.target.value.trim() })} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
          {(project.groups?.length ?? 0) > 0 && (
            <select value={l.groupId ?? ""} aria-label="Dancers in this layer" title="The group of dancers who do this layer: its notes are for them" onChange={(e) => change(l.id, { groupId: e.target.value || undefined })}>
              <option value="">Any dancers</option>
              {project.groups!.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
            </select>
          )}
          <button className="icon-btn" title="Delete layer (its takes, clips and notes stay)" aria-label="Delete layer" onClick={() => remove(l.id)}><Icon name="trash" size={13} /></button>
        </div>
      ))}
      <button className="btn btn-sm" onClick={onAdd}><Icon name="plus" size={13} /> New layer</button>
    </div>
  );
}

export function LayerTag({ layer }: { layer: Layer | undefined }) {
  if (!layer) return null;
  return <span className="layer-tag" style={{ "--layer": layer.color } as React.CSSProperties}>{layer.name}</span>;
}
