// The app icons on the desktop.
import { afterEach, expect, test } from "bun:test";
import { APPS } from "../src/apps/registry";
import { entryField, isTrusted, LAUNCHER_MIME } from "../src/lib/desktopEntry";
import { EXECUTABLES } from "../src/os/executables";
import { basename, HOME, write } from "../src/os/fs";
import { fileIcon, ICONS } from "../src/os/icons";
import { openPath, toggleLauncher } from "../src/os/launch";
import { appOfLauncher, DESKTOP_APPS, launcherPath, withLauncher } from "../src/os/launchers";
import { searchAll } from "../src/os/search";
import { useOS } from "../src/os/store";
import { labelOf } from "../src/shell/desktopGrid";

const os = () => useOS.getState();
afterEach(() => os().resetSystem());

test("a fresh desktop has a launcher for every app of the list, each with a name, an icon and its app", () => {
  for (const id of DESKTOP_APPS) {
    const path = launcherPath(id);
    const node = os().fs[path]!;
    const app = APPS.find((candidate) => candidate.id === id)!;
    expect(isTrusted(node)).toBe(true);
    expect(appOfLauncher(node)!.app).toBe(app);
    expect(labelOf(os().fs, path)).toBe(app.name);
    expect(fileIcon(path, node)).toBe(app.icon);
  }
});

test("every app has a command of its own", () => {
  const commands = APPS.map(({ id }) => EXECUTABLES[id] ?? id);
  expect(new Set(commands).size).toBe(APPS.length);
});

test("double-click starts the app, but not before launching is allowed", () => {
  const path = launcherPath("maps");
  openPath(path);
  expect(os().windows.map(({ appId }) => appId)).toEqual(["maps"]);
  os().closeWindow(os().windows[0]!.id);
  os().updateFs((fs) => ({ ...fs, [path]: { ...fs[path]!, exec: false } }));
  expect(labelOf(os().fs, path)).toBe(basename(path));
  expect(fileIcon(path, os().fs[path]!)).not.toBe(ICONS.maps);
  openPath(path);
  expect(os().windows).toHaveLength(0);
  expect(os().notes[0]!.title).toBe("Untrusted Desktop File");
});

test("the Dock's menu puts a launcher on the desktop and takes it away again", () => {
  toggleLauncher("maps");
  expect(os().fs[launcherPath("maps")]).toBeUndefined();
  toggleLauncher("maps");
  expect(isTrusted(os().fs[launcherPath("maps")])).toBe(true);
});

test("a launcher written by hand needs permission and may pass arguments on", () => {
  const path = `${HOME}/Desktop/news.desktop`;
  const fs = write(
    os().fs,
    path,
    "[Desktop Entry]\nName=News\nExec=/usr/bin/firefox https://ubuntu.com %U\nIcon=firefox\n",
  );
  expect(fs[path]!.mime).toBe(LAUNCHER_MIME);
  expect(isTrusted(fs[path])).toBe(false);
  expect(entryField(fs[path]!, "Name")).toBe("News");
  expect(appOfLauncher(fs[path]!)).toMatchObject({ app: { id: "firefox" }, args: ["https://ubuntu.com"] });
  expect(Object.keys(withLauncher(fs, "nope"))).toEqual(Object.keys(fs));
});

test("search puts names before keywords: “calc” is Calculator, then LibreOffice Calc", () => {
  const names = (query: string) => searchAll(query, APPS, {}).apps.map((app) => app.id);
  expect(names("calc").slice(0, 2)).toEqual(["calculator", "libreoffice-calc"]);
  expect(names("files")[0]).toBe("files");
  expect(names("m").slice(0, 3).sort()).toEqual(["mahjongg", "maps", "mines"]);
});
