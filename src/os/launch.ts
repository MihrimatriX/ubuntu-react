// xdg-open for the VFS: directories open in Files, files in the first app whose `opens` matches their
// MIME type, anything else raises the shared "Open With" dialog. Used by Desktop, Files, Overview and the shell.
import { appById, appForMime } from "../apps/registry";
import { isTrusted, LAUNCHER_MIME } from "../lib/desktopEntry";
import { basename, cp, dirname, HOME, list, mkdir, mv, rm, uniqueName, write, type Fs, type FsNode } from "./fs";
import { appOfLauncher, launcherPath, withLauncher } from "./launchers";
import { installedApps, notify, tryFs, useOS, type MenuItem } from "./store";

/** Starts the app of a .desktop file, if it may. */
function startLauncher(node: FsNode) {
  const os = useOS.getState();
  if (!isTrusted(node))
    return void notify({
      title: "Untrusted Desktop File",
      body: "This .desktop file is not trusted, it can not be launched. To enable launching, right-click it, then choose “Allow Launching”.",
    });
  const target = appOfLauncher(node);
  if (target && installedApps(os.settings.snaps).includes(target.app))
    return void os.openApp(target.app.id, target.args.length ? { args: target.args } : {});
  notify({ title: "Broken Desktop File", body: "This .desktop file points to a program that is not installed." });
}

/** Puts an app's launcher on the desktop, or takes it away again. */
export function toggleLauncher(appId: string) {
  const path = launcherPath(appId);
  if (useOS.getState().fs[path]) tryFs((fs) => rm(fs, path), "Remove from Desktop");
  else tryFs((fs) => withLauncher(fs, appId), `Add ${appById(appId)?.name} to Desktop`);
}

export function openPath(path: string, appId?: string): void {
  const os = useOS.getState();
  const node = os.fs[path];
  if (!node) return void notify({ title: "Could not open", body: `${path}: No such file or directory` });
  if (appId) return void os.openApp(appId, { filePath: path });
  if (node.type === "dir") return void os.openApp("files", { filePath: path });
  if (node.mime === LAUNCHER_MIME) return startLauncher(node);
  // Files has no archive viewer: opening one unpacks it next to itself.
  if (node.mime === "application/zip") return void import("./transfer").then(({ extract }) => extract(path));
  const app = appForMime(node.mime ?? "", os.settings.defaultApps);
  if (app) os.openApp(app.id, { filePath: path });
  else os.setOpenWith(path);
}

/** Pastes the clipboard into `dir`: copies get a unique name, cuts are moved and clear the clipboard. */
export function pasteInto(dir: string): void {
  const { clipboard, setClipboard } = useOS.getState();
  if (!clipboard) return;
  const ok = tryFs(
    (fs) =>
      clipboard.paths.reduce((next, src) => {
        if (clipboard.cut)
          return dirname(src) === dir ? next : mv(next, src, `${dir}/${uniqueName(next, dir, basename(src))}`);
        return cp(next, src, `${dir}/${uniqueName(next, dir, basename(src))}`, true);
      }, fs),
    "Paste",
  );
  if (ok && clipboard.cut) setClipboard(null);
}

/** Creates "New Folder" / "Untitled Document" or a copy of `template` (uniquely named) in `dir`; returns its path. */
export function createIn(dir: string, kind: "dir" | "file", template?: string): string | undefined {
  const title = template ? basename(template) : kind === "dir" ? "New Folder" : "Untitled Document";
  const path = `${dir === "/" ? "" : dir}/${uniqueName(useOS.getState().fs, dir, title)}`;
  const create = (fs: Fs) =>
    template ? cp(fs, template, path) : kind === "dir" ? mkdir(fs, path) : write(fs, path, "");
  return tryFs(create, "Create") ? path : undefined;
}

/** "New Document": an empty one, or a copy of one of the files in ~/Templates. */
export function newDocumentItem(create: (template?: string) => void, disabled = false): MenuItem {
  const { fs } = useOS.getState();
  const dir = `${HOME}/Templates`;
  const templates =
    fs[dir]?.type === "dir" ? list(fs, dir).filter((name) => fs[`${dir}/${name}`]?.type === "file") : [];
  if (!templates.length) return { label: "New Document", disabled, action: () => create() };
  return {
    label: "New Document",
    disabled,
    items: [
      { label: "Empty Document", action: () => create() },
      "separator",
      ...templates.map((name) => ({ label: name, action: () => create(`${dir}/${name}`) })),
    ],
  };
}

/** Runs an executable script in a terminal of its own. */
export const runProgram = (path: string) =>
  useOS.getState().openApp("terminal", { args: [dirname(path), `./${basename(path)}`], newWindow: true });

/** Renames in place; empty names, "/" and clashes are rejected with a notification. */
export function renamePath(path: string, name: string): boolean {
  const trimmed = name.trim();
  const target = `${dirname(path) === "/" ? "" : dirname(path)}/${trimmed}`;
  const problem = trimmed.includes("/")
    ? "File names cannot contain “/”."
    : useOS.getState().fs[target]
      ? `“${trimmed}” already exists.`
      : "";
  if (!trimmed || trimmed === basename(path)) return false;
  if (problem) {
    notify({ title: "Rename failed", body: problem });
    return false;
  }
  return tryFs((fs) => mv(fs, path, target), "Rename");
}
