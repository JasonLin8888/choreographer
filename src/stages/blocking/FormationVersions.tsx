import { useState } from "react";
import { Icon } from "../../components/Icon";
import type { HistoryEntry } from "../../lib/changes";
import { useHistory } from "../../lib/localHistory";
import { stageSizeOf } from "../../lib/blocking";
import { useProject } from "../../lib/store";
import type { Dancer, Formation, Project } from "../../lib/types";
import { relativeDate } from "../../lib/util";

// Earlier versions of a formation, from the dance's history (shared, or kept in this browser): each entry that changed it saved the formation
// as it was before. Bringing one back is an ordinary edit (it can be undone, and shows in the history too).

export interface FormationVersion {
  entry: HistoryEntry;
  formation: Formation;
  what: string; // what that entry did to it, e.g. "moved Amy Chen in “V”"
}

export function formationVersions(history: HistoryEntry[], id: string): FormationVersion[] {
  const out: FormationVersion[] = [];
  for (const entry of history) {
    const json = entry.before?.[id];
    if (!json) continue;
    const what = entry.changes.filter((c) => c.ids.includes(id)).map((c) => c.text).join(", ");
    out.push({ entry, formation: JSON.parse(json) as Formation, what });
  }
  return out;
}

// Put a formation back as it was (adding it again if it was deleted since).
export function restoreFormation(p: Project, old: Formation): Project {
  const exists = p.formations.some((f) => f.id === old.id);
  return { ...p, formations: exists ? p.formations.map((f) => (f.id === old.id ? old : f)) : [...p.formations, old] };
}

// A small floor plan of a formation: the stage, and each dancer as a dot in their color.
export function FormationThumb({ formation, dancers }: { formation: Formation; dancers: Dancer[] }) {
  const { halfWidth: HALF_WIDTH, depth: DEPTH } = stageSizeOf(useProject((s) => s.project?.stageSize));
  const color = (id: string) => formation.spots[id]?.color ?? dancers.find((d) => d.id === id)?.color ?? "#999";
  return (
    <svg className="formation-thumb" viewBox={`${-HALF_WIDTH - 0.5} -0.5 ${2 * HALF_WIDTH + 1} ${DEPTH + 1}`} aria-hidden>
      <rect x={-HALF_WIDTH} y={0} width={2 * HALF_WIDTH} height={DEPTH} rx={0.4} className="formation-thumb-floor" />
      {Object.entries(formation.spots)
        .filter(([, s]) => Math.abs(s.x) <= HALF_WIDTH + 0.01)
        .map(([id, s]) => <circle key={id} cx={s.x} cy={DEPTH - s.y} r={0.55} fill={color(id)} />)}
    </svg>
  );
}

export function FormationVersions({ formation, canRestore }: { formation: Formation; canRestore: boolean }) {
  const history = useHistory();
  const dancers = useProject((s) => s.project?.dancers ?? []);
  const [open, setOpen] = useState(false);
  const versions = formationVersions(history, formation.id);
  if (!versions.length) return null;

  return (
    <section className="panel-section formation-versions">
      <button className="link small" aria-expanded={open} onClick={() => setOpen(!open)}>
        <Icon name="history" size={14} /> {open ? "Hide" : "See"} earlier versions ({versions.length})
      </button>
      {open && (
        <ol>
          <li className="version current">
            <FormationThumb formation={formation} dancers={dancers} />
            <div className="small">
              <strong>Now</strong>
            </div>
          </li>
          {versions.map((v) => (
            <li key={v.entry.id} className="version">
              <FormationThumb formation={v.formation} dancers={dancers} />
              <div className="small">
                <div><span className="muted">Before</span> {v.entry.by.name} <span className="muted">{relativeDate(v.entry.at)}</span></div>
                <div className="muted">{v.what.replace(/ in “[^”]*”$/, "")}</div>
                {canRestore && (
                  <button className="btn btn-sm" onClick={() => useProject.getState().commit((p) => restoreFormation(p, v.formation))} title="Put the formation back as it was before this change">
                    Restore
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
