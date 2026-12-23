// Where desktop icons go, after Ubuntu's Desktop Icons NG: a grid whose cells depend on the icon size, filled column
// by column from a corner. Icons keep the place they were given; one that is taken moves to the nearest free cell.
import { HOME, TRASH, basename, list, type Fs } from "../os/fs";
import { entryField, isTrusted } from "../lib/desktopEntry";
import type { Settings } from "../os/settings";

export const DESKTOP = `${HOME}/Desktop`;
export type Point = { x: number; y: number };
export type Box = Point & { w: number; h: number };
export type Corner = Settings["desktopCorner"];
export type IconOrder = Settings["desktopOrder"];

/** Home and Trash are not files of the desktop: they can be moved about, but not away. */
export const isSpecial = (path: string) => path === HOME || path === TRASH;
/** What an icon is called: launchers go by the app's name. */
export const labelOf = (fs: Fs, path: string) => {
  const node = fs[path];
  if (path === HOME) return "Home";
  if (path === TRASH) return "Trash";
  return (node && isTrusted(node) && entryField(node, "Name")) || basename(path);
};

/** Smallest cell per icon size; the space that is left over is shared between the cells. */
const CELLS: Record<number, [width: number, height: number]> = {
  36: [70, 80],
  48: [90, 90],
  64: [120, 106],
  96: [130, 138],
};

export type Grid = Box & { columns: number; rows: number; corner: Corner };

/** `x`/`y` is the first cell's corner, `w`/`h` one cell's size. */
export function gridFor(area: Box, iconSize: number, corner: Corner): Grid {
  const [width, height] = CELLS[iconSize] ?? CELLS[48]!;
  const columns = Math.max(1, Math.floor(area.w / width));
  const rows = Math.max(1, Math.floor(area.h / height));
  return { x: area.x, y: area.y, w: Math.floor(area.w / columns), h: Math.floor(area.h / rows), columns, rows, corner };
}

const key = ({ x, y }: Point) => `${x},${y}`;

/** Every cell in the order new icons take them. */
export function cells({ x, y, w, h, columns, rows, corner }: Grid): Point[] {
  return Array.from({ length: columns * rows }, (_, index) => {
    const [column, row] = [Math.floor(index / rows), index % rows];
    return {
      x: x + (corner.endsWith("right") ? columns - 1 - column : column) * w,
      y: y + (corner.startsWith("bottom") ? rows - 1 - row : row) * h,
    };
  });
}

/** The free cell closest to `point`; on a full desktop icons share the last one. */
function nearestFree(grid: Grid, order: Point[], taken: Set<string>, point: Point): Point {
  const clamp = (value: number, count: number) => Math.min(Math.max(Math.round(value), 0), count - 1);
  const own = {
    x: grid.x + clamp((point.x - grid.x) / grid.w, grid.columns) * grid.w,
    y: grid.y + clamp((point.y - grid.y) / grid.h, grid.rows) * grid.h,
  };
  if (!taken.has(key(own))) return own;
  let best = order.at(-1)!;
  let shortest = Infinity;
  for (const cell of order) {
    const distance = (cell.x - point.x) ** 2 + (cell.y - point.y) ** 2;
    if (distance >= shortest || taken.has(key(cell))) continue;
    best = cell;
    shortest = distance;
  }
  return best;
}

export type Layout = Map<string, Point>;

/** Gives every path a cell: first the ones with a wish, then the rest in the grid's order. */
export function place(grid: Grid, paths: string[], wishes: Record<string, Point | undefined>): Layout {
  const order = cells(grid);
  const layout: Layout = new Map();
  const taken = new Set<string>();
  const put = (path: string, cell: Point) => {
    layout.set(path, cell);
    taken.add(key(cell));
  };
  for (const path of paths) if (wishes[path]) put(path, nearestFree(grid, order, taken, wishes[path]));
  let next = 0;
  for (const path of paths) {
    if (layout.has(path)) continue;
    while (next < order.length - 1 && taken.has(key(order[next]!))) next++;
    put(path, order[next]!);
  }
  return layout;
}

