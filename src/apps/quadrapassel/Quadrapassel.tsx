// Quadrapassel: falling blocks on a 14 × 20 field with a preview of the next one, levels that get faster, pause, and
// the best scores. Rules and points are in lib/blocks.ts.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { cellsOf, COLORS, delay, fall, HEIGHT, landing, shift, start, WIDTH, type State } from "../../lib/blocks";
import { useOS } from "../../os/store";
import { Pause, Play } from "../../os/symbolic";
import { HeaderButton, MainMenu, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot, Range } from "../../shell/chrome";
import type { AppProps } from "../registry";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Game",
    shortcuts: [
      ["←", "Move left"],
      ["→", "Move right"],
      ["↑", "Rotate"],
      ["↓", "Move down"],
      ["Space", "Drop"],
      ["P", "Pause"],
      ["Ctrl+N", "New game"],
    ],
  },
];
const LISTED = 5;

/** One block, with the light edge the "tango" theme gives it. */
const Block = ({ x, y, kind, ghost }: { x: number; y: number; kind: number; ghost?: boolean }) => (
  <g transform={`translate(${x} ${y})`} opacity={ghost ? 0.18 : 1}>
    <rect x="0.03" y="0.03" width="0.94" height="0.94" rx="0.12" fill={COLORS[kind]} />
    <rect
      x="0.12"
      y="0.12"
      width="0.76"
      height="0.76"
      rx="0.08"
      fill="none"
      stroke="#fff"
      strokeOpacity="0.35"
      strokeWidth="0.07"
    />
  </g>
);

export default function Quadrapassel({ windowId }: AppProps) {
  const [startLevel, setStartLevel] = useState(1);
  const [state, setState] = useState<State | null>(null);
  const [paused, setPaused] = useState(false);
  const scores = useOS((os) => os.settings.quadrapasselScores);
  const root = useRef<HTMLDivElement>(null);
  const running = !!state && !state.over && !paused;
  const level = state?.level ?? 1;

  const begin = () => {
    setState(start(startLevel));
    setPaused(false);
    root.current?.focus();
  };
  const settle = (next: State) => {
    setState(next);
    if (!next.over || !next.score) return;
    const { settings, setSetting } = useOS.getState();
    setSetting("quadrapasselScores", [...settings.quadrapasselScores, next.score].sort((a, b) => b - a).slice(0, 10));
  };
  const tick = useEffectEvent(() => state && settle(fall(state, startLevel)));
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => tick(), delay(level));
    return () => clearInterval(timer);
  }, [running, level]);

  function onKeyDown(event: React.KeyboardEvent) {
    const key = event.key;
    if (event.ctrlKey && key.toLowerCase() === "n") begin();
    else if (key.toLowerCase() === "p" && state && !state.over) setPaused(!paused);
    else if (!running) return;
    else if (key === "ArrowLeft") setState(shift(state, -1));
    else if (key === "ArrowRight") setState(shift(state, 1));
    else if (key === "ArrowUp") setState(shift(state, 0, 1));
    else if (key === "ArrowDown") settle(fall(state, startLevel));
    else if (key === " ") settle(fall({ ...state, piece: landing(state) }, startLevel));
    else return;
    event.preventDefault();
  }

  const next = state && cellsOf({ kind: state.next, x: 0, y: 0, turns: 0 });
  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="relative flex h-full gap-4 p-4 outline-none">
      <HeaderSlot windowId={windowId}>
        <button className="btn btn-flat" onClick={begin}>
          New
        </button>
        {state && !state.over && (
          <HeaderButton label={paused ? "Resume" : "Pause"} onClick={() => setPaused(!paused)}>
            {paused ? <Play /> : <Pause />}
          </HeaderButton>
        )}
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="quadrapassel" shortcuts={SHORTCUTS} />
      <div className="relative grid min-w-0 flex-1 place-items-center">
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          role="img"
          aria-label="Playing field"
          className="max-h-full max-w-full rounded-lg bg-[#16161a]"
          style={{ aspectRatio: `${WIDTH} / ${HEIGHT}`, height: "100%" }}
        >
          {state?.field.map(
            (kind, index) =>
              kind !== null && <Block key={index} x={index % WIDTH} y={Math.floor(index / WIDTH)} kind={kind} />,
          )}
          {running &&
            [landing(state), state.piece].flatMap((piece, layer) =>
              cellsOf(piece).map(([x, y]) => (
                <Block key={`${layer}-${x}-${y}`} x={x} y={y} kind={piece.kind} ghost={!layer} />
              )),
            )}
        </svg>
        {!running && (
          <p className="pointer-events-none absolute text-3xl font-bold text-white drop-shadow">
            {paused ? "Paused" : ""}
          </p>
        )}
      </div>
      <aside className="flex w-40 shrink-0 flex-col gap-4 text-sm">
        <div className="grid h-28 place-items-center rounded-lg bg-[#16161a]" aria-label="Next shape">
          {next && !paused && (
            <svg viewBox="-0.5 -0.5 5 3" className="w-28">
              {next.map(([x, y]) => (
                <Block key={`${x}-${y}`} x={x} y={y} kind={state.next} />
              ))}
            </svg>
          )}
        </div>
        <dl className="grid gap-1 text-center [&>dd]:mb-2 [&>dd]:text-2xl [&>dd]:font-bold [&>dt]:text-fg-dim">
          <dt>Score</dt>
          <dd>{state?.score ?? 0}</dd>
          <dt>Lines</dt>
          <dd>{state?.lines ?? 0}</dd>
          <dt>Level</dt>
          <dd>{level}</dd>
        </dl>
        {scores.length > 0 && (
          <section>
            <h3 className="mb-1 font-bold">Best Scores</h3>
            <ol className="list-inside list-decimal text-fg-dim">
              {scores.slice(0, LISTED).map((points, index) => (
                <li key={index}>{points}</li>
              ))}
            </ol>
          </section>
        )}
      </aside>
      {(!state || state.over) && (
        <Dialog
          title={state ? "Game Over" : "Quadrapassel"}
          body={
            state ? `You scored ${state.score} points with ${state.lines} lines.` : "Fit the falling blocks together."
          }
          cancelLabel="Close"
          onCancel={() => useOS.getState().closeWindow(windowId)}
          actions={[{ label: state ? "Play Again" : "Play", style: "accent", run: begin }]}
        >
          <label className="flex items-center gap-3 text-sm">
            Starting level
            <Range
              label="Starting level"
              min={1}
              max={20}
              value={startLevel}
              onChange={setStartLevel}
              className="flex-1"
            />
            <b className="w-6 text-right">{startLevel}</b>
          </label>
        </Dialog>
      )}
    </div>
  );
}
