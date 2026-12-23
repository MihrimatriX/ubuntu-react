// HTML5 drag-and-drop of VFS paths between Files windows, the sidebar and the desktop. Dropping moves
// (Ctrl copies); dropping onto Trash trashes. Moves into the same folder or into themselves are skipped.
// Files dragged in from the real computer are imported.
import type { DragEvent } from "react";
import { HOME, TRASH, cp, dirname, mv, trash } from "../../os/fs";
import { tryFs } from "../../os/store";
import { hasRealFiles, importDrop } from "../../os/transfer";
import { undoable } from "./undo";

const TYPE = "application/x-vfs-paths";

export function dragPaths(event: DragEvent, paths: string[]) {
  event.dataTransfer.setData(TYPE, JSON.stringify(paths));
  event.dataTransfer.effectAllowed = "copyMove";
}

export const acceptsPaths = ({ dataTransfer }: DragEvent) =>
  dataTransfer.types.includes(TYPE) || hasRealFiles(dataTransfer);

/** The paths of a drop; empty for files of the real computer, and before the drop, when browsers hide them. */
export const draggedPaths = (event: DragEvent) => JSON.parse(event.dataTransfer.getData(TYPE) || "[]") as string[];

/** Drops into `dir`; the promise of an import resolves when its files are there. */
export function dropPaths(event: DragEvent, dir: string): Promise<unknown> | undefined {
  const dragged = draggedPaths(event);
  if (!dragged.length && !hasRealFiles(event.dataTransfer)) return;
  event.preventDefault();
  event.stopPropagation();
  if (!dragged.length) return dir === TRASH ? undefined : importDrop(dir, event.dataTransfer);
  // The desktop's Home and Trash icons stay what they are, wherever they are dropped.
  const paths = dragged.filter(
    (path) => path !== HOME && path !== TRASH && dirname(path) !== dir && !`${dir}/`.startsWith(`${path}/`),
  );
  if (!paths.length) return;
  undoable(() =>
    tryFs(
      (fs) =>
        paths.reduce(
          (next, path) =>
            dir === TRASH ? trash(next, path) : event.ctrlKey ? cp(next, path, dir, true) : mv(next, path, dir),
          fs,
        ),
      "Move",
    ),
  );
}
