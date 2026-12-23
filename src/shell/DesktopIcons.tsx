// Desktop icons as Ubuntu's Desktop Icons NG draws them: Home, Trash and the files of ~/Desktop on a grid that fills
// up from a corner (desktopGrid.ts). Click, Ctrl+click and a rubber band select; the selection drags as a group within
// the desktop, into Files windows, folders and the Trash, and files dropped here land under the pointer. Arrow keys,
// typing (find), the usual file shortcuts, undo and arranging work too.
import { lazy, Suspense, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { acceptsPaths, dragPaths, draggedPaths, dropPaths } from "../apps/files/dnd";
import { canRedo, canUndo, record, redo, undo, undoable } from "../apps/files/undo";
import { isTrusted, LAUNCHER_MIME } from "../lib/desktopEntry";
import { TRASH, mkdir, mv, trash, trashed, uniqueName } from "../os/fs";
import { ICONS, fileIcon } from "../os/icons";
import { createIn, newDocumentItem, openPath, pasteInto, runProgram } from "../os/launch";
import { launcherPath, withLauncher } from "../os/launchers";
import { toggle, tryFs, useOS, type MenuItem } from "../os/store";
import { track, useWorkArea } from "../os/useDragResize";
import { download, extract, pickFiles } from "../os/transfer";
import { focusedWindow } from "../os/windows";
import {
  arrange,
  byPosition,
  DESKTOP,
  desktopPaths,
  gridFor,
  isSpecial,
  labelOf,
  layoutFor,
  moveBy,
  neighbour,
  putAt,
  sortIcons,
  type Box,
  type IconOrder,
  type Layout,
  type Point,
} from "./desktopGrid";
import type { DesktopDialog } from "./DesktopDialogs";
import { RenameField } from "./RenameField";

const DesktopDialogs = lazy(() => import("./DesktopDialogs"));

const ORDERS: [label: string, order: IconOrder][] = [
  ["Sort by Name", "name"],
  ["Sort by Name Descending", "descendingname"],
  ["Sort by Modified Time", "modifiedtime"],
  ["Sort by Type", "kind"],
  ["Sort by Size", "size"],
];

/** The browser's drag picture shows one icon; a group gets a picture of all of them. */
function groupPicture(event: React.DragEvent<HTMLElement>, elements: HTMLElement[]) {
  if (elements.length < 2) return;
  const boxes = elements.map((el) => el.getBoundingClientRect());
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const picture = document.createElement("div");
  Object.assign(picture.style, {
    position: "fixed",
    left: "-9999px",
    top: "0",
    width: `${Math.max(...boxes.map((box) => box.right)) - left}px`,
    height: `${Math.max(...boxes.map((box) => box.bottom)) - top}px`,
  });
  elements.forEach((el, index) => {
    const copy = el.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, { left: `${boxes[index]!.left - left}px`, top: `${boxes[index]!.top - top}px` });
    picture.append(copy);
  });
  document.body.append(picture);
  event.dataTransfer.setDragImage(picture, event.clientX - left, event.clientY - top);
  setTimeout(() => picture.remove());
}

