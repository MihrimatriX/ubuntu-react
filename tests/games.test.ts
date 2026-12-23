// The rules of AisleRiot's Klondike, Mahjongg and Quadrapassel.
import { describe, expect, test } from "bun:test";
import * as blocks from "../src/lib/blocks";
import * as klondike from "../src/lib/klondike";
import { dealTiles, isFree, matches, openPairs, TURTLE } from "../src/lib/mahjongg";

/** The same "random" numbers every time. */
const seeded =
  (seed = 7) =>
  () =>
    (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("klondike", () => {
  const card = (suit: number, rank: number, up = true): klondike.Card => ({ id: suit * 13 + rank, suit, rank, up });
  const empty = Object.fromEntries([...klondike.FOUNDATIONS, ...klondike.TABLEAU, "stock", "waste"].map((pile) => [pile, []])); // prettier-ignore

  test("deals 28 cards to the tableau, the last of each pile open", () => {
    const game = klondike.deal(seeded());
    expect(klondike.TABLEAU.map((pile) => game[pile]!.length)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(klondike.TABLEAU.every((pile) => game[pile]!.at(-1)!.up && game[pile]!.slice(0, -1).every(({ up }) => !up))).toBe(true); // prettier-ignore
    expect(new Set(Object.values(game).flat().map(({ id }) => id)).size).toBe(52); // prettier-ignore
  });
  test("runs go on the next higher card of the other color, kings on empty columns", () => {
    const game = { ...empty, t0: [card(0, 8, false), card(2, 7), card(3, 6)], t1: [card(0, 8)], t2: [card(1, 8)] };
    const next = klondike.move(game, { from: "t0", count: 2, to: "t1" })!;
    expect(next.t1!.map(({ rank }) => rank)).toEqual([8, 7, 6]);
    expect(next.t0).toEqual([card(0, 8)]); // turned over
    expect(klondike.move(game, { from: "t0", count: 2, to: "t2" })).toBeNull();
    expect(klondike.move(game, { from: "t1", count: 1, to: "t3" })).toBeNull();
    expect(klondike.move({ ...empty, t0: [card(0, 13)] }, { from: "t0", count: 1, to: "t3" })).not.toBeNull();
  });
  test("aces go home, and everything after them", () => {
    const game = { ...empty, t0: [card(2, 2)], waste: [card(2, 1)] };
    expect(klondike.hint(game)).toMatchObject({ from: "waste", count: 1 });
    expect(klondike.score(klondike.collect(game))).toBe(2);
    expect(klondike.isWon(game)).toBe(false);
  });
  test("the waste goes back to the stock when it is used up", () => {
    let game = { ...empty, stock: [card(0, 1, false), card(0, 2, false)] } as klondike.Game;
    game = klondike.draw(game, 3)!;
    expect([game.stock!.length, game.waste!.length]).toEqual([0, 2]);
    game = klondike.draw(game, 3)!;
    expect(game.stock!.map(({ id, up }) => [id, up])).toEqual([[1, false], [2, false]]); // prettier-ignore
    expect(klondike.draw(empty, 1)).toBeNull();
  });
});

describe("mahjongg", () => {
  test("deals 144 tiles in pairs that can all be taken", () => {
    const tiles = dealTiles(seeded());
    expect(tiles).toHaveLength(144);
    expect(TURTLE).toHaveLength(144);
    expect(openPairs(tiles).length).toBeGreaterThan(0);
  });
  test("a tile is free with one open side and nothing on top", () => {
    const row = [0, 1, 2].map((x) => ({ x, y: 0, z: 0 }));
    expect(row.map((tile) => isFree(tile, row))).toEqual([true, false, true]);
    expect(isFree(row[0]!, [...row, { x: 0.5, y: 0.5, z: 1 }])).toBe(false);
  });
  test("any flower goes with any flower", () => {
    expect(matches("f1", "f3")).toBe(true);
    expect(matches("f1", "s1")).toBe(false);
    expect(matches("d1", "d2")).toBe(false);
  });
});

describe("quadrapassel", () => {
  const wall = (gap: number[]): blocks.Field =>
    Array.from({ length: blocks.WIDTH * blocks.HEIGHT }, (_, index) =>
      Math.floor(index / blocks.WIDTH) === blocks.HEIGHT - 1 && !gap.includes(index % blocks.WIDTH) ? 0 : null,
    );
  test("pieces stop at the walls and on the ground", () => {
    let state = blocks.start(1, seeded());
    for (let i = 0; i < 20; i++) state = blocks.shift(state, -1);
    expect(Math.min(...blocks.cellsOf(state.piece).map(([x]) => x))).toBe(0);
    expect(Math.max(...blocks.cellsOf(blocks.landing(state)).map(([, y]) => y))).toBe(blocks.HEIGHT - 1);
  });
  test("a full row disappears, scores and lets the rest fall", () => {
    const state = blocks.start(1, seeded());
    const piece = blocks.landing({ ...state, field: wall([]).fill(null) });
    const gap = blocks.cellsOf(piece).filter(([, y]) => y === blocks.HEIGHT - 1).map(([x]) => x); // prettier-ignore
    const next = blocks.fall({ ...state, field: wall(gap), piece }, 1, seeded());
    expect(next.lines).toBe(1);
    expect(next.score).toBeGreaterThan(0);
    expect(next.field.filter((cell) => cell !== null)).toHaveLength(4 - gap.length);
  });
  test("a turn that does not fit is refused, and levels get faster", () => {
    const state = blocks.start(1, seeded());
    const full = { ...state, field: wall([]).fill(0) };
    expect(blocks.shift(full, 0, 1)).toBe(full);
    expect(blocks.delay(5)).toBeLessThan(blocks.delay(1));
  });
});