/** Moves `group` by a distance; the other icons stay where they are. */
export function moveBy(grid: Grid, layout: Layout, group: string[], { x, y }: Point): Layout {
  const others = [...layout.keys()].filter((path) => !group.includes(path));
  const wishes = Object.fromEntries(
    [...layout].map(([path, from]) => [path, group.includes(path) ? { x: from.x + x, y: from.y + y } : from]),
  );
  return place(grid, [...others, ...group.filter((path) => layout.has(path))], wishes);
}

/** Puts `paths` (new files, usually) at `point`, side by side when there are more. */
export function putAt(grid: Grid, layout: Layout, paths: string[], point: Point): Layout {
  const others = [...layout.keys()].filter((path) => !paths.includes(path));
  const corner = { x: point.x - grid.w / 2, y: point.y - grid.h / 2 };
  const wishes = { ...Object.fromEntries(layout), ...Object.fromEntries(paths.map((path) => [path, corner])) };
  return place(grid, [...others, ...paths], wishes);
}

export function sortIcons(fs: Fs, paths: string[], order: IconOrder): string[] {
  const sorted = [...paths].sort((a, b) =>
    labelOf(fs, a).localeCompare(labelOf(fs, b), "en", { numeric: true, sensitivity: "accent" }),
  );
  const node = (path: string) => fs[path]!;
  const group = (path: string) => (isSpecial(path) ? 0 : node(path).type === "dir" ? 1 : 2);
  switch (order) {
    case "name":
      return sorted;
    case "descendingname":
      return sorted.reverse();
    case "modifiedtime":
      return sorted.sort((a, b) => node(a).mtime - node(b).mtime);
    case "size":
      return sorted.sort((a, b) => node(a).size - node(b).size);
    case "kind":
      return sorted.sort((a, b) => group(a) - group(b) || (node(a).mime ?? "").localeCompare(node(b).mime ?? ""));
  }
}

/** Arranges icons in the given order without gaps; Home and Trash stay put unless they are to be sorted too. */
export function arrange(grid: Grid, order: string[], fixed: Record<string, Point | undefined>): Layout {
  const keep = Object.fromEntries(Object.entries(fixed).filter(([path]) => isSpecial(path)));
  return place(grid, [...order.filter((path) => keep[path]), ...order.filter((path) => !keep[path])], keep);
}

/** The icons in reading order from the starting corner, for “Arrange Icons”. */
export function byPosition(grid: Grid, layout: Layout): string[] {
  const order = cells(grid).map(key);
  return [...layout.keys()].sort((a, b) => order.indexOf(key(layout.get(a)!)) - order.indexOf(key(layout.get(b)!)));
}

/** The icon an arrow key goes to from `from`: the closest one that lies in that direction. */
export function neighbour(layout: Layout, from: string, arrow: string): string {
  const start = layout.get(from)!;
  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[arrow] ?? [0, 0];
  let best = from;
  let shortest = Infinity;
  for (const [path, at] of layout) {
    if ((at.x - start.x) * dx! + (at.y - start.y) * dy! <= 0) continue;
    const distance = (at.x - start.x) ** 2 + (at.y - start.y) ** 2;
    if (distance >= shortest) continue;
    best = path;
    shortest = distance;
  }
  return best;
}

/** What is on the desktop: the two special icons, then the files of ~/Desktop. */
export function desktopPaths(fs: Fs, { showHome, showTrash }: Pick<Settings, "showHome" | "showTrash">): string[] {
  const files = fs[DESKTOP]?.type === "dir" ? list(fs, DESKTOP).filter((name) => !name.startsWith(".")) : [];
  return [...(showHome ? [HOME] : []), ...(showTrash ? [TRASH] : []), ...files.map((name) => `${DESKTOP}/${name}`)]
    .filter((path) => fs[path]); // prettier-ignore
}

/** The layout for the current files and settings; `positions` are the places icons were given before. */
export function layoutFor(
  grid: Grid,
  fs: Fs,
  settings: Settings,
  positions: Record<string, Point | undefined>,
): Layout {
  const paths = desktopPaths(fs, settings);
  if (!settings.desktopKeepArranged) return place(grid, paths, positions);
  const special = paths.filter(isSpecial);
  const order = sortIcons(fs, paths, settings.desktopOrder);
  if (settings.desktopSortSpecial) return arrange(grid, order, {});
  return arrange(grid, order, Object.fromEntries(place(grid, special, positions)));
}
