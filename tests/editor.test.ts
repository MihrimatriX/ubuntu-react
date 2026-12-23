import { expect, test } from "bun:test";
import { HOME, write } from "../src/os/fs";
import { seedFs } from "../src/os/seed";
import { loadText, recentDocuments, statisticsOf } from "../src/apps/editor/documents";
import { LANGUAGES, languageName, languageOf } from "../src/apps/editor/languages";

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
  expect(recent.length).toBeLessThanOrEqual(12);
});

test("the document type follows the file name, and every type loads", () => {
  expect(languageName(`${HOME}/.bashrc`)).toBe("sh");
  expect(languageName("/etc/os-release")).toBe(".ini");
  expect(languageName("/a/Dockerfile")).toBe("Dockerfile");
  expect(languageName("/a/notes.xyz")).toBe("Plain Text");
  for (const { label } of LANGUAGES) expect(languageOf(label)).toBeDefined();
});

test("statistics count words and characters of any script", () => {
  expect(statisticsOf("Merhaba dünya!\nit's 2 😀\n")).toEqual({ lines: 3, words: 4, characters: 24, letters: 19 });
  expect(statisticsOf("")).toEqual({ lines: 0, words: 0, characters: 0, letters: 0 });
});

test("files that are not text are refused", async () => {
  const node = { type: "file" as const, mtime: 0, size: 1 };
  expect(loadText({ ...node, content: "plain" })).toBe("plain");
  expect(loadText({ ...node, content: "a\0b" })).toBeNull();
  expect(await loadText({ ...node, mime: "image/png", content: "data:image/png;base64,iVBORw0KGgoAAA==" })).toBeNull();
});
