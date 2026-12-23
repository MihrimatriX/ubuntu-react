// Desktop icons: the grid, where icons land, sorting and arranging, and the settings behind them.
import { afterEach, describe, expect, test } from "bun:test";
import { resetUndo } from "../src/apps/files/undo";
import { HOME, TRASH, mkdir, write, type Fs } from "../src/os/fs";
import { createIn, newDocumentItem } from "../src/os/launch";
import { seedFs } from "../src/os/seed";
import { defaultSettings } from "../src/os/settings";
import { useOS } from "../src/os/store";
import {
  arrange,
  byPosition,
  cells,
  DESKTOP,
  gridFor,
  layoutFor,
  moveBy,
  neighbour,
  place,
  putAt,
  sortIcons,
} from "../src/shell/desktopGrid";
import { run } from "../src/lib/shell";

afterEach(() => {
  useOS.getState().resetSystem();
  resetUndo();
});

/** 4 × 3 cells of 100 × 100. */
const grid = gridFor({ x: 0, y: 0, w: 400, h: 300 }, 48, "bottom-right");
const at = (x: number, y: number) => ({ x: x * 100, y: y * 100 });

describe("the grid", () => {
  test("cells share the space that is left and fill up from the corner", () => {
    expect(grid).toMatchObject({ columns: 4, rows: 3, w: 100, h: 100 });
    expect(cells(grid).slice(0, 4)).toEqual([at(3, 2), at(3, 1), at(3, 0), at(2, 2)]);
    expect(cells({ ...grid, corner: "top-left" }).slice(0, 4)).toEqual([at(0, 0), at(0, 1), at(0, 2), at(1, 0)]);
    expect(gridFor({ x: 0, y: 0, w: 400, h: 300 }, 96, "top-left")).toMatchObject({ columns: 3, rows: 2 });
  });
  test("icons keep their place; new ones take the first free cell", () => {
    const layout = place(grid, ["a", "b", "c"], { b: at(3, 2) });
    expect(Object.fromEntries(layout)).toEqual({ b: at(3, 2), a: at(3, 1), c: at(3, 0) });
  });
  test("two icons with the same wish do not end up on top of each other", () => {
    const layout = place(grid, ["a", "b"], { a: at(1, 1), b: at(1, 1) });
    expect(layout.get("a")).toEqual(at(1, 1));
    expect(layout.get("b")).not.toEqual(at(1, 1));
  });
  test("a full desktop still shows every icon", () => {
    const paths = Array.from({ length: 14 }, (_, index) => `f${index}`);
    expect(place(grid, paths, {}).size).toBe(14);
  });
});

describe("moving", () => {
  const layout = place(grid, ["a", "b", "c"], { a: at(3, 2), b: at(3, 1), c: at(0, 0) });
  test("a group moves together and the rest stays", () => {
    const next = moveBy(grid, layout, ["a", "b"], { x: -190, y: 10 });
    expect(Object.fromEntries(next)).toEqual({ a: at(1, 2), b: at(1, 1), c: at(0, 0) });
  });
  test("a taken cell sends the icon to the nearest free one", () => {
    const next = moveBy(grid, layout, ["a"], { x: -5, y: -90 });
    expect(next.get("b")).toEqual(at(3, 1));
    expect(next.get("a")).not.toEqual(at(3, 1));
    const { x, y } = next.get("a")!;
    expect(Math.abs(x - 300) + Math.abs(y - 100)).toBe(100);
  });
  test("files dropped from elsewhere land under the pointer, side by side", () => {
    const next = putAt(grid, layout, ["n", "m"], { x: 150, y: 150 });
    expect(next.get("n")).toEqual(at(1, 1));
    expect(next.get("m")).not.toEqual(at(1, 1));
  });
  test("arrow keys go to the closest icon in that direction", () => {
    expect(neighbour(layout, "a", "ArrowUp")).toBe("b");
    expect(neighbour(layout, "b", "ArrowLeft")).toBe("c");
    expect(neighbour(layout, "a", "ArrowDown")).toBe("a");
  });
});

