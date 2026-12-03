// Minesweeper rules, pure: mines are placed on the first click (never on or around it), opening a cell
// with no adjacent mines flood-fills its neighbours, clicking a number whose flags are all placed opens the
// rest of its neighbours ("chording"), and the game is won when every safe cell is open.

type Cell = { mine: boolean; adjacent: number; open: boolean; flag: boolean; question?: boolean };
export type Board = Cell[][];

const neighbours = (board: Board, row: number, col: number) =>
  [-1, 0, 1]
    .flatMap((dr) => [-1, 0, 1].map((dc) => [row + dr, col + dc] as const))
    .filter(([r, c]) => (r !== row || c !== col) && board[r]?.[c] !== undefined);

export const emptyBoard = (rows: number, cols: number): Board =>
  Array.from({ length: rows }, () =>
    Array.from({ length: cols }, () => ({ mine: false, adjacent: 0, open: false, flag: false })),
  );

export function placeMines(
  rows: number,
  cols: number,
  count: number,
  safe: { row: number; col: number },
  random = Math.random,
): Board {
  const board = emptyBoard(rows, cols);
  const forbidden = new Set(
    [...neighbours(board, safe.row, safe.col), [safe.row, safe.col] as const].map(([r, c]) => r * cols + c),
  );
  const free = Array.from({ length: rows * cols }, (_, index) => index).filter((index) => !forbidden.has(index));
  for (let placed = 0; placed < Math.min(count, free.length); placed++) {
    const [index] = free.splice(Math.floor(random() * free.length), 1);
    board[Math.floor(index! / cols)]![index! % cols]!.mine = true;
  }
  board.forEach((cells, row) =>
    cells.forEach((cell, col) => {
      cell.adjacent = neighbours(board, row, col).filter(([r, c]) => board[r]![c]!.mine).length;
    }),
  );
  return board;
}

/** Opens a cell (flood-filling zeros). Returns a new board; opening a mine opens every mine. */
export function reveal(board: Board, row: number, col: number): Board {
  const next = board.map((cells) => cells.map((cell) => ({ ...cell })));
  const start = next[row]?.[col];
  if (!start || start.open || start.flag) return board;
  if (start.mine) {
    next.forEach((cells) =>
      cells.forEach((cell) => {
        if (cell.mine) cell.open = true;
      }),
    );
    return next;
  }
  const queue: [number, number][] = [[row, col]];
  while (queue.length) {
    const [r, c] = queue.pop()!;
    const cell = next[r]![c]!;
    if (cell.open || cell.flag) continue;
    cell.open = true;
    if (cell.adjacent === 0) queue.push(...neighbours(next, r, c).map(([nr, nc]) => [nr, nc] as [number, number]));
  }
  return next;
}

/** Opens every unflagged neighbour of an open number once that many flags surround it. */
export function chord(board: Board, row: number, col: number): Board {
  const cell = board[row]?.[col];
  if (!cell?.open || !cell.adjacent) return board;
  const around = neighbours(board, row, col);
  if (around.filter(([r, c]) => board[r]![c]!.flag).length !== cell.adjacent) return board;
  return around.reduce((next, [r, c]) => (lost(next) ? next : reveal(next, r, c)), board);
}

/** Right-click: flag → question mark (when enabled, as in GNOME Mines) → nothing. */
export function cycleMark(board: Board, row: number, col: number, questions: boolean): Board {
  return board.map((cells, r) =>
    cells.map((cell, c) => {
      if (r !== row || c !== col || cell.open) return cell;
      if (cell.flag) return { ...cell, flag: false, question: questions };
      if (cell.question) return { ...cell, question: false };
      return { ...cell, flag: true };
    }),
  );
}

export const flagCount = (board: Board) => board.flat().filter((cell) => cell.flag).length;

/** Top-ten best times (seconds, fastest first) with `seconds` added; `rank` is its place, or -1. */
export function addScore(scores: number[], seconds: number): { scores: number[]; rank: number } {
  const next = [...scores, seconds].sort((a, b) => a - b).slice(0, 10);
  return { scores: next, rank: next.indexOf(seconds) };
}

/** Mines for a custom field: a percentage of the cells, leaving room for the safe first click. */
export const customMines = (rows: number, cols: number, percent: number) =>
  Math.max(1, Math.min(rows * cols - 9, Math.round((rows * cols * percent) / 100)));

export const toggleFlag = (board: Board, row: number, col: number): Board =>
  board.map((cells, r) =>
    cells.map((cell, c) => (r === row && c === col && !cell.open ? { ...cell, flag: !cell.flag } : cell)),
  );

export const lost = (board: Board) => board.some((cells) => cells.some((cell) => cell.mine && cell.open));
export const won = (board: Board) => board.every((cells) => cells.every((cell) => cell.mine || cell.open));
