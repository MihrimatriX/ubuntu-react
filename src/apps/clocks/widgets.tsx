// Small pieces the Clocks pages share.
import { useEffect, useState } from "react";
import { Minus, Plus } from "../../os/symbolic";

/** What every page gets from the window: whether its "+" dialog is open. */
export type PageProps = { adding: boolean; setAdding: (adding: boolean) => void };

/** Re-renders every `ms` milliseconds and returns the current time. */
export function useNow(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(interval);
  }, [ms]);
  return now;
}

/** GtkSpinButton in its vertical layout (alarm hours/minutes, custom timer durations). */
export function Spin({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const step = (delta: number) => onChange(value + delta > max ? min : value + delta < min ? max : value + delta);
  return (
    <div className="flex flex-col items-center gap-1">
      <button aria-label={`Increase ${label}`} className="btn btn-flat w-16" onClick={() => step(1)}>
        <Plus className="size-4" />
      </button>
      <input
        aria-label={label}
        inputMode="numeric"
        value={String(value).padStart(2, "0")}
        onChange={(event) => {
          const next = Number(event.target.value.replace(/\D/g, "").slice(-2));
          if (next >= min && next <= max) onChange(next);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            step(event.key === "ArrowUp" ? 1 : -1);
          }
        }}
        className="field h-16 w-20 text-center text-4xl font-light tabular-nums"
      />
      <button aria-label={`Decrease ${label}`} className="btn btn-flat w-16" onClick={() => step(-1)}>
        <Minus className="size-4" />
      </button>
    </div>
  );
}
