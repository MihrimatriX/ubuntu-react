// Files (Nautilus 46): tabs (Ctrl+T), back/forward history, breadcrumb path bar (Ctrl+L to type a path),
// grid/list views with zoom, sorting, recursive search with filters (Ctrl+F or just start typing), arrow-key
// selection, clipboard (Ctrl+X/C/V), Move to / Copy to, F2 rename, Delete → Trash with an "Undo" toast, Ctrl+Z /
// Ctrl+Shift+Z, Properties, bookmarks, zip archives, importing from and downloading to the real computer, a Trash
// view with Restore / Empty Trash, Other Locations, status pages for empty views and Nautilus's floating
// selection bar. Opening a file goes through openPath(), i.e. its MIME type picks the app.
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FolderOpen,
  Grid2x2,
  HardDrive,
  List,
  Search,
  Star,
  Trash2,
} from "../../os/symbolic";
import {
  HOME,
  TRASH,
  basename,
  cp,
  dirname,
  emptyTrash,
  mkdir,
  mv,
  resolve,
  restore,
  rm,
  trash,
  uniqueName,
  type Fs,
} from "../../os/fs";
import { isTrusted } from "../../lib/desktopEntry";
import { createIn, newDocumentItem, openPath, pasteInto, runProgram } from "../../os/launch";
import { tryFs, useOS, type MenuItem } from "../../os/store";
import { QUOTA_CHARS } from "../../os/storage";
import { compress, download, extract, pickFiles } from "../../os/transfer";
import { MainMenu, PrefGroup, PrefRow, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot, reorder, TabStrip } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";
import type { AppProps } from "../registry";
import {
  entriesFor,
  formatSize,
  RECENT,
  searchEntries,
  sortEntries,
  STARRED,
  type Entry,
  type SortKey,
} from "./entries";
import { CompressDialog } from "./CompressDialog";
import { acceptsPaths, dropPaths } from "./dnd";
import { FileView, GRID_SIZES, ZOOM_DEFAULT } from "./FileView";
import { PathBar } from "./PathBar";
import { Properties } from "./Properties";
import { OTHER, Sidebar } from "./Sidebar";
import { AGES, KINDS, type Kind } from "./types";
import { record, redo, undo, undoable } from "./undo";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+F", "Search"],
      ["Ctrl+L", "Enter location"],
      ["Ctrl+D", "Bookmark current location"],
      ["Backspace", "Go to parent folder"],
      ["Alt+Home", "Go to home folder"],
      ["Alt+←", "Go back"],
      ["Alt+→", "Go forward"],
      ["F10", "Open main menu"],
    ],
  },
  {
    title: "Tabs and Windows",
    shortcuts: [
      ["Ctrl+N", "New window"],
      ["Ctrl+T", "New tab"],
      ["Ctrl+W", "Close tab"],
      ["Ctrl+PageUp", "Previous tab"],
      ["Ctrl+PageDown", "Next tab"],
      ["Ctrl+Enter", "Open folder in new tab"],
    ],
  },
  {
    title: "View",
    shortcuts: [
      ["Ctrl++", "Zoom in"],
      ["Ctrl+−", "Zoom out"],
      ["Ctrl+0", "Reset zoom"],
      ["Ctrl+1", "List view"],
      ["Ctrl+2", "Grid view"],
      ["Ctrl+H", "Show hidden files"],
    ],
  },
  {
    title: "Editing",
    shortcuts: [
      ["Ctrl+Shift+N", "New folder"],
      ["Ctrl+A", "Select all"],
      ["Ctrl+X", "Cut"],
      ["Ctrl+C", "Copy"],
      ["Ctrl+V", "Paste"],
      ["F2", "Rename"],
      ["Delete", "Move to Trash"],
      ["Shift+Delete", "Delete permanently"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Alt+Enter", "Properties"],
    ],
  },
];

const TITLES: Record<string, string> = {
  [RECENT]: "Recent",
  [STARRED]: "Starred",
  [TRASH]: "Trash",
  [HOME]: "Home",
  [OTHER]: "Other Locations",
};
const titleOf = (location: string) => TITLES[location] ?? basename(location);
const quote = (paths: string[]) => (paths.length === 1 ? `“${basename(paths[0]!)}”` : `${paths.length} items`);

const SORTS: [label: string, key: SortKey, descending: boolean][] = [
  ["A-Z", "name", false],
  ["Z-A", "name", true],
  ["Last Modified", "mtime", true],
  ["First Modified", "mtime", false],
  ["Size", "size", true],
  ["Type", "type", false],
];

