import { expect, test } from "bun:test";
import { APPS } from "../src/apps/registry";
import { HOME } from "../src/os/fs";
import { SHORTCUTS, comboOf } from "../src/os/keyboard";
import { seedFs } from "../src/os/seed";
import { providerResults, searchAll, searchDesktop } from "../src/os/search";
import { useOS } from "../src/os/store";

const key = (
  code: string,
  mods: Partial<Record<"ctrlKey" | "metaKey" | "altKey" | "shiftKey", boolean>> = {},
  value = "",
) => comboOf({ code, key: value, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test("comboOf normalizes physical keys in a fixed modifier order", () => {
  expect(key("KeyT", { ctrlKey: true, altKey: true })).toBe("Ctrl+Alt+T");
  expect(key("Tab", { altKey: true, shiftKey: true })).toBe("Alt+Shift+Tab");
  expect(key("ArrowUp", { metaKey: true })).toBe("Super+ArrowUp");
  expect(key("Backquote", { altKey: true })).toBe("Alt+`");
  expect(key("MetaLeft", { metaKey: true }, "Meta")).toBe("Super");
});

test("every shortcut has a distinct GNOME combo and alternative", () => {
  const combos = SHORTCUTS.flatMap((shortcut) => [shortcut.keys, shortcut.alt]);
  expect(new Set(combos).size).toBe(combos.length);
});

test("searchAll matches app names, keywords and VFS file names", () => {
  const fs = seedFs();
  expect(searchAll("term", APPS, fs).apps.map((app) => app.id)).toEqual(["terminal"]);
  expect(searchAll("wallpaper", APPS, fs).apps.map((app) => app.id)).toContain("settings");
  expect(searchAll("notes", APPS, fs).files).toEqual([`${HOME}/Documents/notes.md`]);
  expect(searchAll("  ", APPS, fs)).toEqual({ apps: [], files: [] });
});

test("apps contribute search results until Settings › Search turns them off", () => {
  const found = (query: string) => providerResults(query).map((result) => `${result.app}: ${result.title}`);
  expect(found("6*7")).toEqual(["calculator: 6*7 = 42"]);
  expect(found("night light")).toContain("settings: Displays");
  expect(found("tokyo")[0]).toMatch(/^clocks: Tokyo/);
  expect(found("2024")).toEqual([]);
  const { settings } = useOS.getState();
  const apps = (patch: object) => searchDesktop("6*7", APPS, seedFs(), { ...settings, ...patch }).more.length;
  expect([apps({}), apps({ searchOff: ["calculator"] }), apps({ searchApps: false })]).toEqual([1, 0, 0]);
});
