// Inline rename input shared by Desktop and Files: selects the name without extension, Enter/blur commits, Esc cancels.
import { useEffect, useRef } from "react";
import { basename, dirname } from "../os/fs";
import { renamePath } from "../os/launch";

export function RenameField({
  path,
  onDone,
  className = "",
}: {
  path: string;
  /** Called with the new path, or without one when the name stays. */
  onDone: (renamed?: string) => void;
  className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const name = basename(path);
  useEffect(() => {
    const dot = name.lastIndexOf(".");
    ref.current?.focus();
    ref.current?.setSelectionRange(0, dot > 0 ? dot : name.length);
  }, [name]);
  const finished = useRef(false); // Enter commits, and the blur that follows must not do it again
  const commit = () => {
    if (finished.current) return;
    finished.current = true;
    const next = ref.current?.value ?? name;
    if (renamePath(path, next)) onDone(`${dirname(path) === "/" ? "" : dirname(path)}/${next.trim()}`);
    else onDone();
  };
  return (
    <input
      ref={ref}
      defaultValue={name}
      aria-label="New name"
      onBlur={commit}
      onPointerDown={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") commit();
        if (e.key === "Escape") {
          finished.current = true;
          onDone();
        }
      }}
      className={`w-full rounded bg-view px-1 text-center text-sm text-fg outline-2 outline-accent ${className}`}
    />
  );
}
