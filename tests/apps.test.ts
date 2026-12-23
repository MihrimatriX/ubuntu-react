// Pure logic behind the newer apps: Sudoku, Calendar dates, Disk Usage, Logs, Characters, Videos, screenshots, app grid,
// full-screen windows.
import { beforeEach, describe, expect, test } from "bun:test";
import { CATEGORIES } from "../src/apps/characters/data";
import { APPS, appForMime } from "../src/apps/registry";
import { formatPosition, mediaFiles, neighbour } from "../src/apps/videos/media";
import { dayKey, monthGrid } from "../src/lib/dates";
import { candidates, conflicts, generate, isSolved, solve } from "../src/lib/sudoku";
import { rings, treemap, usageTree } from "../src/lib/usage";
import { screenshotName } from "../src/os/capture";
import { EXECUTABLES } from "../src/os/executables";
import { HOME, mkdir, write, writeBlob, type Fs } from "../src/os/fs";
import { startJournal, useJournal } from "../src/os/journal";
import { seedFs } from "../src/os/seed";
import { useOS } from "../src/os/store";
import { isFullscreen } from "../src/os/windows";
import { MANUAL } from "../src/lib/man";
import { COMMANDS } from "../src/lib/commands";
import { gridItems } from "../src/shell/AppGrid";
import { dragged } from "../src/shell/Screenshot";

/** Small deterministic generator, so a failing puzzle can be reproduced. */
const seeded = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

describe("sudoku", () => {
  test("puzzles have exactly one solution and about the promised number of clues", () => {
    for (const [level, most] of [
      ["easy", 40],
      ["medium", 34],
    ] as const) {
      const { puzzle, solution } = generate(level, seeded(7));
      expect(solve(puzzle, 2)).toEqual([solution]);
      expect(isSolved(solution)).toBe(true);
      expect(puzzle.filter(Boolean).length).toBeLessThanOrEqual(most);
    }
  });
  test("conflicts and candidates follow rows, columns and boxes", () => {
    const board = Array<number>(81).fill(0);
    board[0] = board[8] = 5;
    expect(conflicts(board)).toEqual(new Set([0, 8]));
    expect(candidates(board, 1)).not.toContain(5);
    expect(candidates(board, 40)).toHaveLength(9);
  });
});

describe("dates", () => {
  test("a month grid starts on Sunday and covers six weeks", () => {
    const grid = monthGrid(new Date(2026, 11, 1));
    expect(grid).toHaveLength(42);
    expect(grid[0]!.getDay()).toBe(0);
    expect(grid.map(dayKey)).toContain("2026-12-31");
    expect(dayKey(grid[0]!)).toBe("2026-11-29");
  });
  test("screenshots are named in local time", () => {
    expect(screenshotName(new Date(2026, 0, 2, 3, 4, 5))).toBe("Screenshot from 2026-01-02 03-04-05");
  });
});

describe("disk usage", () => {
  const fs = write(write(mkdir(seedFs(), `${HOME}/big`), `${HOME}/big/a`, "x".repeat(90_000)), `${HOME}/big/b`, "y");
  test("folders add up their contents, largest first", () => {
    const tree = usageTree(fs, `${HOME}/big`);
    expect(tree.size).toBe(4096 + 90_001);
    expect(tree.items).toBe(3);
    expect(tree.children.map((child) => child.name)).toEqual(["a", "b"]);
  });
  test("ring slices stay inside their parent and slivers are dropped", () => {
    const slices = rings(usageTree(fs, HOME), 3);
    expect(slices.every((slice) => slice.start >= 0 && slice.end <= 1 && slice.end > slice.start)).toBe(true);
    expect(slices.some((slice) => slice.node.name === "b" && slice.depth === 2)).toBe(false);
  });
});

describe("journal", () => {
  beforeEach(() => useJournal.setState({ entries: [] }));
  test("records apps, notifications and snaps, and marks failures as important", () => {
    const stop = startJournal();
    const os = useOS.getState();
    os.resetSystem();
    const id = os.openApp("calculator")!;
    os.closeWindow(id);
    os.notify({ title: "Save failed" });
    os.installSnap("quadrapassel");
    stop();
    os.openApp("logs");
    const text = useJournal
      .getState()
      .entries.map((entry) => entry.message)
      .join("\n");
    expect(text).toContain("Started app-calculator.scope - Calculator.");
    expect(text).toContain("app-calculator.scope: Deactivated successfully.");
    expect(text).toContain('Installed snap "quadrapassel"');
    expect(text).not.toContain("app-logs");
    expect(useJournal.getState().entries.find((entry) => entry.message.includes("Save failed"))!.important).toBe(true);
  });
});

test("app grid leaves out docked apps and collects folders", () => {
  const items = gridItems(APPS, ["firefox", "files"]);
  const names = items.map((item) => ("apps" in item ? item.folder : item.name));
  expect(names).not.toContain("Firefox");
  expect(names).toContain("Utilities");
  expect(names).not.toContain("Logs");
  expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b)));
});

