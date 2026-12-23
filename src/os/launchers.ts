// Launchers on the desktop, tied to the app list: which app a .desktop file starts, and making one for an app.
import { appById, APPS, type AppDef } from "../apps/registry";
import { entryField, entryText } from "../lib/desktopEntry";
import { EXECUTABLES } from "./executables";
import { HOME, write, type Fs, type FsNode } from "./fs";

/** The app a launcher's `Exec=` line starts, and what it passes on. */
export function appOfLauncher(node: FsNode): { app: AppDef; args: string[] } | undefined {
  const [command = "", ...args] = (entryField(node, "Exec") ?? "").split(/\s+/).filter((word) => !/^%\w$/.test(word));
  const app = APPS.find(({ id }) => EXECUTABLES[id] === command.split("/").pop());
  return app && { app, args };
}

export const launcherPath = (appId: string) => `${HOME}/Desktop/${EXECUTABLES[appId] ?? appId}.desktop`;

/** Puts a ready-to-use launcher for an app on the desktop. */
export function withLauncher(fs: Fs, appId: string): Fs {
  const app = appById(appId);
  if (!app || fs[`${HOME}/Desktop`]?.type !== "dir") return fs;
  const path = launcherPath(appId);
  const text = entryText({
    name: app.name,
    comment: app.description,
    command: EXECUTABLES[appId] ?? appId,
    icon: app.id,
  });
  const next = write(fs, path, text);
  return { ...next, [path]: { ...next[path]!, exec: true } };
}

/** On the desktop of a fresh install. */
export const DESKTOP_APPS = [
  "firefox",
  "thunderbird",
  "files",
  "terminal",
  "text-editor",
  "libreoffice-writer",
  "libreoffice-calc",
  "rhythmbox",
  "camera",
  "calculator",
  "calendar",
  "weather",
  "maps",
  "app-center",
  "settings",
  "solitaire",
  "mahjongg",
];
