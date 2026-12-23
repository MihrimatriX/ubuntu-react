// GNOME Mines 40: a size picker (8 × 8, 16 × 16, 30 × 16, Custom), then the minefield with a side panel
// (flags left, clock, Start Over, Pause). Left-click opens, right-click cycles flag / question mark, clicking
// a satisfied number opens its neighbours, and the arrow keys with Space and F play from the keyboard.
// The first click is always safe; best times are kept per field size and shown under Scores.
import { useEffect, useRef, useState } from "react";
import { Timer, Flag, Pause, Play } from "../../os/symbolic";
import {
  addScore,
  chord,
  customMines,
  cycleMark,
  emptyBoard,
  flagCount,
  lost,
  placeMines,
  reveal,
  won,
  type Board,
} from "../../lib/mines";
import { useOS } from "../../os/store";
import { Dialog } from "../../shell/chrome";
import { MainMenu, type ShortcutGroup } from "../../shell/adw";
import type { AppProps } from "../registry";

type Size = { rows: number; cols: number; mines: number };
const PRESETS: Size[] = [
  { rows: 8, cols: 8, mines: 10 },
  { rows: 16, cols: 16, mines: 40 },
  { rows: 16, cols: 30, mines: 99 },
];
export const scoreKey = ({ rows, cols, mines }: Size) => `${cols}×${rows}×${mines}`;
const NUMBER_COLORS = ["", "#1c71d8", "#26a269", "#c01c28", "#613583", "#a51d2d", "#0d7377", "#000", "#77767b"];

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Game",
    shortcuts: [
      ["Ctrl+N", "New game"],
      ["Ctrl+R", "Start over"],
      ["P", "Pause"],
    ],
  },
  {
    title: "Minefield",
    shortcuts: [
      ["←→↑↓", "Move"],
      ["Space", "Reveal"],
      ["F", "Flag"],
    ],
  },
];

const clock = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

export default function Mines({ windowId }: AppProps) {
  const [size, setSize] = useState<Size | null>(null);
  const [customizing, setCustomizing] = useState(false);
  const [scoresOpen, setScoresOpen] = useState(false);
  const questions = useOS((state) => state.settings.minesQuestions);

  return (
    <div className="relative flex h-full flex-col bg-window">
      <MainMenu
        windowId={windowId}
        appId="mines"
        shortcuts={SHORTCUTS}
        items={[
          { label: "New Game", shortcut: "Ctrl+N", action: () => setSize(null) },
          "separator",
          { label: "Scores", action: () => setScoresOpen(true) },
          {
            label: "Use Question Flags",
            checked: questions,
            action: () => useOS.getState().setSetting("minesQuestions", !questions),
          },
        ]}
      />
      {size ? (
        <Game key={scoreKey(size)} size={size} onChangeSize={() => setSize(null)} />
      ) : (
        <SizePicker onPick={setSize} onCustom={() => setCustomizing(true)} />
      )}
      {customizing && (
        <CustomDialog
          onCancel={() => setCustomizing(false)}
          onPlay={(custom) => {
            setCustomizing(false);
            setSize(custom);
          }}
        />
      )}
      {scoresOpen && <Scores onClose={() => setScoresOpen(false)} />}
    </div>
  );
}

function SizePicker({ onPick, onCustom }: { onPick: (size: Size) => void; onCustom: () => void }) {
  const tile = "btn !h-auto aspect-square w-full flex-col !rounded-xl text-base";
  return (
    <div className="grid flex-1 place-items-center p-6">
      <div className="grid w-full max-w-md grid-cols-2 gap-4">
        {PRESETS.map((preset, index) => (
          <button key={scoreKey(preset)} autoFocus={index === 0} className={tile} onClick={() => onPick(preset)}>
            <span className="text-2xl font-bold">
              {preset.cols} × {preset.rows}
            </span>
            <span className="text-sm text-fg-dim">{preset.mines} mines</span>
          </button>
        ))}
        <button className={tile} onClick={onCustom}>
          <span className="text-2xl font-bold">?</span>
          <span className="text-sm text-fg-dim">Custom</span>
        </button>
      </div>
    </div>
  );
}

