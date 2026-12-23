// GNOME Mahjongg on its Turtle map: click two free tiles with the same picture to take them. The title shows the time
// and how many pairs are open; undo, redo, a hint and pausing are in the header bar. Best times are kept.
import { useEffect, useRef, useState } from "react";
import { addScore } from "../../lib/mines";
import { dealTiles, isFree, matches, openPairs, type Tile } from "../../lib/mahjongg";
import { useOS } from "../../os/store";
import { Pause, Play } from "../../os/symbolic";
import { Redo, Undo } from "../../os/symbolic-apps";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { Face, faceName } from "./faces";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Game",
    shortcuts: [
      ["Ctrl+N", "New game"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+H", "Hint"],
      ["P", "Pause"],
    ],
  },
];
// The board in tile faces: 15 columns and 8 rows, plus the room its layers need. Faces are 60 × 80, 7 px thick.
const [W, H, DEPTH] = [60, 80, 7];
const VIEW = `-34 -40 ${15 * W + 50} ${8 * H + 56}`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Tiles further right and in front of others are drawn later; higher layers cover lower ones. */
const inDrawingOrder = (tiles: Tile[]) => tiles.toSorted((a, b) => a.z - b.z || b.x - a.x || a.y - b.y);

type Game = { all: Tile[]; taken: [number, number][]; undone: [number, number][] };
const newGame = (): Game => ({ all: dealTiles(), taken: [], undone: [] });

export default function Mahjongg({ windowId }: AppProps) {
  const [game, setGame] = useState(newGame);
  const [picked, setPicked] = useState<number | null>(null);
  const [hinted, setHinted] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const [scores, setScores] = useState(false);
  const best = useOS((state) => state.settings.mahjonggScores);
  const root = useRef<HTMLDivElement>(null);
  const gone = new Set(game.taken.flat());
  const tiles = game.all.filter((tile) => !gone.has(tile.id));
  const pairs = openPairs(tiles);
  const won = !tiles.length;
  const stuck = !won && !pairs.length;

  useEffect(() => root.current?.focus(), []);
  useEffect(() => {
    useOS.getState().patchWindow(windowId, { title: `Moves Left: ${pairs.length}` });
  }, [windowId, pairs.length]);
  useEffect(() => {
    if (paused || won || stuck || !game.taken.length) return;
    const timer = setInterval(() => setSeconds((current) => current + 1), 1000);
    return () => clearInterval(timer);
  }, [paused, won, stuck, game.taken.length]);

  const restart = (next = newGame()) => {
    setGame(next);
    setPicked(null);
    setHinted([]);
    setSeconds(0);
    setPaused(false);
  };
  const click = (tile: Tile) => {
    setHinted([]);
    if (!isFree(tile, tiles)) return;
    const other = tiles.find(({ id }) => id === picked);
    if (!other || other === tile) return setPicked(other ? null : tile.id);
    if (!matches(tile.face, other.face)) return setPicked(tile.id);
    setPicked(null);
    setGame({ ...game, taken: [...game.taken, [other.id, tile.id]], undone: [] });
    if (tiles.length > 2) return;
    useOS.getState().setSetting("mahjonggScores", addScore(best, Math.max(1, seconds)).scores);
  };
  const undo = () => {
    const last = game.taken.at(-1);
    if (last) setGame({ ...game, taken: game.taken.slice(0, -1), undone: [...game.undone, last] });
  };
  const redo = () => {
    const last = game.undone.at(-1);
    if (last) setGame({ ...game, taken: [...game.taken, last], undone: game.undone.slice(0, -1) });
  };
  const hint = () => {
    const pair = pairs[Math.floor(Math.random() * pairs.length)];
    setPicked(null);
    setHinted(pair ? pair.map(({ id }) => id) : []);
    // As in the original, looking has its price.
    if (pair) setSeconds((current) => current + 30);
  };

  function onKeyDown(event: React.KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (event.ctrlKey && key === "n") restart();
    else if (event.ctrlKey && key === "z") (event.shiftKey ? redo : undo)();
    else if (event.ctrlKey && key === "h") hint();
    else if (key === "p" && !event.ctrlKey) setPaused(!paused);
    else return;
    event.preventDefault();
  }

  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="relative h-full bg-[#2d3a55] outline-none">
      <HeaderSlot windowId={windowId}>
        <button className="btn btn-flat" onClick={() => restart()}>
          New
        </button>
        <HeaderButton label="Undo" disabled={!game.taken.length || paused} onClick={undo}>
          <Undo />
        </HeaderButton>
        <HeaderButton label="Redo" disabled={!game.undone.length || paused} onClick={redo}>
          <Redo />
        </HeaderButton>
        <button className="btn btn-flat" disabled={paused || !pairs.length} onClick={hint}>
          Hint
        </button>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <span role="timer" className="px-2 text-sm tabular-nums">
          {clock(seconds)}
        </span>
        <HeaderButton label={paused ? "Resume" : "Pause"} onClick={() => setPaused(!paused)}>
          {paused ? <Play /> : <Pause />}
        </HeaderButton>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="mahjongg"
        shortcuts={SHORTCUTS}
        items={[
          { label: "New Game", shortcut: "Ctrl+N", action: () => restart() },
          {
            label: "Restart Game",
            disabled: !game.taken.length,
            action: () => restart({ all: game.all, taken: [], undone: [] }),
          },
          "separator",
          { label: "Scores", action: () => setScores(true) },
        ]}
      />
      {paused ? (
        <div className="h-full text-white [&_h2]:text-white">
          <StatusPage icon={<Pause className="text-white/40" />} title="Game Paused" />
        </div>
      ) : (
        <svg viewBox={VIEW} className="size-full">
          {inDrawingOrder(tiles).map((tile) => {
            const chosen = tile.id === picked || hinted.includes(tile.id);
            const [x, y] = [tile.x * W + tile.z * DEPTH, tile.y * H - tile.z * DEPTH];
            return (
              <g
                key={tile.id}
                role="button"
                aria-label={faceName(tile.face)}
                data-tile={tile.id}
                transform={`translate(${x} ${y})`}
                className="cursor-pointer"
                onClick={() => click(tile)}
              >
                <path
                  d={`M4 0 -${DEPTH - 4} ${DEPTH}V${H + DEPTH - 4}q0 4 4 4H${W - DEPTH}L${W} ${H - 4}z`}
                  fill="#a98a57"
                  stroke="#6d5630"
                  strokeWidth="0.7"
                />
                <rect width={W} height={H} rx="5" fill={chosen ? "#ffd98a" : "#fbf7ea"} stroke="#8f7c55" />
                <Face face={tile.face} />
              </g>
            );
          })}
        </svg>
      )}
      {(won || stuck) && (
        <Dialog
          title={won ? "Congratulations!" : "No Moves Left"}
          body={
            won
              ? `You cleared the board in ${clock(seconds)}.`
              : "Each puzzle has at least one solution. You can undo your moves and try to find it."
          }
          cancelLabel={won ? "Close" : "Undo"}
          onCancel={() => {
            if (won) return useOS.getState().closeWindow(windowId);
            undo();
            toast(windowId, "Last move undone");
          }}
          actions={[{ label: "New Game", style: "accent", run: () => restart() }]}
        />
      )}
      {scores && (
        <Dialog title="Scores" onCancel={() => setScores(false)} actions={[]}>
          <ol className="list-inside list-decimal text-center text-sm">
            {best.map((time, index) => (
              <li key={index}>{clock(time)}</li>
            ))}
            {!best.length && <p className="text-fg-dim">No games finished yet</p>}
          </ol>
        </Dialog>
      )}
    </div>
  );
}
