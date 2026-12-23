// Mahjongg solitaire on the Turtle map: 144 tiles in five layers. A tile is free when nothing lies on it and its left
// or right side is open; two free tiles with matching faces go away together. Every deal can be solved, because it is
// made backwards: pairs are put where two free tiles would come off.
import { shuffled } from "./klondike";

/** Column, row and layer; the odd tiles at the sides and on top sit half a tile off. */
export type Place = { x: number; y: number; z: number };
export type Tile = Place & { id: number; face: string };

const ROWS: [y: number, from: number, to: number][] = [
  [0, 1, 12],
  [1, 3, 10],
  [2, 2, 11],
  [3, 1, 12],
  [4, 1, 12],
  [5, 2, 11],
  [6, 3, 10],
  [7, 1, 12],
];
const block = (z: number, x: number, y: number, size: number): Place[] =>
  Array.from({ length: size * size }, (_, i) => ({ x: x + (i % size), y: y + Math.floor(i / size), z }));

export const TURTLE: Place[] = [
  { x: 0, y: 3.5, z: 0 },
  { x: 13, y: 3.5, z: 0 },
  { x: 14, y: 3.5, z: 0 },
  ...ROWS.flatMap(([y, from, to]) => Array.from({ length: to - from + 1 }, (_, i) => ({ x: from + i, y, z: 0 }))),
  ...block(1, 4, 1, 6),
  ...block(2, 5, 2, 4),
  ...block(3, 6, 3, 2),
  { x: 6.5, y: 3.5, z: 4 },
];

/** Suits "d" (dots), "b" (bamboo), "c" (characters) 1–9, winds, dragons, then the four seasons and flowers. */
const numbers = (suit: string) => Array.from({ length: 9 }, (_, i) => `${suit}${i + 1}`);
const FACES = [...["d", "b", "c"].flatMap(numbers), ...["wE", "wS", "wW", "wN", "gR", "gG", "gW"]];
export const matches = (a: string, b: string) => a === b || (/^[sf]/.test(a) && a[0] === b[0]);

export function isFree(tile: Place, tiles: Place[]): boolean {
  let left = false;
  let right = false;
  for (const other of tiles) {
    const [dx, dy] = [other.x - tile.x, Math.abs(other.y - tile.y)];
    if (dy >= 1) continue;
    if (other.z === tile.z + 1 && Math.abs(dx) < 1) return false;
    if (other.z !== tile.z || other === tile) continue;
    if (dx === -1) left = true;
    if (dx === 1) right = true;
  }
  return !(left && right);
}

export function dealTiles(random = Math.random): Tile[] {
  const pairs: [string, string][] = shuffled(
    [
      ...FACES.flatMap((face): [string, string][] => [
        [face, face],
        [face, face],
      ]),
      ["s1", "s2"],
      ["s3", "s4"],
      ["f1", "f2"],
      ["f3", "f4"],
    ],
    random,
  );
  for (;;) {
    let left = TURTLE.map((place, id) => ({ ...place, id }));
    const tiles: Tile[] = [];
    for (const faces of pairs) {
      const [a, b] = shuffled(left.filter((place) => isFree(place, left)), random); // prettier-ignore
      if (!a || !b) break; // two tiles left on top of each other: try again
      tiles.push({ ...a, face: faces[0] }, { ...b, face: faces[1] });
      left = left.filter((place) => place !== a && place !== b);
    }
    if (tiles.length === TURTLE.length) return tiles.sort((a, b) => a.id - b.id);
  }
}

/** Every pair that can be taken now. */
export function openPairs(tiles: Tile[]): [Tile, Tile][] {
  const free = tiles.filter((tile) => isFree(tile, tiles));
  return free.flatMap((a, index) =>
    free.slice(index + 1).flatMap((b): [Tile, Tile][] => (matches(a.face, b.face) ? [[a, b]] : [])),
  );
}