function Game({ size, onChangeSize }: { size: Size; onChangeSize: () => void }) {
  const { rows, cols, mines } = size;
  const questions = useOS((state) => state.settings.minesQuestions);
  const [board, setBoard] = useState<Board>(() => emptyBoard(rows, cols));
  const [placed, setPlaced] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [runningSince, setRunningSince] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const [exploded, setExploded] = useState<[number, number] | null>(null);
  const [cursor, setCursor] = useState<[number, number]>([0, 0]);
  const [highScore, setHighScore] = useState<{ rank: number; seconds: number } | null>(null);
  const [, tick] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const isLost = lost(board);
  const isWon = placed && !isLost && won(board);
  const over = isLost || isWon;
  const seconds = Math.floor((elapsed + (runningSince ? Date.now() - runningSince : 0)) / 1000);

  useEffect(() => {
    field.current?.focus();
  }, []);
  useEffect(() => {
    if (!runningSince) return;
    const interval = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(interval);
  }, [runningSince]);

  /** Stops the clock and, on a win, flags every mine and records the time. */
  useEffect(() => {
    if (!over || !runningSince) return;
    const total = elapsed + Date.now() - runningSince;
    setElapsed(total);
    setRunningSince(null);
    if (!isWon) return;
    setBoard((current) => current.map((cells) => cells.map((cell) => (cell.mine ? { ...cell, flag: true } : cell))));
    const { settings, setSetting } = useOS.getState();
    const key = scoreKey(size);
    const result = addScore(settings.minesScores[key] ?? [], Math.floor(total / 1000));
    setSetting("minesScores", { ...settings.minesScores, [key]: result.scores });
    if (result.rank >= 0) setHighScore({ rank: result.rank, seconds: Math.floor(total / 1000) });
  }, [over, runningSince, elapsed, isWon, size]);

  const startOver = () => {
    setBoard(emptyBoard(rows, cols));
    setPlaced(false);
    setElapsed(0);
    setRunningSince(null);
    setPaused(false);
    setExploded(null);
    setHighScore(null);
    field.current?.focus();
  };
  const togglePause = () => {
    if (over || !placed) return;
    if (paused) setRunningSince(Date.now());
    else {
      setElapsed((current) => current + Date.now() - (runningSince ?? Date.now()));
      setRunningSince(null);
    }
    setPaused(!paused);
    if (paused) requestAnimationFrame(() => field.current?.focus());
  };

  function open(row: number, col: number) {
    if (over || paused) return;
    const cell = board[row]![col]!;
    let next: Board;
    if (!placed) {
      next = reveal(placeMines(rows, cols, mines, { row, col }), row, col);
      setPlaced(true);
      setRunningSince(Date.now());
    } else next = cell.open ? chord(board, row, col) : reveal(board, row, col);
    if (lost(next) && !lost(board)) {
      const boom = cell.open
        ? next
            .flatMap((cells, r) => cells.map((other, c) => [r, c, other] as const))
            .find(([r, c, other]) => other.mine && other.open && !board[r]![c]!.open)
        : ([row, col] as const);
      if (boom) setExploded([boom[0], boom[1]]);
    }
    setBoard(next);
  }
  const mark = (row: number, col: number) => {
    if (!over && !paused && placed) setBoard(cycleMark(board, row, col, questions));
  };

  function onKeyDown(event: React.KeyboardEvent) {
    const [row, col] = cursor;
    const move = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[event.key];
    if (move)
      setCursor([Math.min(rows - 1, Math.max(0, row + move[0]!)), Math.min(cols - 1, Math.max(0, col + move[1]!))]);
    else if (event.key === " " || event.key === "Enter") open(row, col);
    else if (event.key.toLowerCase() === "f") mark(row, col);
    else if (event.ctrlKey && event.key.toLowerCase() === "r") startOver();
    else if (event.ctrlKey && event.key.toLowerCase() === "n") onChangeSize();
    else if (event.key.toLowerCase() === "p" || event.key === "Pause") togglePause();
    else return;
    event.preventDefault();
  }

  return (
    <div className="flex min-h-0 flex-1 gap-4 p-4" onKeyDown={onKeyDown}>
      <div className="relative grid min-h-0 min-w-0 flex-1 place-items-center" style={{ containerType: "size" }}>
        <div
          ref={field}
          tabIndex={0}
          role="grid"
          aria-label="Minefield"
          aria-rowcount={rows}
          aria-colcount={cols}
          className={`grid gap-px rounded-md bg-line p-px outline-none text-[clamp(9px,2.6cqmin,20px)] ${paused ? "invisible" : ""}`}
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            width: `min(100cqw, 100cqh * ${cols / rows})`,
          }}
        >
          {board.map((cells, row) =>
            cells.map((cell, col) => {
              const focused = cursor[0] === row && cursor[1] === col;
              const boom = exploded?.[0] === row && exploded[1] === col;
              const wrongFlag = isLost && cell.flag && !cell.mine;
              const label = cell.open
                ? cell.mine
                  ? "mine"
                  : String(cell.adjacent)
                : cell.flag
                  ? "flagged"
                  : cell.question
                    ? "question mark"
                    : "hidden";
              return (
                <button
                  key={`${row}-${col}`}
                  role="gridcell"
                  tabIndex={-1}
                  aria-label={label}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setCursor([row, col]);
                    open(row, col);
                    field.current?.focus();
                  }}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    setCursor([row, col]);
                    mark(row, col);
                  }}
                  className={`grid aspect-square place-items-center font-bold ${
                    boom
                      ? "bg-[#e01b24]"
                      : cell.open
                        ? "bg-view"
                        : "bg-[#d0cfcc] hover:bg-[#deddda] dark:bg-[#5e5c64] dark:hover:bg-[#77767b]"
                  } ${focused ? "outline outline-2 -outline-offset-2 outline-accent" : ""}`}
                  style={{ color: NUMBER_COLORS[cell.adjacent] }}
                >
                  {cell.open ? (
                    cell.mine ? (
                      <span aria-hidden>💣</span>
                    ) : (
                      cell.adjacent || ""
                    )
                  ) : wrongFlag ? (
                    <span aria-hidden className="text-[#c01c28]">
                      ✕
                    </span>
                  ) : cell.flag ? (
                    <Flag className="size-[55%] text-[#c01c28]" />
                  ) : cell.question ? (
                    <span className="text-fg">?</span>
                  ) : (
                    ""
                  )}
                </button>
              );
            }),
          )}
        </div>
        {paused && (
          <button
            autoFocus
            aria-label="Resume"
            className="absolute inset-0 grid place-items-center text-3xl font-bold outline-none"
            onClick={() => {
              togglePause();
              field.current?.focus();
            }}
          >
            Paused
          </button>
        )}
      </div>

      <aside className="flex w-40 shrink-0 flex-col items-center justify-center gap-4 text-lg">
        <span className="flex items-center gap-2 tabular-nums" title="Flags placed / mines">
          <Flag className="size-5 text-[#c01c28]" />
          {flagCount(board)}/{mines}
        </span>
        <span className="flex items-center gap-2 tabular-nums" title="Time">
          <Timer className="size-5" />
          {clock(seconds)}
        </span>
        {over ? (
          <>
            <p className="text-center text-sm font-bold">{isWon ? "You win!" : "Boom! Better luck next time."}</p>
            <button className="btn btn-accent w-full" onClick={startOver}>
              Play Again
            </button>
            <button className="btn w-full" onClick={onChangeSize}>
              Change Difficulty
            </button>
          </>
        ) : (
          <>
            <button className="btn w-full" onClick={startOver} disabled={!placed}>
              Start Over
            </button>
            <button className="btn w-full gap-2" onClick={togglePause} disabled={!placed}>
              {paused ? <Play className="size-4" /> : <Pause className="size-4" />}
              {paused ? "Resume" : "Pause"}
            </button>
          </>
        )}
      </aside>

      {highScore && (
        <Dialog
          title="Congratulations!"
          body={
            highScore.rank === 0
              ? `A new best time: ${clock(highScore.seconds)}.`
              : `Your time of ${clock(highScore.seconds)} is #${highScore.rank + 1} on the ${cols} × ${rows} leaderboard.`
          }
          onCancel={() => setHighScore(null)}
          cancelLabel="Close"
          actions={[{ label: "Play Again", style: "accent", run: startOver }]}
        />
      )}
    </div>
  );
}

