import { expect, test } from "bun:test";
import { HOME, write } from "../src/os/fs";
import { seedFs } from "../src/os/seed";
import { recentDocuments } from "../src/apps/editor/TextEditor";
import { prefsFor } from "../src/apps/editor/cm";

test("Open popover lists recent text documents in the home folder, newest first", async () => {
  let fs = seedFs();
  await Bun.sleep(2);
  fs = write(fs, `${HOME}/Documents/new.md`, "# hi");
  fs = write(fs, `${HOME}/.hidden.txt`, "secret");
  fs = write(fs, "/etc/hosts.txt", "outside home");
  const recent = recentDocuments(fs);
  expect(recent[0]).toBe(`${HOME}/Documents/new.md`);
  expect(recent).not.toContain(`${HOME}/.hidden.txt`);
  expect(recent).not.toContain("/etc/hosts.txt");
  expect(recent.length).toBeLessThanOrEqual(8);
});

test("prefs extension only adds line wrapping when asked", () => {
  const off = prefsFor({ lineNumbers: false, highlightLine: false, wrap: false, rightMargin: false }) as unknown[];
  const on = prefsFor({ lineNumbers: true, highlightLine: true, wrap: true, rightMargin: true }) as unknown[];
  expect(off[0]).toEqual([]);
  expect(on[0]).not.toEqual([]);
});