test("screenshot selection: corners resize, the inside moves and stays on screen", () => {
  const rect = { x: 100, y: 100, w: 200, h: 100 };
  expect(dragged(rect, "se", { x: 300, y: 200 }, { x: 350, y: 260 })).toEqual({ x: 100, y: 100, w: 250, h: 160 });
  expect(dragged(rect, "nw", { x: 100, y: 100 }, { x: 50, y: 80 })).toEqual({ x: 50, y: 80, w: 250, h: 120 });
  expect(dragged(rect, "move", { x: 150, y: 150 }, { x: -900, y: 160 })).toEqual({ x: 0, y: 110, w: 200, h: 100 });
  expect(dragged(rect, "new", { x: 10, y: 10 }, { x: 60, y: 40 })).toEqual({ x: 10, y: 10, w: 50, h: 30 });
});

test("every app has an executable, every manual page a command, every character a unique name in its category", () => {
  expect(APPS.filter((app) => !EXECUTABLES[app.id]).map((app) => app.id)).toEqual([]);
  expect(Object.keys(MANUAL).filter((name) => !COMMANDS[name] && name !== "sudo_root")).toEqual([]);
  for (const { chars } of CATEGORIES) {
    expect(chars.every(([char, name]) => char && name)).toBe(true);
    expect(new Set(chars.map(([char]) => char)).size).toBe(chars.length);
  }
});

test("the tree map fills its box without overlaps, areas following sizes", () => {
  const fs = write(
    write(mkdir(seedFs(), `${HOME}/map`), `${HOME}/map/a`, "x".repeat(60_000)),
    `${HOME}/map/b`,
    "y".repeat(30_000),
  );
  const tiles = treemap(usageTree(fs, `${HOME}/map`), 1, { x: 0, y: 0, w: 300, h: 200 });
  expect(tiles.map(({ node }) => node.name)).toEqual(["a", "b"]);
  const area = tiles.map(({ w, h }) => w * h);
  expect(area[0]! + area[1]!).toBeCloseTo(60_000);
  expect(area[0]! / area[1]!).toBeCloseTo(2);
  // Nested levels stay inside their parent.
  const nested = treemap(usageTree(seedFs(), HOME), 3, { x: 0, y: 0, w: 600, h: 400 });
  for (const tile of nested) {
    const parent = nested.find(({ node }) => node.children.includes(tile.node));
    if (!parent) continue;
    expect(tile.x).toBeGreaterThanOrEqual(parent.x);
    expect(tile.y + tile.h).toBeLessThanOrEqual(parent.y + parent.h + 0.001);
  }
});

test("videos: which files play, their order, and the clock", () => {
  const add = (fs: Fs, path: string, mime: string, mtime: number) => {
    const next = writeBlob(fs, path, "idb:x", mime, 10);
    return { ...next, [path]: { ...next[path]!, mtime } };
  };
  let fs = add(seedFs(), `${HOME}/Music/song.mp3`, "audio/mpeg", 9);
  fs = add(fs, `${HOME}/Videos/old.webm`, "video/webm", 1);
  fs = add(fs, `${HOME}/Videos/new.mp4`, "video/mp4", 5);
  const files = mediaFiles(fs);
  expect(files.map((path) => path.split("/").at(-1)!)).toEqual(["new.mp4", "old.webm", "song.mp3"]);
  expect(neighbour(files, files[0]!, 1)).toBe(files[1]!);
  expect(neighbour(files, files[0]!, -1)).toBeUndefined();
  expect([5, 754, 3723].map(formatPosition)).toEqual(["0:05", "12:34", "1:02:03"]);
  expect(appForMime("video/webm")!.id).toBe("videos");
  expect(appForMime("audio/mpeg")!.id).toBe("rhythmbox");
  expect(appForMime("application/vnd.oasis.opendocument.text")!.id).toBe("libreoffice-writer");
  expect(appForMime("text/csv")!.id).toBe("libreoffice-calc");
  expect(appForMime("text/plain")!.id).toBe("text-editor");
  expect(appForMime("application/pdf")!.id).toBe("document-viewer");
});

test("a full-screen window covers the shell only while it is in front", () => {
  const os = useOS.getState();
  os.resetSystem();
  const id = os.openApp("image-viewer")!;
  os.patchWindow(id, { full: true });
  expect(isFullscreen(useOS.getState())).toBe(true);
  const other = os.openApp("files")!;
  expect(isFullscreen(useOS.getState())).toBe(false);
  os.focusWindow(id);
  os.setOverlay("overview");
  expect(isFullscreen(useOS.getState())).toBe(false);
  os.setOverlay("none");
  [id, other].forEach(os.closeWindow);
});