function CustomDialog({ onCancel, onPlay }: { onCancel: () => void; onPlay: (size: Size) => void }) {
  const [cols, setCols] = useState(20);
  const [rows, setRows] = useState(12);
  const [percent, setPercent] = useState(10);
  const field = (label: string, value: number, set: (value: number) => void, min: number, max: number) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        value={value}
        onChange={(event) => set(Math.min(max, Math.max(min, Number(event.target.value) || min)))}
        className="field w-24 text-right"
      />
    </label>
  );
  return (
    <Dialog
      title="Custom Size"
      body={`${customMines(rows, cols, percent)} mines`}
      onCancel={onCancel}
      actions={[
        {
          label: "Play Game",
          style: "accent",
          run: () => onPlay({ rows, cols, mines: customMines(rows, cols, percent) }),
        },
      ]}
    >
      <div className="flex flex-col gap-3">
        {field("Width", cols, setCols, 4, 48)}
        {field("Height", rows, setRows, 4, 32)}
        {field("Percent mines", percent, setPercent, 1, 50)}
      </div>
    </Dialog>
  );
}

function Scores({ onClose }: { onClose: () => void }) {
  const scores = useOS((state) => state.settings.minesScores);
  const keys = [...PRESETS.map(scoreKey), ...Object.keys(scores).filter((key) => !PRESETS.map(scoreKey).includes(key))];
  const [key, setKey] = useState(keys[0]!);
  const list = scores[key] ?? [];
  const label = (k: string) => {
    const [cols, rows, mines] = k.split("×");
    return `${cols} × ${rows}, ${mines} mines`;
  };
  return (
    <Dialog title="Best Times" onCancel={onClose} actions={[]} cancelLabel="Close">
      <select aria-label="Size" value={key} onChange={(event) => setKey(event.target.value)} className="field w-full">
        {keys.map((k) => (
          <option key={k} value={k}>
            {label(k)}
          </option>
        ))}
      </select>
      <ol className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-view text-sm">
        {list.length ? (
          list.map((time, index) => (
            <li key={index} className="flex justify-between px-3 py-2 tabular-nums">
              <span className="text-fg-dim">{index + 1}</span>
              <span>{clock(time)}</span>
            </li>
          ))
        ) : (
          <li className="px-3 py-6 text-center text-fg-dim">No games won yet</li>
        )}
      </ol>
    </Dialog>
  );
}