type Tab = { id: number; location: string };
let nextTab = 1;

/** The window: a tab bar (shown from two tabs on, like AdwTabBar) over one FilesView per tab. */
export default function Files({ windowId, filePath }: AppProps) {
  const [tabs, setTabs] = useState<Tab[]>(() => [{ id: nextTab++, location: filePath ?? HOME }]);
  const [active, setActive] = useState(tabs[0]!.id);
  const activeIndex = Math.max(
    tabs.findIndex((tab) => tab.id === active),
    0,
  );

  const newTab = (location: string) => {
    const tab = { id: nextTab++, location };
    setTabs((current) => [...current.slice(0, activeIndex + 1), tab, ...current.slice(activeIndex + 1)]);
    setActive(tab.id);
  };
  const closeTab = (id: number) => {
    if (tabs.length === 1) return useOS.getState().closeWindow(windowId);
    const index = tabs.findIndex((tab) => tab.id === id);
    const rest = tabs.filter((tab) => tab.id !== id);
    setTabs(rest);
    if (id === active) setActive(rest[Math.min(index, rest.length - 1)]!.id);
  };
  const cycle = (step: number) => setActive(tabs[(activeIndex + step + tabs.length) % tabs.length]!.id);
  const setLocation = (id: number, location: string) =>
    setTabs((current) =>
      current.map((tab) => (tab.id === id && tab.location !== location ? { ...tab, location } : tab)),
    );

  const tabBar =
    tabs.length > 1 ? (
      <TabStrip
        tabs={tabs}
        active={active}
        title={(tab) => titleOf(tab.location)}
        onSelect={setActive}
        onClose={closeTab}
        onAdd={() => newTab(tabs[activeIndex]!.location)}
        onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
        className="shrink-0 border-b border-line bg-header px-1.5 py-1"
      />
    ) : null;

  return (
    <div className="flex h-full flex-col">
      <MainMenu
        windowId={windowId}
        appId="files"
        shortcuts={SHORTCUTS}
        side="sidebar"
        items={[
          {
            label: "New Window",
            shortcut: "Ctrl+N",
            action: () => useOS.getState().openApp("files", { newWindow: true }),
          },
          { label: "New Tab", shortcut: "Ctrl+T", action: () => newTab(tabs[activeIndex]!.location) },
          "separator",
          { label: "Undo", shortcut: "Ctrl+Z", action: () => !undo() && toast(windowId, "Nothing to undo") },
          { label: "Redo", shortcut: "Ctrl+Shift+Z", action: () => !redo() && toast(windowId, "Nothing to redo") },
        ]}
      />
      {tabs.map((tab, index) => (
        <FilesView
          key={tab.id}
          windowId={windowId}
          active={tab.id === active}
          initial={tab.location}
          filePath={index === 0 ? filePath : undefined}
          onLocation={(location) => setLocation(tab.id, location)}
          onNewTab={newTab}
          onCloseTab={() => closeTab(tab.id)}
          onCycleTab={cycle}
          tabBar={tabBar}
        />
      ))}
    </div>
  );
}

