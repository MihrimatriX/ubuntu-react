// The rules of Quadrapassel: a 14 × 20 field, seven shapes, and GNOME's scoring (40, 100, 300 and 1200 points for one
// to four lines, times the level; a new level every ten lines makes the shapes fall faster).
export const WIDTH = 14;
export const HEIGHT = 20;

/** Cells of each shape in its box, one string per row. */
const SHAPES = [
  ["....", "####"],
  ["#..", "###"],
  ["..#", "###"],
  ["##", "##"],
  [".##", "##."],
  [".#.", "###"],
  ["##.", ".##"],
].map((rows) => {
  const size = rows[0]!.length;
  return {
    size,
    cells: rows.flatMap((row, y) => [...row].flatMap((cell, x) => (cell === "#" ? [[x, y] as const] : []))),
  };
});
export const COLORS = ["#c43b3b", "#6fc26a", "#5b8bd6", "#e8e8e8", "#e5cd3a", "#c668c2", "#51c0c4"];

/** `kind` is the index of its shape, `turns` counts quarter turns clockwise. */
export type Piece = { kind: number; x: number; y: number; turns: number };
/** The settled blocks, row by row: a shape's index, or null. */
export type Field = (number | null)[];
export type State = {
  field: Field;
  piece: Piece;
  next: number;
  lines: number;
  score: number;
  level: number;
  over: boolean;
};

export function cellsOf({ kind, x, y, turns }: Piece): [x: number, y: number][] {
  const { size, cells } = SHAPES[kind]!;
  return cells.map(([cx, cy]) => {
    let [px, py]: [number, number] = [cx, cy];
    for (let i = 0; i < turns % 4; i++) [px, py] = [size - 1 - py, px];
    return [x + px, y + py];
  });
}

const collides = (field: Field, piece: Piece) =>
  cellsOf(piece).some(([x, y]) => x < 0 || x >= WIDTH || y >= HEIGHT || (y >= 0 && field[y * WIDTH + x] !== null));

const spawn = (kind: number): Piece => ({ kind, x: Math.floor((WIDTH - SHAPES[kind]!.size) / 2), y: kind === 0 ? -1 : 0, turns: 0 }); // prettier-ignore
const pick = (random: () => number) => Math.floor(random() * SHAPES.length);

export const start = (level = 1, random = Math.random): State => ({
  field: Array.from({ length: WIDTH * HEIGHT }, () => null),
  piece: spawn(pick(random)),
  next: pick(random),
  lines: 0,
  score: 0,
  level,
  over: false,
});

/** Moves or turns the falling shape; a turn next to a wall shifts it by one or two places. */
export function shift(state: State, dx: number, turn = 0): State {
  const { piece, field } = state;
  for (const kick of turn ? [0, 1, -1, 2, -2] : [0]) {
    const next = { ...piece, x: piece.x + dx + kick, turns: piece.turns + turn };
    if (!collides(field, next)) return { ...state, piece: next };
  }
  return state;
}

const POINTS = [0, 40, 100, 300, 1200];

/** One row down; a shape that cannot go further settles, full rows go and the next shape appears. */
export function fall(state: State, startLevel = 1, random = Math.random): State {
  const lower = { ...state.piece, y: state.piece.y + 1 };
  if (state.over) return state;
  if (!collides(state.field, lower)) return { ...state, piece: lower };
  const field = [...state.field];
  for (const [x, y] of cellsOf(state.piece)) if (y >= 0) field[y * WIDTH + x] = state.piece.kind;
  const rows = Array.from({ length: HEIGHT }, (_, y) => field.slice(y * WIDTH, (y + 1) * WIDTH));
  const kept = rows.filter((row) => row.includes(null));
  const cleared = HEIGHT - kept.length;
  const lines = state.lines + cleared;
  const settled: Field = [...Array.from({ length: cleared * WIDTH }, () => null), ...kept.flat()];
  const piece = spawn(state.next);
  return {
    field: settled,
    piece,
    next: pick(random),
    lines,
    score: state.score + POINTS[cleared]! * state.level,
    level: Math.max(startLevel, startLevel + Math.floor(lines / 10)),
    over: collides(settled, piece),
  };
}

/** The place the shape would drop to. */
export function landing({ field, piece }: State): Piece {
  let at = piece;
  while (!collides(field, { ...at, y: at.y + 1 })) at = { ...at, y: at.y + 1 };
  return at;
}

/** Milliseconds a shape stays in a row. */
export const delay = (level: number) => Math.round(80 + 800 * 0.75 ** (level - 1));
