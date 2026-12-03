import { expect, test } from "bun:test";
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
  toggleFlag,
  won,
} from "../src/lib/mines";

const count = (board: ReturnType<typeof emptyBoard>, key: "mine" | "open") =>
  board.flat().filter((cell) => cell[key]).length;

test("first click and its neighbours are never mines", () => {
  for (let i = 0; i < 50; i++) {
    const board = placeMines(8, 8, 10, { row: 0, col: 0 });
    expect(count(board, "mine")).toBe(10);
    expect([board[0]![0]!, board[0]![1]!, board[1]![0]!, board[1]![1]!].some((cell) => cell.mine)).toBe(false);
  }
});

test("revealing a zero flood-fills; a mine loses; opening all safe cells wins", () => {
  const board = emptyBoard(3, 3);
  board[2]![2]!.mine = true;
  board[1]![1]!.adjacent = board[1]![2]!.adjacent = board[2]![1]!.adjacent = 1;
  const opened = reveal(board, 0, 0);
  expect(count(opened, "open")).toBe(8);
  expect(won(opened)).toBe(true);
  expect(lost(reveal(board, 2, 2))).toBe(true);
});

test("flags block reveal and toggle off", () => {
  const flagged = toggleFlag(emptyBoard(2, 2), 0, 0);
  expect(reveal(flagged, 0, 0)).toBe(flagged);
  expect(toggleFlag(flagged, 0, 0)[0]![0]!.flag).toBe(false);
});

test("chording opens the neighbours of a satisfied number", () => {
  const board = emptyBoard(3, 3);
  board[0]![0]!.mine = true;
  for (const [r, c] of [
    [0, 1],
    [1, 0],
    [1, 1],
  ] as const)
    board[r]![c]!.adjacent = 1;
  let next = reveal(board, 1, 1);
  expect(chord(next, 1, 1)).toBe(next); // no flag yet
  next = cycleMark(next, 0, 0, true);
  next = chord(next, 1, 1);
  expect(lost(next)).toBe(false);
  expect(won(next)).toBe(true);
  // A wrong flag makes chording open the mine.
  const wrong = chord(cycleMark(reveal(board, 1, 1), 0, 1, true), 1, 1);
  expect(lost(wrong)).toBe(true);
});

test("right-click cycles flag, question mark and nothing", () => {
  let board = emptyBoard(1, 1);
  board = cycleMark(board, 0, 0, true);
  expect(board[0]![0]).toMatchObject({ flag: true });
  expect(flagCount(board)).toBe(1);
  board = cycleMark(board, 0, 0, true);
  expect(board[0]![0]).toMatchObject({ flag: false, question: true });
  board = cycleMark(board, 0, 0, true);
  expect(board[0]![0]).toMatchObject({ flag: false, question: false });
  expect(cycleMark(cycleMark(board, 0, 0, false), 0, 0, false)[0]![0]).toMatchObject({ flag: false, question: false });
});

test("best times keep the ten fastest; custom fields leave room for the first click", () => {
  expect(addScore([30, 50], 40)).toEqual({ scores: [30, 40, 50], rank: 1 });
  const full = Array.from({ length: 10 }, (_, index) => index + 1);
  expect(addScore(full, 99).rank).toBe(-1);
  expect(addScore(full, 0)).toEqual({ scores: [0, ...full.slice(0, 9)], rank: 0 });
  expect(customMines(8, 8, 10)).toBe(6);
  expect(customMines(4, 4, 90)).toBe(7);
  expect(customMines(4, 4, 1)).toBe(1);
});