export function DesktopIcons() {
  const fs = useOS((state) => state.fs);
  const positions = useOS((state) => state.iconPositions);
  const settings = useOS((state) => state.settings);
  const clipboard = useOS((state) => state.clipboard);
  const idle = useOS((state) => !focusedWindow(state) && state.overlay === "none" && !state.locked);
  const area = useWorkArea();
  const root = useRef<HTMLDivElement>(null);
  /** The icons being dragged and where the pointer took them. */
  const dragging = useRef<{ paths: string[]; from: Point } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<{ path: string; before: typeof fs } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  /** The cells the dragged icons would get. */
  const [targets, setTargets] = useState<Point[]>([]);
  const [dialog, setDialog] = useState<DesktopDialog | null>(null);
  const iconSize = settings.desktopIconSize;
  const grid = gridFor(area, iconSize, settings.desktopCorner);
  const layout = layoutFor(grid, fs, settings, positions);
  const paths = desktopPaths(fs, settings);

  // With no window in front the desktop has the keyboard, as in GNOME.
  useEffect(() => {
    if (idle && document.activeElement === document.body) root.current?.focus({ preventScroll: true });
  }, [idle]);

  const save = (next: Layout) => useOS.getState().setIconPositions(Object.fromEntries(next));
  /** The layout after a change of the files; `point` is where new ones go. */
  const settleNew = (known: string[], point: Point) => {
    const state = useOS.getState();
    const added = desktopPaths(state.fs, state.settings).filter((path) => !known.includes(path));
    if (!added.length) return [];
    save(putAt(grid, layoutFor(grid, state.fs, state.settings, state.iconPositions), added, point));
    return added;
  };
  /** Runs something that adds files, puts them at `point` and selects them. */
  const adding = (point: Point, run: () => unknown) => {
    const finish = () => {
      const added = settleNew(paths, point);
      if (added.length) setSelected(added);
      return added;
    };
    const result = run();
    if (result instanceof Promise) void result.then(finish);
    return finish();
  };

  const startRename = (path: string) => setRenaming({ path, before: useOS.getState().fs });
  const createAt = (point: Point, kind: "dir" | "file", template?: string) => {
    const [path] = adding(point, () => undoable(() => createIn(DESKTOP, kind, template)));
    if (path) startRename(path);
  };
  const moveToTrash = (group: string[]) => {
    const own = group.filter((path) => !isSpecial(path));
    if (own.length) undoable(() => tryFs((next) => own.reduce(trash, next), "Move to Trash"));
    setSelected([]);
  };
  const paste = (point: Point) => adding(point, () => undoable(() => pasteInto(DESKTOP)));
  const copy = (group: string[], cut: boolean) => {
    const files = group.filter((path) => (cut ? !isSpecial(path) : path !== TRASH));
    if (files.length) useOS.getState().setClipboard({ paths: files, cut });
  };
  /** The middle of an icon's cell, where things made from it go. */
  const middleOf = (path: string): Point => {
    const cell = layout.get(path) ?? { x: grid.x, y: grid.y };
    return { x: cell.x + grid.w / 2, y: cell.y + grid.h / 2 };
  };
  const reorder = (order: string[], sortSpecial = settings.desktopSortSpecial) =>
    save(arrange(grid, order, sortSpecial ? {} : Object.fromEntries(layout)));

  function iconMenu(group: string[]): MenuItem[] {
    const { setOpenWith, openApp } = useOS.getState();
    const single = group.length === 1 ? group[0]! : null;
    const node = single ? fs[single] : undefined;
    const special = group.some(isSpecial);
    const files = group.filter((path) => fs[path]?.type === "file");
    const count = (one: string, many: string) => `${group.length} ${group.length === 1 ? one : many}`;
    return [
      { label: group.length > 1 ? "Open All…" : "Open", action: () => group.forEach((path) => openPath(path)) },
      ...(node?.type === "file" ? [{ label: "Open With Other Application", action: () => setOpenWith(single) }] : []),
      ...(node?.exec && !isTrusted(node)
        ? (["separator", { label: "Run as a Program", action: () => runProgram(single!) }] as const)
        : []),
      ...(special
        ? []
        : ([
            "separator",
            { label: "Cut", action: () => copy(group, true) },
            { label: "Copy", action: () => copy(group, false) },
            ...(single && !isTrusted(node) ? [{ label: "Rename…", action: () => startRename(single) }] : []),
            "separator",
            { label: "Move to Trash", action: () => moveToTrash(group) },
            "separator",
            ...(node?.mime === LAUNCHER_MIME
              ? ([
                  {
                    label: node.exec ? "Don't Allow Launching" : "Allow Launching",
                    action: () =>
                      useOS.getState().updateFs((next) => ({ ...next, [single!]: { ...node, exec: !node.exec } })),
                  },
                  "separator",
                ] satisfies MenuItem[])
              : []),
            ...(node?.mime === "application/zip"
              ? [
                  { label: "Extract Here", action: () => adding(middleOf(single!), () => extract(single!)) },
                  { label: "Extract To…", action: () => setDialog({ kind: "extract", paths: group }) },
                ]
              : []),
            {
              label: `Compress ${files.length ? count("file", "files") : count("folder", "folders")}`,
              action: () => setDialog({ kind: "compress", paths: group }),
            },
            {
              label: `New Folder with ${count("item", "items")}`,
              action: () => {
                const path = `${DESKTOP}/${uniqueName(fs, DESKTOP, "New Folder")}`;
                const point = middleOf(group[0]!);
                adding(point, () =>
                  undoable(() =>
                    tryFs((next) => group.reduce((acc, item) => mv(acc, item, path), mkdir(next, path)), "New Folder"),
                  ),
                );
                startRename(path);
              },
            },
            { label: "Download to Your Computer", action: () => void download(group) },
          ] satisfies MenuItem[])),
      ...(single === TRASH
        ? ([
            "separator",
            {
              label: "Empty Trash",
              disabled: !trashed(fs).length,
              action: () => setDialog({ kind: "empty-trash" }),
            },
          ] satisfies MenuItem[])
        : []),
      "separator",
      ...(single && single !== TRASH
        ? [{ label: "Properties", action: () => setDialog({ kind: "properties", paths: group }) }]
        : []),
      ...(special ? [] : [{ label: single ? "Show in Files" : "Show All in Files", action: () => openPath(DESKTOP) }]),
      ...(node?.type === "dir" && single !== TRASH
        ? [{ label: "Open in Terminal", action: () => openApp("terminal", { args: [single!], newWindow: true }) }]
        : []),
    ];
  }

  function desktopMenu(point: Point): MenuItem[] {
    const { openApp, setSetting } = useOS.getState();
    const { desktopKeepArranged: keep, desktopSortSpecial: special, desktopOrder } = settings;
    return [
      { label: "New Folder", action: () => createAt(point, "dir") },
      newDocumentItem((template) => createAt(point, "file", template)),
      "separator",
      { label: "Paste", disabled: !clipboard, action: () => paste(point) },
      ...(canUndo() ? [{ label: "Undo", action: undo }] : []),
      ...(canRedo() ? [{ label: "Redo", action: redo }] : []),
      { label: "Import from Your Computer…", action: () => adding(point, () => pickFiles(DESKTOP)) },
      "separator",
      { label: "Select All", action: () => setSelected(paths) },
      "separator",
      { label: "Arrange Icons", disabled: keep, action: () => reorder(byPosition(grid, layout)) },
      {
        label: "Arrange By…",
        items: [
          {
            label: "Keep Arranged…",
            checked: keep,
            action: () => {
              save(layout); // where they are now is where they stay when it is switched off
              setSetting("desktopKeepArranged", !keep);
            },
          },
          {
            label: "Sort Home/Drives/Trash…",
            checked: special,
            action: () => {
              setSetting("desktopSortSpecial", !special);
              reorder(sortIcons(fs, paths, desktopOrder), !special);
            },
          },
          "separator",
          ...ORDERS.map(([label, order]) => ({
            label,
            checked: order === desktopOrder,
            action: () => {
              setSetting("desktopOrder", order);
              reorder(sortIcons(fs, paths, order));
            },
          })),
        ],
      },
      "separator",
      { label: "Show Desktop in Files", action: () => openPath(DESKTOP) },
      { label: "Open in Terminal", action: () => openApp("terminal", { args: [DESKTOP], newWindow: true }) },
      "separator",
      { label: "Change Background…", action: () => openApp("settings", { args: ["background"] }) },
      "separator",
      { label: "Desktop Icons Settings", action: () => openApp("settings", { args: ["ubuntu-desktop"] }) },
      { label: "Display Settings", action: () => openApp("settings", { args: ["displays"] }) },
    ];
  }

  const iconElements = () => [...root.current!.querySelectorAll<HTMLElement>("[data-desktop-path]")];

  /** Rubber-band selection on empty desktop; Ctrl adds to the current selection. */
  function startBox(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    const additive = event.ctrlKey || event.shiftKey ? selected : [];
    setSelected(additive);
    const start = { x: event.clientX, y: event.clientY };
    const icons = iconElements().map((el) => [el.dataset.desktopPath!, el.getBoundingClientRect()] as const);
    track(
      event,
      4,
      (dx, dy) => {
        const next = {
          x: Math.min(start.x, start.x + dx),
          y: Math.min(start.y, start.y + dy),
          w: Math.abs(dx),
          h: Math.abs(dy),
        };
        setBox(next);
        const hits = icons.filter(
          ([, r]) => r.left < next.x + next.w && r.right > next.x && r.top < next.y + next.h && r.bottom > next.y,
        );
        setSelected([...new Set([...additive, ...hits.map(([path]) => path)])]);
      },
      () => setBox(null),
    );
  }

  /** Where the dragged icons, or files from elsewhere, would land. */
  function landing(event: React.DragEvent): Layout {
    const at = { x: event.clientX, y: event.clientY };
    const moving = dragging.current;
    if (!moving) return putAt(grid, layout, [""], at);
    return moveBy(grid, layout, moving.paths, { x: at.x - moving.from.x, y: at.y - moving.from.y });
  }
  /** An app dragged here from the dock leaves a launcher. */
  const bringsApp = (event: React.DragEvent) => event.dataTransfer.types.includes("application/x-app");
  function onDragOver(event: React.DragEvent) {
    if (!acceptsPaths(event) && !bringsApp(event)) return;
    event.preventDefault();
    const over = (event.target as HTMLElement).closest<HTMLElement>("[data-desktop-path]")?.dataset.desktopPath;
    const next = landing(event);
    const intoFolder = over && fs[over]?.type === "dir" && !dragging.current?.paths.includes(over);
    const wanted = intoFolder ? [] : (dragging.current?.paths ?? [""]).flatMap((path) => next.get(path) ?? []);
    if (JSON.stringify(wanted) !== JSON.stringify(targets)) setTargets(wanted);
  }
  function onDrop(event: React.DragEvent) {
    const appId = event.dataTransfer.getData("application/x-app");
    if (appId) {
      event.preventDefault();
      const point = { x: event.clientX, y: event.clientY };
      if (fs[launcherPath(appId)]) save(putAt(grid, layout, [launcherPath(appId)], point));
      else adding(point, () => tryFs((next) => withLauncher(next, appId), "Add to Desktop"));
      return endDrag();
    }
    const files = draggedPaths(event);
    const moved = files.length > 0 && files.every((path) => layout.has(path));
    if (moved) {
      event.preventDefault();
      const point = { x: event.clientX, y: event.clientY };
      save(dragging.current ? landing(event) : putAt(grid, layout, files, point));
    } else adding({ x: event.clientX, y: event.clientY }, () => dropPaths(event, DESKTOP));
    endDrag();
  }
  function endDrag() {
    dragging.current = null;
    setTargets([]);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.defaultPrevented || event.metaKey || (event.target as HTMLElement).tagName === "INPUT") return;
    const { key, ctrlKey: ctrl, shiftKey: shift, altKey: alt } = event;
    const own = selected.filter((path) => !isSpecial(path));
    const single = selected.length === 1 ? selected[0]! : null;
    const center = { x: area.x + area.w / 2, y: area.y + area.h / 2 };
    const act = (): unknown => {
      if (ctrl && !alt)
        switch (key.toLowerCase()) {
          case "z":
            return shift ? redo() : undo();
          case "c":
            return copy(selected, false);
          case "x":
            return copy(selected, true);
          case "v":
            return paste(single ? middleOf(single) : center);
          case "a":
            return setSelected(paths);
          case "f":
            return setDialog({ kind: "find", text: "" });
          case "n":
            return shift ? createAt(center, "dir") : false;
          default:
            return false;
        }
      if (key === "Enter") {
        if (alt) return own[0] && setDialog({ kind: "properties", paths: own });
        return selected.forEach((path) => openPath(path));
      }
      if (alt) return false;
      if (key === "Delete") return shift && own.length ? setDialog({ kind: "delete", paths: own }) : moveToTrash(own);
      if (key === "F2") return single && !isSpecial(single) && !isTrusted(fs[single]) && startRename(single);
      if (key === "Escape") return setSelected([]);
      if (key.startsWith("Arrow")) {
        const from = byPosition(grid, layout).find((path) => !selected.length || selected.includes(path));
        if (!from) return;
        const next = selected.length ? neighbour(layout, from, key) : from;
        iconElements()
          .find((el) => el.dataset.desktopPath === next)
          ?.focus({ preventScroll: true });
        return setSelected([next]);
      }
      // Any other character starts a search, as in Files.
      if (key.length === 1 && key !== " ") {
        const text = key.toLowerCase();
        if (paths.some((path) => labelOf(fs, path).toLowerCase().includes(text)))
          setDialog({ kind: "find", text: key });
        return;
      }
      return false;
    };
    if (act() !== false) event.preventDefault();
  }

  return (
    <>
      <div
        ref={root}
        tabIndex={-1}
        className="absolute inset-0 outline-none"
        onPointerDown={startBox}
        onKeyDown={onKeyDown}
        onContextMenu={(e) =>
          e.target === e.currentTarget && useOS.getState().openMenu(e, desktopMenu({ x: e.clientX, y: e.clientY }))
        }
        onDragOver={onDragOver}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setTargets([])}
        onDragEnd={endDrag}
        onDrop={onDrop}
      >
        {targets.map((cell) => (
          <div
            key={`${cell.x},${cell.y}`}
            data-drop-place
            className="pointer-events-none absolute rounded-lg border border-white/50 bg-white/25"
            style={{ left: cell.x + 2, top: cell.y + 2, width: grid.w - 4, height: grid.h - 4 }}
          />
        ))}
        {paths.map((path) => {
          const node = fs[path]!;
          const position = layout.get(path)!;
          const icon = path === TRASH ? (trashed(fs).length ? ICONS["trash-full"] : ICONS.trash) : fileIcon(path, node);
          const label = labelOf(fs, path);
          const active = selected.includes(path);
          const editing = renaming?.path === path;
          const cut = clipboard?.cut && clipboard.paths.includes(path);
          return (
            <div
              key={path}
              role="button"
              tabIndex={-1}
              data-desktop-path={path}
              aria-label={label}
              aria-pressed={active}
              draggable={!editing}
              className={`absolute flex flex-col items-center gap-0.5 rounded-lg p-1 text-center text-white outline-none ${active ? "z-10 bg-accent/40 ring-1 ring-accent" : "hover:bg-white/10"} ${cut ? "opacity-50" : ""}`}
              style={{ left: position.x + 2, top: position.y + 2, width: grid.w - 4 }}
              onPointerDown={(e) => {
                if (e.button !== 0 || editing) return;
                if (e.ctrlKey || e.shiftKey) setSelected(toggle(selected, path));
                else if (!active) setSelected([path]);
              }}
              onClick={(e) => !e.ctrlKey && !e.shiftKey && setSelected([path])}
              onDoubleClick={() => !editing && openPath(path)}
              onDragStart={(e) => {
                const group = active ? selected : [path];
                dragging.current = { paths: group, from: { x: e.clientX, y: e.clientY } };
                dragPaths(e, group);
                groupPicture(
                  e,
                  iconElements().filter((el) => group.includes(el.dataset.desktopPath!)),
                );
              }}
              onDrop={(e) => {
                if (node.type !== "dir" || dragging.current?.paths.includes(path)) return;
                dropPaths(e, path);
                endDrag();
              }}
              onContextMenu={(e) => {
                const group = active ? selected : [path];
                setSelected(group);
                useOS.getState().openMenu(e, iconMenu(group));
              }}
            >
              <img
                src={icon}
                alt=""
                draggable={false}
                className="pointer-events-none object-contain drop-shadow"
                style={{ width: iconSize, height: iconSize }}
              />
              {editing ? (
                <RenameField
                  path={path}
                  onDone={(renamed) => {
                    setRenaming(null);
                    if (renamed) {
                      record(renaming.before);
                      save(new Map([...layout].map(([key, cell]) => [key === path ? renamed : key, cell])));
                      setSelected([renamed]);
                    }
                    root.current?.focus({ preventScroll: true });
                  }}
                />
              ) : (
                <span
                  className={`max-w-full text-xs leading-tight [overflow-wrap:anywhere] [text-shadow:0_1px_2px_rgb(0_0_0/0.9)] ${active ? "" : "line-clamp-2"}`}
                >
                  {label}
                </span>
              )}
            </div>
          );
        })}
        {box && (
          <div
            className="pointer-events-none absolute z-20 rounded-sm border border-accent bg-accent/20"
            style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
          />
        )}
      </div>
      {dialog && (
        <Suspense>
          <DesktopDialogs
            dialog={dialog}
            onSelect={setSelected}
            onClose={() => {
              setDialog(null);
              root.current?.focus({ preventScroll: true });
            }}
          />
        </Suspense>
      )}
    </>
  );
}
