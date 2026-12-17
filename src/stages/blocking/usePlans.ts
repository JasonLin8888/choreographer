import { useMemo, useRef } from "react";
import { transitionCounts, type TimedFormation } from "../../lib/blocking";
import { planTransition, type Plan } from "../../lib/paths";
import type { Project } from "../../lib/types";

// A path plan for every transition, worked out again whenever the formations, dancers or timing change. Each
// transition's plan is kept, so editing one formation only re-plans the transitions into and out of it.
export function usePlans(project: Project, timed: TimedFormation[], planned = true) {
  const cache = useRef(new Map<string, Plan>());
  return useMemo(() => {
    const map = new Map<number, Plan>();
    const ids = project.dancers.map((d) => d.id).join();
    for (let i = 1; i < timed.length; i++) {
      const counts = transitionCounts(project, timed, i);
      const key = JSON.stringify([ids, timed[i - 1].formation.spots, timed[i].formation.spots, Math.round(counts * 100), planned]);
      let plan = cache.current.get(key);
      if (!plan) {
        plan = planTransition(project.dancers, timed[i - 1].formation, timed[i].formation, counts, planned);
        if (cache.current.size > 300) cache.current.clear();
        cache.current.set(key, plan);
      }
      map.set(i, plan);
    }
    return map;
  }, [timed, project.dancers, planned]); // eslint-disable-line react-hooks/exhaustive-deps
}
