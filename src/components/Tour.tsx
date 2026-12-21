import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { placeBubble, useTour, type TourId, type TourStep } from "../lib/tour";
import { tours } from "../tours";
import { Icon } from "./Icon";

// The tutorial's pop-up: a box with an arrow pointing at what it explains, "Step 2 of 6", Back / Next (or "Got it" on
// the last one), and an × that ends the tutorial. The thing it points at gets a gold ring. Follows the target when the
// page scrolls or resizes.

export function TourBubble() {
  const active = useTour((s) => s.active);
  const { go, finish, close } = useTour.getState();
  const bubble = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number; side: string; arrow: number; ring: DOMRect } | null>(null);
  const step = active ? active.steps[active.index] : null;

  // Before a step shows: run its setup (open a panel), then bring its target into view.
  useEffect(() => {
    if (!step) return;
    step.before?.();
    setPlace(null);
    const t = window.setTimeout(() => document.querySelector(step.target)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }), 60);
    return () => window.clearTimeout(t);
  }, [step]);

  // Keep the pop-up next to its target every frame (the page may scroll, a panel may open).
  useLayoutEffect(() => {
    if (!step) return;
    let frame = 0;
    let missing = 0;
    const loop = () => {
      const target = document.querySelector(step.target);
      const box = bubble.current;
      if (target && box) {
        const rect = target.getBoundingClientRect();
        const p = placeBubble(rect, { width: box.offsetWidth, height: box.offsetHeight }, step.side ?? "bottom");
        setPlace((old) => (old && old.left === p.left && old.top === p.top && old.side === p.side && old.ring.x === rect.x && old.ring.y === rect.y && old.ring.width === rect.width ? old : { ...p, ring: rect }));
        missing = 0;
      } else if (!target && ++missing > 45) {
        // The target went away (or never came): move on rather than point at nothing.
        const a = useTour.getState().active;
        if (a) {
          if (a.index + 1 < a.steps.length) go(a.index + 1);
          else finish();
        }
        return;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [step, go, finish]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, close]);

  if (!active || !step) return null;
  const last = active.index === active.steps.length - 1;
  return createPortal(
    <>
      {place && <div className="tour-ring" style={{ left: place.ring.left - 4, top: place.ring.top - 4, width: place.ring.width + 8, height: place.ring.height + 8 }} />}
      <div
        ref={bubble}
        className={`tour-bubble side-${place?.side ?? "bottom"}`}
        role="dialog"
        aria-label={step.title}
        style={{ left: place?.left ?? -9999, top: place?.top ?? -9999, "--arrow": `${place?.arrow ?? 20}px` } as React.CSSProperties}
      >
        <button className="tour-x" aria-label="End the tutorial" title="End the tutorial (Esc). Restart it any time with the ? at the top." onClick={close}><Icon name="x" size={14} /></button>
        <div className="tour-count">Step {active.index + 1} of {active.steps.length}</div>
        <h4>{step.title}</h4>
        <p>{step.body}</p>
        <div className="tour-foot">
          {active.index > 0 && <button className="btn btn-sm btn-ghost" onClick={() => go(active.index - 1)}>Back</button>}
          <span className="grow" />
          <button className="btn btn-sm btn-primary" autoFocus onClick={() => (last ? finish() : go(active.index + 1))}>{last ? "Got it" : "Next"}</button>
        </div>
      </div>
    </>,
    document.body,
  );
}

// Steps that can show right now: their target is on the page, or they open what they point at.
const available = (steps: TourStep[]) => steps.filter((s) => s.before || document.querySelector(s.target));

export function startTour(id: TourId) {
  const steps = available(tours[id] ?? []);
  if (steps.length) useTour.getState().start(id, steps);
}

// A page's tour starts by itself the first time the page is opened, once it has had a moment to draw.
export function useAutoTour(id: TourId | null) {
  useEffect(() => {
    if (!id) return;
    const t = window.setTimeout(() => {
      const { seen, off, active } = useTour.getState();
      if (!off && !seen[id] && !active && !document.querySelector(".modal-backdrop")) startTour(id);
    }, 900);
    return () => {
      window.clearTimeout(t);
      // Leaving the page puts its tour away (it shows again next time, since it wasn't finished).
      if (id && useTour.getState().active?.id === id) useTour.setState({ active: null });
    };
  }, [id]);
}

// The ? in the header: play this page's tips again, or restart the whole tutorial.
export function TourButton({ id }: { id: TourId }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !wrap.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div className="tour-menu-wrap" ref={wrap}>
      <button className="icon-btn" data-tour="help" title="Tips and tutorial" aria-label="Tips and tutorial" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="help" /></button>
      {open && (
        <div className="tour-menu" role="menu">
          <button role="menuitem" onClick={() => { setOpen(false); startTour(id); }}>Show this page's tips</button>
          <button role="menuitem" onClick={() => { setOpen(false); useTour.getState().restart(); startTour(id); }}>Restart the tutorial</button>
          <p className="muted small">Restarting shows each page's tips again the first time you open it. Hover over an <Icon name="info" size={12} /> for what a control does.</p>
        </div>
      )}
    </div>
  );
}