function FilesView({
  windowId,
  active,
  initial,
  filePath,
  onLocation,
  onNewTab,
  onCloseTab,
  onCycleTab,
  tabBar,
}: {
  windowId: string;
  active: boolean;
  initial: string;
  filePath?: string;
  onLocation: (location: string) => void;
  onNewTab: (location: string) => void;
  onCloseTab: () => void;
  onCycleTab: (step: number) => void;
  tabBar: ReactNode;
}) {
  const fs = useOS((state) => state.fs);
  const starred = useOS((state) => state.settings.starred);
  const clipboard = useOS((state) => state.clipboard);
  const [history, setHistory] = useState({ stack: [initial], index: 0 });
  const {
    filesView: view,
    filesSort: sort,
    filesHidden: hidden,
    filesZoom: zoom,
    filesBookmarks: bookmarks,
    rememberRecent,
  } = useOS((state) => state.settings);
  const { setSetting } = useOS.getState();
  const setSort = (next: { key: SortKey; descending: boolean }) => setSetting("filesSort", next);
  const setHidden = (next: boolean) => setSetting("filesHidden", next);
  const setView = (next: "grid" | "list") => setSetting("filesView", next);
  const zoomBy = (step: number) => setSetting("filesZoom", Math.min(Math.max(zoom + step, 0), GRID_SIZES.length - 1));
  const [selected, setSelected] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editingPath, setEditingPath] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [filter, setFilter] = useState<{ kind: Kind; days: number }>({ kind: "any", days: 0 });
  const [properties, setProperties] = useState<Entry | null>(null);
  const [dialog, setDialog] = useState<"new-folder" | "delete" | "empty-trash" | "compress" | null>(null);
  const [transfer, setTransfer] = useState<{ paths: string[]; kind: "move" | "copy" | "extract" } | null>(null);
  const selectionAnchor = useRef<string | null>(null);
  const beforeRename = useRef(fs);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) root.current?.focus();
  }, [active]);
  const location = history.stack[history.index]!;
  const trashView = location === TRASH;
  const otherView = location === OTHER;
  const options = { hidden, starred, recent: rememberRecent };
  const filtering = query !== null && (query !== "" || filter.kind !== "any" || filter.days > 0);
  const listed = otherView
    ? []
    : filtering
      ? searchEntries(fs, location, query, options, filter)
      : entriesFor(fs, location, options);
  const entries = sortEntries(listed, sort.key, sort.descending);
  const os = useOS.getState();

  const navigate = (path: string) => {
    setHistory(({ stack, index }) => ({ stack: [...stack.slice(0, index + 1), path], index: index + 1 }));
    setSelected([]);
    setQuery(null);
  };
  const go = (step: number) =>
    setHistory(({ stack, index }) => ({ stack, index: Math.min(Math.max(index + step, 0), stack.length - 1) }));

  const follow = useEffectEvent((path: string) => path !== location && navigate(path));
  useEffect(() => {
    if (filePath) follow(filePath);
  }, [filePath]);
  const reportLocation = useEffectEvent(onLocation);
  useEffect(() => {
    reportLocation(location);
    if (active) useOS.getState().patchWindow(windowId, { title: titleOf(location) });
  }, [location, windowId, active]);
  // A folder that disappears (deleted from Terminal, say) sends the window back to its nearest existing parent.
  useEffect(() => {
    if (location.includes("://") || fs[location]) return;
    let parent = location;
    while (!fs[parent]) parent = dirname(parent);
    navigate(parent);
  }, [fs, location]);

  const open = (entry: Entry) =>
    entry.node.type === "dir" && !trashView
      ? navigate(entry.path)
      : entry.node.mime === "application/zip" && writable
        ? extractHere(entry.path)
        : openPath(entry.path);

  const undoAndFocus = () => {
    undo();
    root.current?.focus();
  };

  /** Delete key: Trash in folders (with an Undo toast), a confirmation for permanent deletes. */
  function trashSelected(paths = selected) {
    if (!paths.length) return;
    if (trashView) {
      setSelected(paths);
      return setDialog("delete");
    }
    const done = undoable(() => tryFs((next) => paths.reduce((acc, path) => trash(acc, path), next), "Move to Trash"));
    if (!done) return;
    setSelected([]);
    toast(windowId, `${quote(paths)} moved to trash`, { label: "Undo", run: undoAndFocus });
  }
  const deletePermanently = () => {
    undoable(() => tryFs((next) => selected.reduce((acc, path) => rm(acc, path, true), next), "Delete"));
    setSelected([]);
    setDialog(null);
  };
  const restoreSelected = (paths = selected) => {
    const done = undoable(() =>
      tryFs((next) => paths.reduce((acc, path) => restore(acc, basename(path)), next), "Restore"),
    );
    if (!done) return;
    setSelected([]);
    toast(windowId, `${quote(paths)} restored`, { label: "Undo", run: undoAndFocus });
  };
  const toggleStar = (paths: string[]) =>
    os.setSetting(
      "starred",
      paths.every((path) => starred.includes(path))
        ? starred.filter((path) => !paths.includes(path))
        : [...new Set([...starred, ...paths])],
    );
  const writable = !location.includes("://") && !trashView;
  /** Selects what an import or an archive operation created, once it is there. */
  const reveal = (paths: string[], text?: string) => {
    if (!paths.length) return;
    setSelected(paths);
    if (text) toast(windowId, text);
  };
  const importHere = () =>
    void pickFiles(location).then((paths) => reveal(paths, `${quote(paths)} imported from your computer`));
  const extractHere = (path: string, dir?: string) =>
    void extract(path, dir).then((paths) => reveal(paths, paths.length ? `${quote(paths)} extracted` : undefined));
  const toggleBookmark = () =>
    setSetting(
      "filesBookmarks",
      bookmarks.includes(location) ? bookmarks.filter((path) => path !== location) : [...bookmarks, location],
    );
  /** Move to… / Copy to… */
  const transferTo = (dir: string) => {
    if (!transfer) return;
    const { paths, kind } = transfer;
    setTransfer(null);
    if (kind === "extract") return extractHere(paths[0]!, dir);
    const done = undoable(() =>
      tryFs(
        (next) =>
          paths.reduce((acc, path) => {
            const target = `${dir === "/" ? "" : dir}/${uniqueName(acc, dir, basename(path))}`;
            if (kind === "copy") return cp(acc, path, target, true);
            return dirname(path) === dir ? acc : mv(acc, path, target);
          }, next),
        kind === "copy" ? "Copy" : "Move",
      ),
    );
    if (!done) return;
    setSelected([]);
    toast(windowId, `${quote(paths)} ${kind === "copy" ? "copied" : "moved"} to “${titleOf(dir)}”`, {
      label: "Undo",
      run: undoAndFocus,
    });
  };
  const startRename = (path: string) => {
    beforeRename.current = useOS.getState().fs;
    setRenaming(path);
  };
  const createDocument = (template?: string) => {
    let path: string | undefined;
    undoable(() => (path = createIn(location, "file", template)));
    if (!path) return;
    setSelected([path]);
    startRename(path);
  };

  function itemMenu(entry: Entry): MenuItem[] {
    const paths = selected.includes(entry.path) ? selected : [entry.path];
    if (trashView)
      return [
        { label: "Restore From Trash", action: () => restoreSelected(paths) },
        { label: "Delete Permanently…", shortcut: "Delete", action: () => trashSelected(paths) },
      ];
    const isDir = entry.node.type === "dir";
    const mime = entry.node.mime ?? "";
    const elsewhere = filtering || location.includes("://");
    return [
      { label: "Open", shortcut: "Return", action: () => open(entry) },
      ...(isDir
        ? [
            { label: "Open in New Tab", shortcut: "Ctrl+Return", action: () => onNewTab(entry.path) },
            {
              label: "Open in New Window",
              action: () => os.openApp("files", { filePath: entry.path, newWindow: true }),
            },
            {
              label: "Open in Terminal",
              action: () => os.openApp("terminal", { args: [entry.path], newWindow: true }),
            },
          ]
        : [{ label: "Open With…", action: () => os.setOpenWith(entry.path) }]),
      ...(entry.node.exec && !isTrusted(entry.node)
        ? [{ label: "Run as a Program", action: () => runProgram(entry.path) }]
        : []),
      ...(elsewhere
        ? [
            {
              label: "Open Item Location",
              action: () => {
                navigate(dirname(entry.path));
                setSelected([entry.path]);
              },
            },
          ]
        : []),
      ...(mime.startsWith("image/")
        ? [
            {
              label: "Set as Background…",
              action: () => {
                setSetting("wallpaper", entry.node.content ?? "");
                toast(windowId, "Background changed");
              },
            },
          ]
        : []),
      ...(mime === "application/zip"
        ? [
            { label: "Extract", action: () => extractHere(entry.path) },
            { label: "Extract to…", action: () => setTransfer({ paths: [entry.path], kind: "extract" }) },
          ]
        : []),
      "separator",
      { label: "Cut", shortcut: "Ctrl+X", action: () => os.setClipboard({ paths, cut: true }) },
      { label: "Copy", shortcut: "Ctrl+C", action: () => os.setClipboard({ paths, cut: false }) },
      { label: "Move to…", action: () => setTransfer({ paths, kind: "move" }) },
      { label: "Copy to…", action: () => setTransfer({ paths, kind: "copy" }) },
      ...(isDir && clipboard
        ? [{ label: "Paste Into Folder", action: () => void undoable(() => pasteInto(entry.path)) }]
        : []),
      "separator",
      { label: "Rename…", shortcut: "F2", disabled: paths.length > 1, action: () => startRename(entry.path) },
      {
        label: "Compress…",
        disabled: elsewhere,
        action: () => {
          setSelected(paths);
          setDialog("compress");
        },
      },
      { label: starred.includes(entry.path) ? "Unstar" : "Star", action: () => toggleStar(paths) },
      { label: "Download to Your Computer", action: () => void download(paths) },
      "separator",
      { label: "Move to Trash", shortcut: "Delete", action: () => trashSelected(paths) },
      "separator",
      { label: "Properties", shortcut: "Alt+Enter", action: () => setProperties(entry) },
    ];
  }

  const backgroundMenu = (): MenuItem[] => [
    { label: "New Folder…", shortcut: "Ctrl+Shift+N", disabled: !writable, action: () => setDialog("new-folder") },
    newDocumentItem(createDocument, !writable),
    {
      label: "Paste",
      shortcut: "Ctrl+V",
      disabled: !clipboard || !writable,
      action: () => undoable(() => pasteInto(location)),
    },
    { label: "Select All", shortcut: "Ctrl+A", action: () => setSelected(entries.map((entry) => entry.path)) },
    "separator",
    ...(trashView
      ? [{ label: "Empty Trash…", disabled: !entries.length, action: () => setDialog("empty-trash") }]
      : []),
    ...(writable
      ? [
          { label: "Import from Your Computer…", action: importHere },
          {
            label: bookmarks.includes(location) ? "Remove from Bookmarks" : "Add to Bookmarks",
            shortcut: "Ctrl+D",
            action: toggleBookmark,
          },
          {
            label: "Open in Terminal",
            action: () => os.openApp("terminal", { args: [location], newWindow: true }),
          },
          "separator" as const,
          { label: "Properties", action: () => fs[location] && setProperties(entryOf(location)) },
        ]
      : []),
  ];

  const entryOf = (path: string): Entry => ({ path, name: titleOf(path), node: fs[path]! });

  /** The menu behind the view button's arrow: sort order, zoom and hidden files. */
  const viewMenu = (): MenuItem[] => [
    { label: "Sort", heading: true },
    ...SORTS.map(([label, key, descending]) => ({
      label,
      checked: sort.key === key && sort.descending === descending,
      action: () => setSort({ key, descending }),
    })),
    "separator",
    { label: "Zoom In", shortcut: "Ctrl++", disabled: zoom === GRID_SIZES.length - 1, action: () => zoomBy(1) },
    { label: "Zoom Out", shortcut: "Ctrl+−", disabled: zoom === 0, action: () => zoomBy(-1) },
    "separator",
    { label: "Show Hidden Files", shortcut: "Ctrl+H", checked: hidden, action: () => setHidden(!hidden) },
  ];

  /** Arrow keys move the selection (Shift extends it); up/down jump a whole row in grid view, Home/End to the ends. */
  function moveSelection(event: KeyboardEvent, key: string) {
    const listbox = (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[role=listbox]");
    const columns = view === "grid" && listbox ? getComputedStyle(listbox).gridTemplateColumns.split(" ").length : 1;
    const step =
      { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns, Home: -Infinity, End: Infinity }[key] ?? 0;
    const current = entries.findIndex((entry) => entry.path === selected.at(-1));
    const next = entries[Math.min(Math.max(current === -1 ? 0 : current + step, 0), entries.length - 1)];
    if (!next) return;
    if (event.shiftKey && selected.length) {
      const anchor = entries.findIndex((entry) => entry.path === (selectionAnchor.current ?? selected[0]));
      const target = entries.indexOf(next);
      const range = entries.slice(Math.min(anchor, target), Math.max(anchor, target) + 1).map((entry) => entry.path);
      selectionAnchor.current = entries[anchor]!.path;
      // The end that moved stays last, so the next key press continues from there.
      setSelected(target < anchor ? range.reverse() : range);
    } else {
      selectionAnchor.current = null;
      setSelected([next.path]);
    }
    listbox?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (renaming || dialog || transfer || /^(INPUT|SELECT)$/.test((event.target as HTMLElement).tagName)) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (!ctrl && !event.altKey && event.key.length === 1 && event.key !== " ") {
      setQuery(event.key); // type-ahead starts a search, like Nautilus
      return event.preventDefault();
    }
    const selectedEntries = entries.filter((entry) => selected.includes(entry.path));
    const showProperties = () => selectedEntries[0] && setProperties(selectedEntries[0]);
    const shortcuts: Record<string, () => void> = {
      Delete: () => (event.shiftKey ? selected.length && setDialog("delete") : trashSelected()),
      F2: () => selected.length === 1 && !trashView && startRename(selected[0]!),
      Enter: () =>
        ctrl
          ? selectedEntries.filter((entry) => entry.node.type === "dir").forEach((entry) => onNewTab(entry.path))
          : selectedEntries.forEach(open),
      Backspace: () => location.startsWith("/") && location !== "/" && navigate(resolve(location, "..")),
      Escape: () => (query !== null ? setQuery(null) : setSelected([])),
      ...(!event.altKey &&
        !ctrl &&
        Object.fromEntries(
          ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].map((key) => [
            key,
            () => moveSelection(event, key),
          ]),
        )),
      ...(ctrl && {
        a: () => setSelected(entries.map((entry) => entry.path)),
        c: () => selected.length && os.setClipboard({ paths: selected, cut: false }),
        x: () => selected.length && os.setClipboard({ paths: selected, cut: true }),
        v: () => writable && undoable(() => pasteInto(location)),
        h: () => setHidden(!hidden),
        d: () => writable && toggleBookmark(),
        "1": () => setView("list"),
        "2": () => setView("grid"),
        "0": () => setSetting("filesZoom", ZOOM_DEFAULT),
        "+": () => zoomBy(1),
        "=": () => zoomBy(1),
        "-": () => zoomBy(-1),
        l: () => setEditingPath(true),
        f: () => setQuery(query === null ? "" : null),
        t: () => onNewTab(location),
        w: onCloseTab,
        n: () => os.openApp("files", { newWindow: true }),
        N: () => writable && setDialog("new-folder"),
        z: () => !undo() && toast(windowId, "Nothing to undo"),
        Z: () => !redo() && toast(windowId, "Nothing to redo"),
        PageUp: () => onCycleTab(-1),
        PageDown: () => onCycleTab(1),
        i: showProperties,
      }),
      ...(event.altKey && {
        ArrowLeft: () => go(-1),
        ArrowRight: () => go(1),
        ArrowUp: () => location.startsWith("/") && location !== "/" && navigate(dirname(location)),
        Home: () => navigate(HOME),
        Enter: showProperties,
      }),
    };
    const action = shortcuts[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  }

  const selectionInfo = (() => {
    const picked = entries.filter((entry) => selected.includes(entry.path));
    if (picked.length !== 1) return picked.length ? `${picked.length} items selected` : null;
    const entry = picked[0]!;
    return entry.node.type === "dir"
      ? `“${entry.name}” selected (containing ${entriesFor(fs, entry.path, { hidden: false, starred }).length} items)`
      : `“${entry.name}” selected (${formatSize(entry.node)})`;
  })();

  return (
    <div
      ref={root}
      className={`min-h-0 flex-1 flex-col outline-none ${active ? "flex" : "hidden"}`}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      {active && (
        <>
          <HeaderSlot windowId={windowId}>
            <button
              aria-label="Back"
              title="Back (Alt+←)"
              className="btn btn-flat"
              disabled={history.index === 0}
              onClick={() => go(-1)}
            >
              <ChevronLeft className="size-4" />
            </button>
            <button
              aria-label="Forward"
              title="Forward (Alt+→)"
              className="btn btn-flat"
              disabled={history.index === history.stack.length - 1}
              onClick={() => go(1)}
            >
              <ChevronRight className="size-4" />
            </button>
            {query === null ? (
              <PathBar
                location={location}
                editing={editingPath}
                setEditing={setEditingPath}
                onNavigate={navigate}
                onMenu={(button) => os.openPopover(button, backgroundMenu())}
              />
            ) : (
              <input
                autoFocus
                aria-label="Search files"
                placeholder={`Search ${titleOf(location) || "everywhere"}`}
                value={query}
                className="field min-w-0 flex-1"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQuery(null);
                }}
              />
            )}
          </HeaderSlot>
          <HeaderSlot windowId={windowId} side="end">
            <button
              aria-label="Search"
              title="Search (Ctrl+F)"
              aria-pressed={query !== null}
              className="btn btn-flat aria-pressed:bg-hover"
              onClick={() => setQuery(query === null ? "" : null)}
            >
              <Search className="size-4" />
            </button>
            <button
              aria-label={view === "grid" ? "List View" : "Grid View"}
              title={view === "grid" ? "List View" : "Grid View"}
              className="btn btn-flat"
              onClick={() => setView(view === "grid" ? "list" : "grid")}
            >
              {view === "grid" ? <List className="size-4" /> : <Grid2x2 className="size-4" />}
            </button>
            <button
              aria-label="View Options"
              title="View Options"
              className="btn btn-flat -ml-1.5 !px-1"
              onClick={(e) => os.openPopover(e.currentTarget, viewMenu())}
            >
              <ChevronDown className="size-3.5" />
            </button>
          </HeaderSlot>
        </>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar current={location} onNavigate={navigate} onNewTab={onNewTab} />
        <div className="relative flex min-w-0 flex-1 flex-col bg-view">
          {tabBar}
          {query !== null && !trashView && !otherView && (
            <div className="flex items-center gap-2 border-b border-line bg-header px-3 py-1.5 text-sm">
              <label className="flex items-center gap-2">
                What
                <select
                  className="field"
                  value={filter.kind}
                  onChange={(e) => setFilter({ ...filter, kind: e.target.value as Kind })}
                >
                  {Object.entries(KINDS).map(([kind, label]) => (
                    <option key={kind} value={kind}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex items-center gap-2">
                When
                <select
                  className="field"
                  value={filter.days}
                  onChange={(e) => setFilter({ ...filter, days: Number(e.target.value) })}
                >
                  {AGES.map(([days, label]) => (
                    <option key={days} value={days}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          {trashView && entries.length > 0 && (
            <div className="flex items-center gap-2 border-b border-line bg-header px-3 py-2 text-sm">
              <span className="flex-1">Trash items are kept until you empty the Trash.</span>
              <button className="btn" disabled={!selected.length} onClick={() => restoreSelected()}>
                Restore
              </button>
              <button className="btn btn-danger" onClick={() => setDialog("empty-trash")}>
                Empty…
              </button>
            </div>
          )}
          {otherView ? (
            <OtherLocations fs={fs} onNavigate={navigate} />
          ) : entries.length ? (
            <FileView
              entries={entries}
              view={view}
              selected={selected}
              renaming={renaming}
              trashView={trashView}
              sort={sort}
              onSort={(key) => setSort({ key, descending: sort.key === key && !sort.descending })}
              zoom={zoom}
              onZoom={zoomBy}
              starred={starred}
              onStar={(path) => toggleStar([path])}
              dropInto={writable ? location : undefined}
              showFolder={filtering || location === RECENT || location === STARRED}
              cut={clipboard?.cut ? clipboard.paths : []}
              onSelect={(paths) => {
                selectionAnchor.current = null;
                setSelected(paths);
              }}
              onOpen={open}
              onRenameDone={() => {
                setRenaming(null);
                record(beforeRename.current);
              }}
              onItemMenu={(e, entry) => os.openMenu(e, itemMenu(entry))}
              onBackgroundMenu={(e) => os.openMenu(e, backgroundMenu())}
            />
          ) : (
            <div
              className="min-h-0 flex-1"
              onContextMenu={(e) => os.openMenu(e, backgroundMenu())}
              onDragOver={(e) => writable && acceptsPaths(e) && e.preventDefault()}
              onDrop={(e) => writable && dropPaths(e, location)}
            >
              <EmptyState location={location} searching={filtering} />
            </div>
          )}
          {selectionInfo && (
            <div
              role="status"
              className="anim-pop pointer-events-none absolute bottom-2 right-2 max-w-[80%] truncate rounded-lg border border-line bg-popover px-3 py-1.5 text-sm shadow-md"
            >
              {selectionInfo}
            </div>
          )}
        </div>
      </div>
      {properties && (
        <Properties
          entry={properties}
          onClose={() => setProperties(null)}
          onOpenParent={(path) => {
            setProperties(null);
            navigate(path);
          }}
        />
      )}
      {dialog === "new-folder" && (
        <NewFolderDialog
          dir={location}
          onDone={(path) => {
            setDialog(null);
            if (path) setSelected([path]);
            root.current?.focus();
          }}
        />
      )}
      {dialog === "compress" && (
        <CompressDialog
          paths={selected}
          onDone={(name) => {
            setDialog(null);
            root.current?.focus();
            if (!name) return;
            void compress(selected, location, name).then(
              (path) => path && reveal([path], `${quote(selected)} compressed`),
            );
          }}
        />
      )}
      {transfer && (
        <FilePicker
          mode="folder"
          title={
            { move: "Select Move Destination", copy: "Select Copy Destination", extract: "Extract To" }[transfer.kind]
          }
          initialDir={writable ? location : HOME}
          onCancel={() => setTransfer(null)}
          onPick={transferTo}
        />
      )}
      {dialog === "delete" && (
        <Dialog
          title={`Permanently Delete ${quote(selected)}?`}
          body="If you delete an item, it will be permanently lost."
          onCancel={() => setDialog(null)}
          actions={[{ label: "Delete", style: "danger", run: deletePermanently }]}
        />
      )}
      {dialog === "empty-trash" && (
        <Dialog
          title="Empty All Items From Trash?"
          body="All items in the Trash will be permanently deleted."
          onCancel={() => setDialog(null)}
          actions={[
            {
              label: "Empty Trash",
              style: "danger",
              run: () => {
                undoable(() => tryFs(emptyTrash, "Empty Trash"));
                setSelected([]);
                setDialog(null);
              },
            },
          ]}
        />
      )}
    </div>
  );
}

/** Nautilus's "New Folder" dialog: validates the name as you type and creates on Enter. */
export function folderNameProblem(fs: Fs, dir: string, name: string): { message: string; blocking: boolean } {
  const trimmed = name.trim();
  const existing = fs[`${dir === "/" ? "" : dir}/${trimmed}`];
  if (!trimmed) return { message: "", blocking: true };
  if (trimmed === "." || trimmed === "..")
    return { message: `A folder cannot be called “${trimmed}”.`, blocking: true };
  if (trimmed.includes("/")) return { message: "Folder names cannot contain “/”.", blocking: true };
  if (existing)
    return {
      message:
        existing.type === "dir" ? "A folder with that name already exists." : "A file with that name already exists.",
      blocking: true,
    };
  if (trimmed.startsWith("."))
    return { message: "Folders with “.” at the beginning of their name are hidden.", blocking: false };
  return { message: "", blocking: false };
}

function NewFolderDialog({ dir, onDone }: { dir: string; onDone: (path?: string) => void }) {
  const fs = useOS((state) => state.fs);
  const [name, setName] = useState("Untitled Folder");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  const problem = folderNameProblem(fs, dir, name);
  const create = () => {
    const path = `${dir === "/" ? "" : dir}/${name.trim()}`;
    if (!problem.blocking && undoable(() => tryFs((next) => mkdir(next, path), "Create Folder"))) onDone(path);
  };
  return (
    <Dialog
      title="New Folder"
      onCancel={() => onDone()}
      actions={[{ label: "Create", style: "accent", disabled: problem.blocking, run: create }]}
    >
      <label className="text-sm text-fg-dim" htmlFor="new-folder-name">
        Folder name
      </label>
      <input
        id="new-folder-name"
        ref={input}
        autoFocus
        value={name}
        onChange={(e) => setName(e.target.value)}
        className={`field mt-1 w-full ${problem.message && problem.blocking ? "ring-2 ring-[#c01c28]" : ""}`}
      />
      <p className="mt-1 min-h-5 text-xs text-fg-dim">{problem.message}</p>
    </Dialog>
  );
}

function EmptyState({ location, searching }: { location: string; searching: boolean }) {
  if (searching)
    return <StatusPage compact icon={<Search />} title="No Results Found" description="Try a different search." />;
  if (location === TRASH) return <StatusPage compact icon={<Trash2 />} title="Trash is Empty" />;
  if (location === STARRED)
    return (
      <StatusPage
        compact
        icon={<Star />}
        title="No Starred Files"
        description="Use the “Star” menu action to mark files as important."
      />
    );
  if (location === RECENT) return <StatusPage compact icon={<Clock />} title="No Recent Files" />;
  return <StatusPage compact icon={<FolderOpen />} title="Folder is Empty" />;
}

/** "Other Locations": the computer's root with real storage usage (the VFS's share of localStorage). */
function OtherLocations({ fs, onNavigate }: { fs: Fs; onNavigate: (path: string) => void }) {
  const free = Math.max(QUOTA_CHARS - JSON.stringify(fs).length, 0);
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-[640px]">
        <PrefGroup title="On This Computer">
          <PrefRow
            title="Computer"
            subtitle={`${(free / 1048576).toFixed(1)} MB / ${(QUOTA_CHARS / 1048576).toFixed(0)} MB available`}
            prefix={<HardDrive className="size-8 text-fg-dim" />}
            onActivate={() => onNavigate("/")}
            suffix={<span className="text-sm text-fg-dim">/</span>}
          />
        </PrefGroup>
        <PrefGroup title="Networks">
          <PrefRow title="No network locations found" disabled />
        </PrefGroup>
      </div>
    </div>
  );
}