describe("arranging", () => {
  const fs = (): Fs => {
    let next = write(seedFs(), `${DESKTOP}/file10.txt`, "1234567890");
    next = write(next, `${DESKTOP}/file2.png`, "12");
    return mkdir(next, `${DESKTOP}/Zoo`);
  };
  const names = (paths: string[]) => paths.map((path) => path.split("/").pop());
  const paths = [HOME, `${DESKTOP}/Zoo`, `${DESKTOP}/file10.txt`, `${DESKTOP}/file2.png`];

  test("by name (numbers in order), type and size", () => {
    expect(names(sortIcons(fs(), paths, "name"))).toEqual(["file2.png", "file10.txt", "ubuntu", "Zoo"]);
    expect(names(sortIcons(fs(), paths, "descendingname"))[0]).toBe("Zoo");
    expect(names(sortIcons(fs(), paths, "kind"))).toEqual(["ubuntu", "Zoo", "file2.png", "file10.txt"]);
    expect(names(sortIcons(fs(), paths.slice(2), "size"))).toEqual(["file2.png", "file10.txt"]);
  });
  test("closes the gaps but leaves Home where it is", () => {
    const layout = place(grid, [HOME, "a", "b"], { [HOME]: at(0, 0), a: at(1, 1), b: at(2, 0) });
    const next = arrange(grid, byPosition(grid, layout), Object.fromEntries(layout));
    expect(Object.fromEntries(next)).toEqual({ [HOME]: at(0, 0), b: at(3, 2), a: at(3, 1) });
    expect(arrange(grid, [HOME, "b", "a"], {}).get(HOME)).toEqual(at(3, 2));
  });
  test("Keep Arranged ignores where files were put", () => {
    const settings = { ...defaultSettings(), desktopKeepArranged: true };
    // Only these files: a fresh desktop has a launcher for every other app as well.
    const files = Object.fromEntries(Object.entries(fs()).filter(([path]) => !path.endsWith(".desktop")));
    const layout = layoutFor(grid, files, settings, { [HOME]: at(0, 0), [`${DESKTOP}/file10.txt`]: at(1, 1) });
    expect(layout.get(HOME)).toEqual(at(0, 0));
    expect(layout.get(`${DESKTOP}/file2.png`)).toEqual(at(3, 2));
    expect(layout.get(`${DESKTOP}/file10.txt`)).toEqual(at(3, 1));
    expect(layout.has(TRASH)).toBe(false);
  });
  test("gsettings speaks the extension's names", () => {
    const env = { user: "ubuntu", host: "ubuntu", startedAt: 0, resolution: "", cores: 1, windows: 0, settings: defaultSettings(), defaults: defaultSettings() }; // prettier-ignore
    const line = (text: string) => run(text, { fs: seedFs(), cwd: HOME, history: [], env });
    const ding = "org.gnome.shell.extensions.ding";
    expect(line(`gsettings get ${ding} start-corner`).output).toBe("'bottom-right'\n");
    expect(line(`gsettings set ${ding} icon-size large`).effects).toEqual([{ type: "setting", key: "desktopIconSize", value: 96 }]); // prettier-ignore
  });
});

test("New Document offers the files in ~/Templates", () => {
  const { updateFs } = useOS.getState();
  expect(newDocumentItem(() => undefined)).not.toHaveProperty("items");
  updateFs((fs) => write(fs, `${HOME}/Templates/letter.md`, "Dear …"));
  const item = newDocumentItem((template) => createIn(DESKTOP, "file", template));
  if (item === "separator" || !item.items) throw new Error("no submenu");
  const letter = item.items.find((entry) => entry !== "separator" && entry.label === "letter.md");
  if (letter && letter !== "separator") letter.action?.();
  expect(useOS.getState().fs[`${DESKTOP}/letter.md`]?.content).toBe("Dear …");
});
