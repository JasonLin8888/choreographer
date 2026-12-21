import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placeBubble } from "../lib/tour";
import { Icon } from "./Icon";

// A small ⓘ next to a control: hover over it (or tap or focus it) to read what the control does, in a box with an arrow
// pointing back at the icon, like the tutorial's pop-ups.
export function Info({ children, side = "top", label = "What's this?" }: { children: ReactNode; side?: "top" | "bottom" | "left" | "right"; label?: string }) {
  const icon = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const [place, setPlace] = useState<{ left: number; top: number; side: string; arrow: number } | null>(null);
  const open = hover || pinned;

  useLayoutEffect(() => {
    if (!open || !icon.current || !box.current) return setPlace(null);
    setPlace(placeBubble(icon.current.getBoundingClientRect(), { width: box.current.offsetWidth, height: box.current.offsetHeight }, side, 8));
  }, [open, side]);

  useLayoutEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => e.target !== icon.current && !icon.current?.contains(e.target as Node) && setPinned(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPinned(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", onKey);
    };
  }, [pinned]);

  return (
    <>
      <button
        ref={icon}
        type="button"
        className="info-icon"
        aria-label={label}
        aria-expanded={open}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        onClick={(e) => {
          e.stopPropagation();
          setPinned(!pinned);
        }}
      >
        <Icon name="info" size={14} />
      </button>
      {open &&
        createPortal(
          <div ref={box} role="tooltip" className={`info-bubble side-${place?.side ?? side}`} style={{ left: place?.left ?? -9999, top: place?.top ?? -9999, "--arrow": `${place?.arrow ?? 20}px` } as React.CSSProperties}>
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
