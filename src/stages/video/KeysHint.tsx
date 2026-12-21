import { useEffect, useRef } from "react";

// A small "Keys" button that lists a screen's keyboard shortcuts, so ones no button shows can still be found.

export type KeyHelp = { keys: string[]; what: string };

export function KeysHint({ keys }: { keys: KeyHelp[] }) {
  const box = useRef<HTMLDetailsElement>(null);
  // Clicking anywhere else closes it.
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (box.current?.open && !box.current.contains(e.target as Node)) box.current.open = false;
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, []);
  return (
    <details ref={box} className="keys-hint">
      <summary title="Keyboard shortcuts" aria-label="Keyboard shortcuts">Keys</summary>
      <div className="keys-hint-pop" role="note">
        <strong className="small">Keyboard shortcuts</strong>
        <dl>
          {keys.map((k) => (
            <div key={k.what}>
              <dt>{k.keys.map((key, i) => <span key={key}>{i > 0 && " "}<kbd>{key}</kbd></span>)}</dt>
              <dd>{k.what}</dd>
            </div>
          ))}
        </dl>
      </div>
    </details>
  );
}
