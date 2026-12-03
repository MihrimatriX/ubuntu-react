import { beforeEach, describe, expect, test } from "bun:test";
import { HOME, trash, write } from "../src/os/fs";
import { seedFs } from "../src/os/seed";
import { useOS } from "../src/os/store";
import { folderNameProblem } from "../src/apps/files/Files";
import { record, redo, resetUndo, undo, undoable } from "../src/apps/files/undo";

const README = `${HOME}/README.txt`;
const fs = () => useOS.getState().fs;
const change = (fn: Parameters<ReturnType<typeof useOS.getState>["updateFs"]>[0]) => useOS.getState().updateFs(fn);

beforeEach(() => {
  useOS.setState({ fs: seedFs() });
  resetUndo();
});

describe("undo/redo", () => {
  test("undoes and redoes a trash", () => {
    expect(undoable(() => change((next) => trash(next, README)))).toBe(true);
    expect(fs()[README]).toBeUndefined();
    expect(undo()).toBe(true);
    expect(fs()[README]).toBeDefined();
    expect(redo()).toBe(true);
    expect(fs()[README]).toBeUndefined();
  });

  test("an operation that changes nothing is not recorded", () => {
    expect(undoable(() => {})).toBe(false);
    expect(undo()).toBe(false);
  });

  test("never clobbers a change made elsewhere after the step", () => {
    undoable(() => change((next) => trash(next, README)));
    change((next) => write(next, `${HOME}/from-terminal.txt`, "hi"));
    expect(undo()).toBe(false);
    expect(fs()[`${HOME}/from-terminal.txt`]).toBeDefined();
  });

  test("record() captures a change that happened outside undoable (rename)", () => {
    const before = fs();
    change((next) => write(next, `${HOME}/renamed.txt`, "x"));
    expect(record(before)).toBe(true);
    expect(undo()).toBe(true);
    expect(fs()[`${HOME}/renamed.txt`]).toBeUndefined();
  });
});

describe("New Folder name validation", () => {
  test("matches Nautilus's messages", () => {
    const seeded = seedFs();
    expect(folderNameProblem(seeded, HOME, "Music")).toEqual({
      message: "A folder with that name already exists.",
      blocking: true,
    });
    expect(folderNameProblem(seeded, HOME, "README.txt").message).toBe("A file with that name already exists.");
    expect(folderNameProblem(seeded, HOME, "..").blocking).toBe(true);
    expect(folderNameProblem(seeded, HOME, "a/b").blocking).toBe(true);
    expect(folderNameProblem(seeded, HOME, ".secret")).toEqual({
      message: "Folders with “.” at the beginning of their name are hidden.",
      blocking: false,
    });
    expect(folderNameProblem(seeded, HOME, "Projects")).toEqual({ message: "", blocking: false });
    expect(folderNameProblem(seeded, HOME, "  ").blocking).toBe(true);
  });
});
