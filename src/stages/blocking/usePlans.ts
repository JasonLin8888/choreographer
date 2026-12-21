import { useMemo, useRef } from "react";
import { parkedAt, stageSizeOf, transitionCounts, type TimedFormation } from "../../lib/blocking";
import { planTransition, type Plan } from "../../lib/paths";
import type { Project } from "../../lib/types";

// A path plan for every transition, worked out again whenever the formations, dancers, timing or stage size change.
// Each transition's plan is kept, so editing one formation only re-plans the transitions into and out of it.
export function usePlans(project: Project, timed: TimedFormation[], planned = true) {
  const cache = useRef(new Map<string, Plan>());
  const size = stageSizeOf(project.stageSize);
  const { halfWidth, depth } = size;
  return useMemo(() => {
    const map = new Map<number, Plan>();
    const ids = project.dancers.map((d) => d.id).join();
    for (let i = 1; i < timed.length; i++) {
      const counts = transitionCounts(project, timed, i);
      const key = JSON.stringify([ids, timed[i - 1].formation.spots, timed[i].formation.spots, Math.round(counts * 100), planned, halfWidth, depth]);
      let plan = cache.current.get(key);
      if (!plan) {
        plan = planTransition(project.dancers, timed[i - 1].formation, timed[i].formation, counts, planned, halfWidth);
        // Dancers walking on start from where they were waiting in the wings, and those walking off end there.
        project.dancers.forEach((d, k) => {
          const leg = plan!.legs.get(d.id);
          if (!leg || !(leg.enters || leg.exits)) return;
          const parked = parkedAt(k, project.dancers.length, size);
          plan!.legs.set(d.id, { ...leg, ...(leg.enters ? { from: parked } : { to: parked }) });
        });
        if (cache.current.size > 300) cache.current.clear();
        cache.current.set(key, plan);
      }
      map.set(i, plan);
    }
    return map;
  }, [timed, project.dancers, planned, halfWidth, depth]); // eslint-disable-line react-hooks/exhaustive-deps
}
