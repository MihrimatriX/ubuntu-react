// Files (Nautilus 46): tabs (Ctrl+T), back/forward history, breadcrumb path bar (Ctrl+L to type a path),
// grid/list views, sorting, recursive search (Ctrl+F or just start typing), arrow-key selection, clipboard
// (Ctrl+X/C/V), F2 rename, Delete → Trash with an "Undo" toast, Ctrl+Z / Ctrl+Shift+Z, Properties, a Trash
// view with Restore / Empty Trash, Other Locations, status pages for empty views and Nautilus's floating
// selection bar. Opening a file goes through openPath(), i.e. its MIME type picks the app.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  EllipsisVertical,
  FolderOpen,
  Grid2x2,
  HardDrive,
  List,
  Search,
  Star,
  Trash2,
} from "lucide-react";
import { HOME, TRASH, basename, dirname, emptyTrash, mkdir, resolve, restore, rm, trash, type Fs } from "../../os/fs";
import { createIn, openPath, pasteInto } from "../../os/launch";
import { tryFs, useOS, type MenuItem } from "../../os/store";
import { QUOTA_CHARS } from "../../os/storage";
import { MainMenu, PrefGroup, PrefRow, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot, reorder, TabStrip } from "../../shell/chrome";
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
import { FileView } from "./FileView";
import { PathBar } from "./PathBar";
import { OTHER, Sidebar } from "./Sidebar";
import { record, redo, undo, undoable } from "./undo";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+F", "Search"],
      ["Ctrl+L", "Enter location"],
      ["Ctrl+H", "Show hidden files"],
      ["Backspace", "Go to parent folder"],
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
      ["Ctrl+I", "Properties"],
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
  const [view, setView] = useState<"grid" | "list">("grid");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "name", descending: false });
  const [hidden, setHidden] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [editingPath, setEditingPath] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const [properties, setProperties] = useState<Entry | null>(null);
  const [dialog, setDialog] = useState<"new-folder" | "delete" | "empty-trash" | null>(null);
  const beforeRename = useRef(fs);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) root.current?.focus();
  }, [active]);
  const location = history.stack[history.index]!;
  const trashView = location === TRASH;
  const otherView = location === OTHER;
  const listed = otherView
    ? []
    : query
      ? searchEntries(fs, location, query, { hidden, starred })
      : entriesFor(fs, location, { hidden, starred });
  const entries = sortEntries(listed, sort.key, sort.descending);
  const os = useOS.getState();

  const navigate = (path: string) => {
    setHistory(({ stack, index }) => ({ stack: [...stack.slice(0, index + 1), path], index: index + 1 }));
    setSelected([]);
    setQuery(null);
  };
  const go = (step: number) =>
    setHistory(({ stack, index }) => ({ stack, index: Math.min(Math.max(index + step, 0), stack.length - 1) }));

  useEffect(() => {
    if (filePath && filePath !== location) navigate(filePath);
  }, [filePath]);
  useEffect(() => {
    onLocation(location);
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
    entry.node.type === "dir" && !trashView ? navigate(entry.path) : openPath(entry.path);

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
  const startRename = (path: string) => {
    beforeRename.current = useOS.getState().fs;
    setRenaming(path);
  };
  const createDocument = () => {
    let path: string | undefined;
    undoable(() => (path = createIn(location, "file")));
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
    return [
      {
        label: entry.node.type === "dir" ? "Open" : "Open With Default Application",
        action: () => openPath(entry.path),
      },
      ...(entry.node.type === "dir"
        ? [{ label: "Open in New Tab", shortcut: "Ctrl+Enter", action: () => onNewTab(entry.path) }]
        : [{ label: "Open With…", action: () => os.setOpenWith(entry.path) }]),
      "separator",
      { label: "Cut", shortcut: "Ctrl+X", action: () => os.setClipboard({ paths, cut: true }) },
      { label: "Copy", shortcut: "Ctrl+C", action: () => os.setClipboard({ paths, cut: false }) },
      { label: "Rename…", shortcut: "F2", disabled: paths.length > 1, action: () => startRename(entry.path) },
      { label: starred.includes(entry.path) ? "Unstar" : "Star", action: () => toggleStar(paths) },
      "separator",
      { label: "Move to Trash", shortcut: "Delete", action: () => trashSelected(paths) },
      "separator",
      { label: "Properties", shortcut: "Ctrl+I", action: () => setProperties(entry) },
    ];
  }

  const backgroundMenu = (): MenuItem[] => [
    { label: "New Folder…", shortcut: "Ctrl+Shift+N", disabled: !writable, action: () => setDialog("new-folder") },
    { label: "New Document", disabled: !writable, action: createDocument },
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
    { label: "Open in Terminal", disabled: !writable, action: () => os.openApp("terminal", { args: [location] }) },
    { label: "Show Hidden Files", shortcut: "Ctrl+H", checked: hidden, action: () => setHidden(!hidden) },
    "separator",
    ...(["name", "mtime", "size"] as const).map((key) => ({
      label: { name: "Sort by Name", mtime: "Sort by Modification Date", size: "Sort by Size" }[key],
      checked: sort.key === key,
      action: () => setSort({ key, descending: sort.key === key ? !sort.descending : false }),
    })),
  ];

  /** Arrow keys move the selection; up/down jump a whole row in grid view. */
  function moveSelection(event: KeyboardEvent, key: string) {
    const listbox = (event.currentTarget as HTMLElement).querySelector<HTMLElement>("[role=listbox]");
    const columns = view === "grid" && listbox ? getComputedStyle(listbox).gridTemplateColumns.split(" ").length : 1;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key] ?? 0;
    const current = entries.findIndex((entry) => entry.path === selected.at(-1));
    const next = entries[Math.min(Math.max(current === -1 ? 0 : current + step, 0), entries.length - 1)];
    if (!next) return;
    setSelected([next.path]);
    listbox?.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: "nearest" });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (renaming || dialog || (event.target as HTMLElement).tagName === "INPUT") return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (!ctrl && !event.altKey && event.key.length === 1 && event.key !== " ") {
      setQuery(event.key); // type-ahead starts a search, like Nautilus
      return event.preventDefault();
    }
    const selectedEntries = entries.filter((entry) => selected.includes(entry.path));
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
          ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].map((key) => [key, () => moveSelection(event, key)]),
        )),
      ...(ctrl && {
        a: () => setSelected(entries.map((entry) => entry.path)),
        c: () => selected.length && os.setClipboard({ paths: selected, cut: false }),
        x: () => selected.length && os.setClipboard({ paths: selected, cut: true }),
        v: () => writable && undoable(() => pasteInto(location)),
        h: () => setHidden(!hidden),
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
        i: () => {
          const entry = entries.find((item) => item.path === selected[0]);
          if (entry) setProperties(entry);
        },
      }),
      ...(event.altKey && { ArrowLeft: () => go(-1), ArrowRight: () => go(1) }),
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
          </HeaderSlot>
          <HeaderSlot windowId={windowId} side="center">
            {query === null ? (
              <PathBar location={location} editing={editingPath} setEditing={setEditingPath} onNavigate={navigate} />
            ) : (
              <input
                autoFocus
                aria-label="Search files"
                placeholder={`Search ${titleOf(location) || "everywhere"}`}
                value={query}
                className="field w-[380px] max-w-full"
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
              aria-label="Folder Menu"
              title="Folder Menu"
              className="btn btn-flat"
              onClick={(e) => os.openPopover(e.currentTarget, backgroundMenu())}
            >
              <EllipsisVertical className="size-4" />
            </button>
          </HeaderSlot>
        </>
      )}
      <div className="flex min-h-0 flex-1">
        <Sidebar current={location} onNavigate={navigate} />
        <div className="relative flex min-w-0 flex-1 flex-col bg-view">
          {tabBar}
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
              cut={clipboard?.cut ? clipboard.paths : []}
              onSelect={setSelected}
              onOpen={open}
              onRenameDone={() => {
                setRenaming(null);
                record(beforeRename.current);
              }}
              onItemMenu={(e, entry) => os.openMenu(e, itemMenu(entry))}
              onBackgroundMenu={(e) => os.openMenu(e, backgroundMenu())}
            />
          ) : (
            <div className="min-h-0 flex-1" onContextMenu={(e) => os.openMenu(e, backgroundMenu())}>
              <EmptyState location={location} searching={!!query} />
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
        <Dialog
          title={properties.name}
          onCancel={() => setProperties(null)}
          actions={[]}
          body={
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-left">
              <dt>Type</dt>
              <dd className="truncate text-fg">{properties.node.type === "dir" ? "Folder" : properties.node.mime}</dd>
              <dt>Size</dt>
              <dd className="text-fg">
                {properties.node.type === "dir"
                  ? `${entriesFor(fs, properties.path, { hidden: true, starred }).length} items`
                  : formatSize(properties.node)}
              </dd>
              <dt>Location</dt>
              <dd className="truncate text-fg">
                {(properties.origin ? dirname(properties.origin) : dirname(properties.path)).replace(HOME, "~")}
              </dd>
              <dt>Modified</dt>
              <dd className="text-fg">
                {new Date(properties.node.mtime).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
              </dd>
            </dl>
          }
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
