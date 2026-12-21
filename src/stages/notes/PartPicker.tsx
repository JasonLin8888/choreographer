import { groupColor } from "../../lib/parts";
import "./parts.css";
import type { Part, Project } from "../../lib/types";

// Who a note is for: Everyone (the default), groups, or chosen dancers. Chips keep the note's text box focused (they
// act on mouse down), so picking a part doesn't save the note on the way.
export function PartPicker({ cast, value, onChange }: { cast: Pick<Project, "dancers" | "groups">; value: Part | null; onChange: (part: Part | null) => void }) {
  if (!cast.dancers.length) return null;
  const groups = (cast.groups ?? []).filter((g) => g.name.trim());
  const toggle = (kind: "groupIds" | "dancerIds", id: string) => {
    const part = value ?? { groupIds: [], dancerIds: [] };
    const list = part[kind].includes(id) ? part[kind].filter((x) => x !== id) : [...part[kind], id];
    const next = { ...part, [kind]: list };
    onChange(next.groupIds.length || next.dancerIds.length ? next : null);
  };
  const chip = (on: boolean, label: string, color: string, act: () => void, key: string) => (
    <button key={key} type="button" className={`part-chip${on ? " is-on" : ""}`} style={{ "--part": color } as React.CSSProperties} aria-pressed={on} onMouseDown={(e) => { e.preventDefault(); act(); }} onClick={(e) => e.stopPropagation()}>
      {label}
    </button>
  );
  return (
    <div className="part-picker" role="group" aria-label="Who does this" onClick={(e) => e.stopPropagation()}>
      <span className="seg-label">For</span>
      {chip(!value, "Everyone", "#f2b84b", () => onChange(null), "everyone")}
      {groups.map((g) => chip(Boolean(value?.groupIds.includes(g.id)), g.name, groupColor(cast, g.id), () => toggle("groupIds", g.id), g.id))}
      {cast.dancers.map((d) => chip(Boolean(value?.dancerIds.includes(d.id)), d.name.trim() || "?", d.color, () => toggle("dancerIds", d.id), d.id))}
    </div>
  );
}
