import { useEffect, useRef, useState } from "react";
import { engine } from "../../lib/audio/engine";

// The playhead for the parts of Blocking that only change at certain moments (which formation is on, the side panel):
// while the music plays it updates only when `keyOf` gives a new answer, not every frame. Pausing, seeking and speed
// changes always update it. The stage and the formation bar follow the playhead every frame on their own.
export function useSteppedPlayhead(keyOf: (time: number) => string) {
  const key = useRef(keyOf);
  key.current = keyOf;
  const [state, setState] = useState(() => ({ position: engine.position(), playing: engine.playing }));
  useEffect(() => {
    let frame = 0;
    let last = key.current(engine.position());
    const loop = () => {
      const position = engine.position();
      const k = key.current(position);
      if (k !== last) {
        last = k;
        setState({ position, playing: engine.playing });
      }
      if (engine.playing) frame = requestAnimationFrame(loop);
    };
    const unsubscribe = engine.subscribe(() => {
      cancelAnimationFrame(frame);
      const position = engine.position();
      last = key.current(position);
      setState({ position, playing: engine.playing });
      if (engine.playing) frame = requestAnimationFrame(loop);
    });
    if (engine.playing) frame = requestAnimationFrame(loop);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
    };
  }, []);
  return state;
}
