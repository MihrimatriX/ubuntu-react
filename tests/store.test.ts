import { beforeEach, describe, expect, test } from "bun:test";
import { HOME, read, write } from "../src/os/fs";
import { DESKTOP_APPS } from "../src/os/launchers";
import { defaultSettings } from "../src/os/settings";
import { installedApps, tryFs, useOS } from "../src/os/store";
import { placePinned } from "../src/shell/Dock";
import { DEFAULT_WALLPAPER } from "../src/os/wallpapers";
import { compactWorkspaces, focusedWindow, workspaceCount } from "../src/os/windows";

const os = () => useOS.getState();

beforeEach(() => {
  useOS.setState({ windows: [], workspace: 0, notes: [], toasts: [] });
  os().resetSystem();
});

describe("windows", () => {
  test("open focuses the new window; closing refocuses the next one", () => {
    const first = os().openApp("terminal")!;
    const second = os().openApp("terminal")!;
    expect(focusedWindow(os())?.id).toBe(second);
    os().focusWindow(first);
    expect(focusedWindow(os())?.id).toBe(first);
    os().closeWindow(first);
    expect(focusedWindow(os())?.id).toBe(second);
  });

  test("singleInstance apps are reused", () => {
    const first = os().openApp("settings");
    expect(os().openApp("settings")).toBe(first);
    expect(os().windows).toHaveLength(1);
  });

  test("dock click cycle: open → minimize when focused → restore", () => {
    os().activateApp("files");
    const [win] = os().windows;
    expect(focusedWindow(os())?.id).toBe(win!.id);
    os().activateApp("files");
    expect(os().windows[0]!.minimized).toBe(true);
    expect(focusedWindow(os())).toBeUndefined();
    os().activateApp("files");
    expect(focusedWindow(os())?.id).toBe(win!.id);
    expect(os().windows).toHaveLength(1);
  });

  test("dock click on an unfocused app focuses instead of minimizing", () => {
    os().openApp("files");
    os().openApp("terminal");
    os().activateApp("files");
    expect(focusedWindow(os())?.appId).toBe("files");
  });

  test("activating a focused app with several windows cycles through them", () => {
    const first = os().openApp("files", { newWindow: true })!;
    const second = os().openApp("files", { newWindow: true })!;
    os().activateApp("files");
    expect(focusedWindow(os())?.id).toBe(first);
    os().activateApp("files");
    expect(focusedWindow(os())?.id).toBe(second);
    expect(os().windows.every((win) => !win.minimized)).toBe(true);
  });

  test("dragged dock icons take the target's place; new apps get pinned", () => {
    expect(placePinned(["a", "b", "c", "d"], "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(placePinned(["a", "b", "c", "d"], "d", "b")).toEqual(["a", "d", "b", "c"]);
    expect(placePinned(["a", "b"], "x", "b")).toEqual(["a", "x", "b"]);
    expect(placePinned(["a", "b"], "x")).toEqual(["a", "b", "x"]);
  });

  test("maximize toggles and moving resets snap state", () => {
    const id = os().openApp("terminal")!;
    os().toggleMaximize(id);
    expect(os().windows[0]!.state).toBe("max");
    os().moveWindow(id, { x: 1, y: 40, w: 300, h: 300 });
    expect(os().windows[0]!.state).toBe("normal");
  });
});

describe("workspaces", () => {
  test("there is always exactly one trailing empty workspace", () => {
    const id = os().openApp("terminal")!;
    expect(workspaceCount(os())).toBe(2);
    os().moveToWorkspace(id, 1);
    expect(workspaceCount(os())).toBe(3);
    os().switchWorkspace(1);
    os().closeWindow(id);
    expect(workspaceCount(os())).toBe(1);
  });
  test("compactWorkspaces removes gaps but keeps the active one", () => {
    const wins = [{ workspace: 0 }, { workspace: 3 }].map((w, i) => ({
      ...os().windows[0],
      id: `w${i}`,
      ...w,
    })) as never;
    const result = compactWorkspaces(wins, 2);
    expect(result.workspace).toBe(1);
    expect(result.windows.map((win) => win.workspace)).toEqual([0, 2]);
  });
});

describe("fs + notifications", () => {
  test("tryFs applies changes and reports Linux errors as notifications", () => {
    expect(tryFs((fs) => write(fs, `${HOME}/x.txt`, "hi"))).toBe(true);
    expect(read(os().fs, `${HOME}/x.txt`)).toBe("hi");
    expect(tryFs((fs) => write(fs, "/nope/x", ""), "Save")).toBe(false);
    expect(os().notes[0]).toMatchObject({ title: "Save failed", body: "No such file or directory" });
  });
  test("DND keeps notifications out of toasts", () => {
    os().setSetting("dnd", true);
    os().notify({ title: "quiet" });
    expect(os().notes).toHaveLength(1);
    expect(os().toasts).toHaveLength(0);
  });
  test("volume/brightness keys clamp the level and raise the OSD", () => {
    os().setSetting("volume", 95);
    os().showOsd("volume", 10);
    expect(os().osd).toEqual({ kind: "volume", value: 100 });
    os().showOsd("brightness", -500);
    expect(os().settings.brightness).toBe(10);
  });
  test("settings persist through the storage adapter", () => {
    os().setSetting("clock24", false);
    const saved = JSON.parse(localStorage.getItem("ubuntu-react")!);
    expect(saved.state.settings.clock24).toBe(false);
    expect(saved.version).toBe(3);
  });
});

describe("snaps", () => {
  test("installing adds an app once; removing closes its windows and unpins it", () => {
    const before = os().settings.snaps;
    os().installSnap("quadrapassel");
    os().installSnap("quadrapassel");
    expect(os().settings.snaps).toEqual([...before, "quadrapassel"]);
    expect(installedApps(os().settings.snaps).map((app) => app.id)).toContain("quadrapassel");
    os().openApp("quadrapassel");
    os().setSetting("pinned", ["files", "quadrapassel"]);
    os().removeSnap("quadrapassel");
    expect(os().windows).toHaveLength(0);
    expect(os().settings.pinned).toEqual(["files"]);
    expect(installedApps(os().settings.snaps).map((app) => app.id)).not.toContain("quadrapassel");
  });
});

describe("migration", () => {
  const migrate = (settings: object, fs = os().fs, version = 1) => {
    const { migrate: run, merge } = useOS.persist.getOptions();
    const saved = {
      fs,
      settings: { ...os().settings, ...settings },
      termHistory: ["ls"],
      hintShown: true,
      iconPositions: {},
    };
    return merge!(run!(saved as never, version), os());
  };
  test("old defaults move to Ubuntu's, changed settings and files stay", () => {
    const fs = write(
      write(os().fs, `${HOME}/mine.txt`, "keep"),
      `${HOME}/Pictures/Wallpapers/dawn.svg`,
      "/old/dawn.svg",
    );
    const next = migrate(
      {
        pinned: ["firefox", "files", "terminal", "text-editor", "settings"],
        wallpaper: "/old/dawn.svg",
        accent: "#123456",
      },
      fs,
    );
    expect(next.settings.pinned).toEqual(defaultSettings().pinned);
    expect(next.settings.wallpaper).toBe(DEFAULT_WALLPAPER);
    expect(next.settings.accent).toBe("#123456");
    expect(read(next.fs, `${HOME}/mine.txt`)).toBe("keep");
    expect(next.fs[`${HOME}/Pictures/Wallpapers/dawn.svg`]).toBeUndefined();
    expect(next.termHistory).toEqual(["ls"]);
  });
  test("a customised dock is left alone", () => {
    expect(migrate({ pinned: ["terminal"] }).settings.pinned).toEqual(["terminal"]);
  });
  test("version 2 gets the new apps: icons on the desktop, in the dock and among the snaps", () => {
    const old = Object.fromEntries(Object.entries(os().fs).filter(([path]) => !path.endsWith(".desktop")));
    const settings = { snaps: ["mines", "quadrapassel"], pinned: ["firefox", "files", "app-center", "help"] };
    const next = migrate(settings, write(old, `${HOME}/Desktop/mine.txt`, "keep"), 2);
    expect(Object.keys(next.fs).filter((path) => path.endsWith(".desktop"))).toHaveLength(DESKTOP_APPS.length);
    expect(read(next.fs, `${HOME}/Desktop/mine.txt`)).toBe("keep");
    expect(next.settings.pinned).toEqual(defaultSettings().pinned);
    expect(next.settings.snaps).toContain("quadrapassel");
    expect(next.settings.snaps).toContain("maps");
  });
});
