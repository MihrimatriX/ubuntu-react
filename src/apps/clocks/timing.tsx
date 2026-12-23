// Stopwatch (laps with their split times) and Timer (presets, a custom duration, and a list of running
// timers you can pause, reset, name and remove). Both read their state from model.ts, so they keep going
// while another section is shown.
import { useState } from "react";
import { Pause, Play, Refresh, X } from "../../os/symbolic";
import { Dialog } from "../../shell/chrome";
import {
  formatCountdown,
  formatStopwatch,
  stopwatch,
  timers,
  useStopwatch,
  useTimers,
  type RunningTimer,
} from "./model";
import { Spin, useNow, type PageProps } from "./widgets";

const pill = "btn !h-10 min-w-28 !rounded-full px-6 font-bold";

export function Stopwatch() {
  const now = useNow(100);
  const state = useStopwatch();
  const total = stopwatch.total(state, now);
  const laps = state.laps.map((lap, index) => ({
    n: index + 1,
    total: lap,
    split: lap - (state.laps[index - 1] ?? 0),
  }));

  return (
    <div className="mx-auto flex max-w-[600px] flex-col items-center gap-8 p-6 pt-14">
      <span role="timer" className="text-7xl font-light tabular-nums">
        {formatStopwatch(total)}
      </span>
      <div className="flex gap-3">
        <button className={`${pill} ${state.running ? "" : "btn-accent"}`} onClick={stopwatch.toggle}>
          {state.running ? "Pause" : total ? "Resume" : "Start"}
        </button>
        {total > 0 && (
          <button className={`${pill} ${state.running ? "" : "btn-danger"}`} onClick={stopwatch.lapOrClear}>
            {state.running ? "Lap" : "Clear"}
          </button>
        )}
      </div>
      {laps.length > 0 && (
        <ol
          aria-label="Laps"
          className="w-full divide-y divide-line overflow-hidden rounded-xl border border-line bg-view"
        >
          {laps.reverse().map((lap) => (
            <li key={lap.n} className="grid grid-cols-3 items-center px-4 py-3 text-sm tabular-nums">
              <span className="font-bold">#{lap.n}</span>
              <span className="text-center text-fg-dim">+{formatStopwatch(lap.split)}</span>
              <span className="text-right">{formatStopwatch(lap.total)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const PRESETS: [label: string, minutes: number][] = [
  ["1 m", 1],
  ["2 m", 2],
  ["3 m", 3],
  ["5 m", 5],
  ["30 m", 30],
  ["1 h", 60],
];

/** Presets plus a custom HH:MM:SS; on the empty page it is inline, otherwise in the "+" dialog. */
function TimerSetup({ onStart, inline }: { onStart: (ms: number) => void; inline?: boolean }) {
  const [custom, setCustom] = useState({ h: 0, m: 5, s: 0 });
  const customMs = ((custom.h * 60 + custom.m) * 60 + custom.s) * 1000;
  return (
    <div className="flex flex-col items-center gap-6">
      <div className="grid grid-cols-3 gap-3">
        {PRESETS.map(([label, minutes]) => (
          <button
            key={label}
            className="btn !h-14 w-24 !rounded-full text-base font-bold"
            onClick={() => onStart(minutes * 60_000)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1">
        <Spin label="Hours" value={custom.h} min={0} max={99} onChange={(h) => setCustom({ ...custom, h })} />
        <span className="text-4xl font-light">:</span>
        <Spin label="Minutes" value={custom.m} min={0} max={59} onChange={(m) => setCustom({ ...custom, m })} />
        <span className="text-4xl font-light">:</span>
        <Spin label="Seconds" value={custom.s} min={0} max={59} onChange={(s) => setCustom({ ...custom, s })} />
      </div>
      {inline && (
        <button className={`${pill} btn-accent`} disabled={!customMs} onClick={() => onStart(customMs)}>
          Start
        </button>
      )}
      {!inline && (
        <button className="btn !h-10 !rounded-full px-6" disabled={!customMs} onClick={() => onStart(customMs)}>
          Start Custom Timer
        </button>
      )}
    </div>
  );
}

export function Timers({ adding, setAdding }: PageProps) {
  const list = useTimers((state) => state.timers);
  const start = (ms: number) => {
    timers.add(ms);
    setAdding(false);
  };
  return (
    <>
      {list.length ? (
        <ul aria-label="Timers" className="mx-auto flex max-w-[600px] flex-col gap-3 p-6">
          {list.map((timer) => (
            <TimerRow key={timer.id} timer={timer} />
          ))}
        </ul>
      ) : (
        <div className="p-6 pt-12">
          <h2 className="mb-6 text-center text-lg font-bold">Select a Duration</h2>
          <TimerSetup inline onStart={start} />
        </div>
      )}
      {adding && (
        <Dialog title="New Timer" onCancel={() => setAdding(false)} actions={[]} cancelLabel="Cancel">
          <TimerSetup onStart={start} />
        </Dialog>
      )}
    </>
  );
}

function TimerRow({ timer }: { timer: RunningTimer }) {
  const now = useNow(200);
  const left = timer.endsAt ? Math.max(timer.endsAt - now, 0) : timer.left;
  const running = timer.endsAt !== null;
  const done = !running && left === 0;
  const progress = timer.total ? 1 - left / timer.total : 0;
  const [name, setName] = useState(timer.name);

  return (
    <li className="rounded-xl border border-line bg-view p-4">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <div role="timer" className={`text-4xl font-light tabular-nums ${done ? "text-accent" : ""}`}>
            {formatCountdown(left)}
          </div>
          <input
            aria-label="Timer title"
            placeholder="Title…"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onBlur={() =>
              useTimers.setState(({ timers: all }) => ({
                timers: all.map((other) => (other.id === timer.id ? { ...other, name } : other)),
              }))
            }
            className="mt-1 w-full bg-transparent text-sm text-fg-dim outline-none placeholder:text-fg-dim/70"
          />
        </div>
        <button
          aria-label="Delete"
          title="Delete"
          className="btn btn-flat rounded-full !p-2"
          onClick={() => timers.remove(timer.id)}
        >
          <X className="size-4" />
        </button>
        <button
          aria-label="Reset"
          title="Reset"
          className="btn rounded-full !p-2.5"
          disabled={left === timer.total && !running}
          onClick={() => timers.reset(timer.id)}
        >
          <Refresh className="size-4" />
        </button>
        <button
          aria-label={running ? "Pause" : done ? "Restart" : "Start"}
          title={running ? "Pause" : "Start"}
          className={`btn rounded-full !p-2.5 ${running ? "" : "btn-accent"}`}
          onClick={() => (done ? (timers.reset(timer.id), timers.toggle(timer.id)) : timers.toggle(timer.id))}
        >
          {running ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-hover">
        <div className="h-full rounded-full bg-accent" style={{ width: `${progress * 100}%` }} />
      </div>
    </li>
  );
}
