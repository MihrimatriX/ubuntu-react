// GNOME Sudoku: pick a difficulty, fill the grid by mouse or keyboard (arrows, 1–9, Delete; Shift or right-click
// for notes), with undo/redo, a hint and a timer. Repeated digits turn red, like the app's "Show Warnings".
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { conflicts, generate, isSolved, PEERS, type Board, type Difficulty } from "../../lib/sudoku";
import { Pause, Play, RotateCcw, RotateCw } from "../../os/symbolic";
import { HeaderButton, MainMenu, StatusPage, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";

type Move = { board: Board; notes: number[][] };
type Game = Move & { puzzle: Board; solution: Board; past: Move[]; future: Move[] };

const LEVELS: Record<Difficulty, string> = { easy: "Easy", medium: "Medium", hard: "Hard" };
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Game",
    shortcuts: [
      ["1", "Enter a digit (1–9)"],
      ["Shift+1", "Toggle a note"],
      ["Delete", "Clear the cell"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+H", "Hint"],
      ["Ctrl+N", "New puzzle"],
    ],
  },
];
const ARROWS: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

export default function Sudoku({ windowId }: AppProps) {
  const [game, setGame] = useState<Game | null>(null);
  const [cell, setCell] = useState(40);
  const [seconds, setSeconds] = useState(0);
  const [paused, setPaused] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const playing = game !== null;
  const solved = !!game && isSolved(game.board);

  useEffect(() => {
    if (!playing || paused || solved) return;
    const timer = setInterval(() => setSeconds((current) => current + 1), 1000);
    return () => clearInterval(timer);
  }, [playing, paused, solved]);
  useEffect(() => root.current?.focus(), [playing]);

  const start = (difficulty: Difficulty) => {
    const { puzzle, solution } = generate(difficulty);
    setGame({ puzzle, solution, board: [...puzzle], notes: puzzle.map(() => []), past: [], future: [] });
    setSeconds(0);
    setPaused(false);
  };

  /** Applies a change to the board/notes as one undoable step. */
  const play = (change: (move: Move) => Move) =>
    setGame((current) => {
      if (!current || paused) return current;
      const { board, notes } = current;
      return { ...current, ...change({ board, notes }), past: [...current.past, { board, notes }], future: [] };
    });
  const step = (from: "past" | "future", to: "past" | "future") =>
    setGame((current) => {
      const move = current?.[from].at(-1);
      if (!current || !move) return current;
      const { board, notes } = current;
      return { ...current, ...move, [from]: current[from].slice(0, -1), [to]: [...current[to], { board, notes }] };
    });
  const undo = () => step("past", "future");
  const redo = () => step("future", "past");

  const enter = (digit: number, at = cell) => {
    if (!game || game.puzzle[at]) return;
    play(({ board, notes }) => ({
      board: board.with(at, board[at] === digit ? 0 : digit),
      // A placed digit also clears itself from the notes it rules out.
      notes: notes.map((list, i) => (i === at ? [] : PEERS[at]!.includes(i) ? list.filter((n) => n !== digit) : list)),
    }));
  };
  const note = (digit: number) => {
    if (!game || game.board[cell]) return;
    play(({ board, notes }) => {
      const list = notes[cell]!;
      return {
        board,
        notes: notes.with(cell, list.includes(digit) ? list.filter((n) => n !== digit) : [...list, digit]),
      };
    });
  };
  const hint = () => {
    if (!game) return;
    const open = game.board.flatMap((digit, i) => (digit === game.solution[i] ? [] : [i]));
    const target = open.includes(cell) ? cell : open[Math.floor(Math.random() * open.length)];
    if (target === undefined) return;
    setCell(target);
    if (game.board[target] !== game.solution[target]) enter(game.solution[target]!, target);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!game) return;
    const digit = Number(event.code.match(/^(?:Digit|Numpad)([1-9])$/)?.[1]);
    const arrow = ARROWS[event.key];
    if (event.ctrlKey) {
      const key = event.key.toLowerCase();
      if (key === "z") (event.shiftKey ? redo : undo)();
      else if (key === "h") hint();
      else if (key === "n") setGame(null);
      else return;
    } else if (arrow) {
      const [row, column] = [Math.floor(cell / 9) + arrow[0], (cell % 9) + arrow[1]];
      if (row >= 0 && row < 9 && column >= 0 && column < 9) setCell(row * 9 + column);
    } else if (digit) (event.shiftKey ? note : enter)(digit);
    else if (/^(Delete|Backspace)$/.test(event.key) && game.board[cell]) enter(game.board[cell]!);
    else return;
    event.preventDefault();
  };

  const bad = game ? conflicts(game.board) : new Set<number>();
  return (
    <div ref={root} tabIndex={-1} className="relative h-full outline-none" onKeyDown={onKeyDown}>
      {game && (
        <>
          <HeaderSlot windowId={windowId}>
            <HeaderButton label="Undo" disabled={!game.past.length} onClick={undo}>
              <RotateCcw />
            </HeaderButton>
            <HeaderButton label="Redo" disabled={!game.future.length} onClick={redo}>
              <RotateCw />
            </HeaderButton>
          </HeaderSlot>
          <HeaderSlot windowId={windowId} side="end">
            <span className="px-2 text-sm tabular-nums" role="timer">
              {clock(seconds)}
            </span>
            <HeaderButton label={paused ? "Resume" : "Pause"} onClick={() => setPaused(!paused)}>
              {paused ? <Play /> : <Pause />}
            </HeaderButton>
          </HeaderSlot>
        </>
      )}
      <MainMenu
        windowId={windowId}
        appId="sudoku"
        items={[
          { label: "New Puzzle", shortcut: "Ctrl+N", disabled: !game, action: () => setGame(null) },
          { label: "Hint", shortcut: "Ctrl+H", disabled: !game || solved, action: hint },
          {
            label: "Clear Board",
            disabled: !game?.past.length,
            action: () => play(() => ({ board: [...game!.puzzle], notes: game!.puzzle.map(() => []) })),
          },
        ]}
        shortcuts={SHORTCUTS}
      />
      {!game ? (
        <div className="grid h-full place-content-center gap-3 text-center">
          <h2 className="mb-3 text-2xl font-bold">Select Difficulty</h2>
          {(Object.keys(LEVELS) as Difficulty[]).map((level, index) => (
            <button
              key={level}
              autoFocus={index === 0}
              className="btn !h-12 w-64 !rounded-full font-bold"
              onClick={() => start(level)}
            >
              {LEVELS[level]}
            </button>
          ))}
        </div>
      ) : paused ? (
        <StatusPage icon={<Pause />} title="Paused" />
      ) : (
        <div className="flex h-full items-center justify-center gap-6 p-5">
          <div
            role="grid"
            aria-label="Sudoku"
            className="grid aspect-square h-full max-h-[min(100%,640px)] grid-cols-9 border-2 border-fg bg-view"
          >
            {game.board.map((digit, i) => {
              const [row, column] = [Math.floor(i / 9), i % 9];
              const related = i !== cell && PEERS[cell]!.includes(i);
              const same = digit > 0 && digit === game.board[cell];
              return (
                <button
                  key={i}
                  role="gridcell"
                  tabIndex={-1}
                  aria-label={`Row ${row + 1}, column ${column + 1}, ${digit || "empty"}`}
                  aria-selected={i === cell}
                  className={`relative grid min-h-0 place-items-center border-line text-xl ${column < 8 ? (column % 3 === 2 ? "border-r-2 !border-r-fg" : "border-r") : ""} ${row < 8 ? (row % 3 === 2 ? "border-b-2 !border-b-fg" : "border-b") : ""} ${i === cell ? "bg-accent/35" : same ? "bg-accent/20" : related ? "bg-hover" : ""} ${bad.has(i) ? "text-[#c7162b]" : ""} ${game.puzzle[i] ? "font-bold" : "text-accent"}`}
                  onClick={() => {
                    setCell(i);
                    root.current?.focus();
                  }}
                >
                  {digit || (
                    <span className="absolute inset-0.5 grid grid-cols-3 text-[9px] leading-none text-fg-dim">
                      {Array.from({ length: 9 }, (_, n) => (
                        <span key={n} className="grid place-items-center">
                          {game.notes[i]!.includes(n + 1) ? n + 1 : ""}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <div className="grid w-40 shrink-0 grid-cols-3 gap-2" aria-label="Digits">
            {Array.from({ length: 9 }, (_, index) => index + 1).map((digit) => (
              <button
                key={digit}
                aria-label={`Digit ${digit}`}
                title="Right-click for a note"
                disabled={game.board.filter((other) => other === digit).length >= 9}
                className="btn !h-12 text-lg font-bold"
                onClick={() => enter(digit)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  note(digit);
                }}
              >
                {digit}
              </button>
            ))}
            <button
              className="btn col-span-3"
              disabled={!game.board[cell] || !!game.puzzle[cell]}
              onClick={() => enter(game.board[cell]!)}
            >
              Clear
            </button>
          </div>
        </div>
      )}
      {solved && (
        <Dialog
          title="Puzzle Solved!"
          body={`Well done, you completed the puzzle in ${clock(seconds)}.`}
          cancelLabel="Close"
          onCancel={() => setGame(null)}
          actions={[{ label: "Play Again", style: "accent", run: () => setGame(null) }]}
        />
      )}
    </div>
  );
}
