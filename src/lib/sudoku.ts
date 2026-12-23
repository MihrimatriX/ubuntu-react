// Sudoku logic, pure: a board is 81 cells in row order, 0 = empty. Puzzles come from a random full grid with cells
// removed while the solution stays unique, so every puzzle can be solved without guessing between two answers.

export type Board = number[];
export type Difficulty = "easy" | "medium" | "hard";

/** Clues left on the board; fewer clues need longer chains of deduction. */
const CLUES: Record<Difficulty, number> = { easy: 40, medium: 32, hard: 26 };

const DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

/** The other cells in a cell's row, column and box, precomputed. */
export const PEERS: number[][] = Array.from({ length: 81 }, (_, cell) => {
  const [row, column] = [Math.floor(cell / 9), cell % 9];
  return Array.from({ length: 81 }, (_, other) => other).filter((other) => {
    if (other === cell) return false;
    const [r, c] = [Math.floor(other / 9), other % 9];
    const sameBox = Math.floor(r / 3) === Math.floor(row / 3) && Math.floor(c / 3) === Math.floor(column / 3);
    return r === row || c === column || sameBox;
  });
});

export const candidates = (board: Board, cell: number) => {
  const used = new Set(PEERS[cell]!.map((peer) => board[peer]));
  return DIGITS.filter((digit) => !used.has(digit));
};

/** Filled cells that repeat a digit in their row, column or box. */
export const conflicts = (board: Board) =>
  new Set(board.flatMap((digit, cell) => (digit && PEERS[cell]!.some((peer) => board[peer] === digit) ? [cell] : [])));

export const isSolved = (board: Board) => board.every(Boolean) && conflicts(board).size === 0;

function shuffled<T>(list: T[], random: () => number): T[] {
  const next = [...list];
  for (let i = next.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j]!, next[i]!];
  }
  return next;
}

/** Fills `board` in place by backtracking on the most constrained cell; stops after `limit` solutions. */
function search(board: Board, limit: number, order: (digits: number[]) => number[], found: Board[]): boolean {
  let best = -1;
  let options: number[] = [];
  for (let cell = 0; cell < 81; cell++) {
    if (board[cell]) continue;
    const free = candidates(board, cell);
    if (best === -1 || free.length < options.length) [best, options] = [cell, free];
    if (options.length <= 1) break;
  }
  if (best === -1) return found.push([...board]) >= limit;
  for (const digit of order(options)) {
    board[best] = digit;
    if (search(board, limit, order, found)) return true;
  }
  board[best] = 0;
  return false;
}

/** Up to `limit` solutions of `board`. */
export function solve(board: Board, limit = 1, order = (digits: number[]) => digits): Board[] {
  const found: Board[] = [];
  search([...board], limit, order, found);
  return found;
}

export function generate(difficulty: Difficulty, random = Math.random): { puzzle: Board; solution: Board } {
  const empty: Board = Array<number>(81).fill(0);
  const solution = solve(empty, 1, (digits) => shuffled(digits, random))[0]!;
  const puzzle = [...solution];
  let clues = 81;
  for (const cell of shuffled([...solution.keys()], random)) {
    if (clues === CLUES[difficulty]) break;
    const digit = puzzle[cell]!;
    puzzle[cell] = 0;
    if (solve(puzzle, 2).length === 1) clues--;
    else puzzle[cell] = digit;
  }
  return { puzzle, solution };
}
