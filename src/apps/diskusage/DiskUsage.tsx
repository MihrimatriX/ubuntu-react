// Disk Usage Analyzer (Baobab): the devices and locations it can scan, then the folder tree with sizes on the left and
// a chart of the selected folder on the right (rings or a tree map, chart.tsx). Everything is read from the shared VFS.
import { useMemo, useRef, useState } from "react";
import { usageTree, type UsageNode } from "../../lib/usage";
import { HOME, dirname, trash } from "../../os/fs";
import { fileIcon, ICONS } from "../../os/icons";
import { openPath } from "../../os/launch";
import { QUOTA_CHARS } from "../../os/storage";
import { ArrowLeft, ArrowUp, ChevronRight, HardDrive } from "../../os/symbolic";
import { useOS, type MenuItem } from "../../os/store";
import { HeaderButton, MainMenu, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot, Segmented } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";
import { undo, undoable } from "../files/undo";
import { formatBytes } from "../monitor/model";
import type { AppProps } from "../registry";
import { CHARTS, colorsOf, RingsChart, TreemapChart, type ChartKind } from "./chart";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+O", "Scan folder"],
      ["Alt+←", "Go back to location list"],
      ["Alt+↑", "Go to parent folder"],
    ],
  },
  {
    title: "Folder List",
    shortcuts: [
      ["→", "Expand folder"],
      ["←", "Collapse folder"],
      ["Enter", "Zoom into folder"],
    ],
  },
];

const DAY = 86_400_000;
/** "Today", "3 days", "2 months": how long ago, as Baobab puts it. */
function modified(time: number): string {
  const days = Math.floor((Date.now() - time) / DAY);
  const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? "" : "s"}`;
  if (days < 1) return "Today";
  if (days < 30) return count(days, "day");
  return days < 365 ? count(Math.floor(days / 30), "month") : count(Math.floor(days / 365), "year");
}
const COLUMNS = "grid grid-cols-[minmax(0,1fr)_4.5rem_4.25rem_4.25rem] items-center gap-2";

export default function DiskUsage({ windowId, args }: AppProps) {
  const fs = useOS((state) => state.fs);
  const [scanned, setScanned] = useState<string | null>(args?.[0] ?? null);
  const [picking, setPicking] = useState(false);
  const root = scanned !== null && fs[scanned]?.type === "dir" ? scanned : null;

  return (
    <div
      className="relative h-full bg-window"
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key.toLowerCase() === "o") setPicking(true);
        else if (event.altKey && event.key === "ArrowLeft") setScanned(null);
        else if (event.altKey && event.key === "ArrowUp" && root) setScanned(dirname(root));
        else return;
        event.preventDefault();
      }}
    >
      {root && (
        <HeaderSlot windowId={windowId}>
          <HeaderButton label="Go Back to Location List" onClick={() => setScanned(null)}>
            <ArrowLeft />
          </HeaderButton>
          <HeaderButton label="Parent Folder" disabled={root === "/"} onClick={() => setScanned(dirname(root))}>
            <ArrowUp />
          </HeaderButton>
        </HeaderSlot>
      )}
      <MainMenu
        windowId={windowId}
        appId="disk-usage"
        shortcuts={SHORTCUTS}
        items={[{ label: "Scan Folder…", shortcut: "Ctrl+O", action: () => setPicking(true) }]}
      />
      {root ? (
        <Results key={root} windowId={windowId} root={root} onScan={setScanned} />
      ) : (
        <Locations onScan={setScanned} />
      )}
      {picking && (
        <FilePicker
          mode="folder"
          title="Select Folder"
          confirmLabel="Open"
          onCancel={() => setPicking(false)}
          onPick={(path) => {
            setPicking(false);
            setScanned(path);
          }}
        />
      )}
    </div>
  );
}

function Locations({ onScan }: { onScan: (path: string) => void }) {
  const fs = useOS((state) => state.fs);
  const name = useOS((state) => state.settings.deviceName);
  // The disk is the browser's localStorage: UTF-16, two bytes per character.
  const [home, used] = useMemo(() => [usageTree(fs, HOME).size, JSON.stringify(fs).length * 2], [fs]);
  const total = QUOTA_CHARS * 2;
  const locations = [
    { path: HOME, title: "Home Folder", icon: <img src={ICONS["user-home"]} alt="" className="size-10" /> },
    { path: "/", title: name, icon: <HardDrive className="m-1 size-8 text-fg-dim" /> },
  ];
  return (
    <div className="mx-auto h-full max-w-[640px] overflow-y-auto p-6">
      <h2 className="mb-2 text-sm font-bold">This Computer</h2>
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
        {locations.map(({ path, title, icon }) => (
          <li key={path}>
            <button
              className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-hover"
              onClick={() => onScan(path)}
            >
              {icon}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm">{title}</span>
                <span className="block truncate text-xs text-fg-dim">{path}</span>
                {path === "/" && (
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-fg/10">
                    <span
                      className="block h-full bg-accent"
                      style={{ width: `${Math.min(100, (used / total) * 100)}%` }}
                    />
                  </span>
                )}
              </span>
              <span className="text-right text-xs text-fg-dim">
                {path === "/" ? (
                  <>
                    <span className="block text-sm text-fg">{formatBytes(total)}</span>
                    {formatBytes(Math.max(0, total - used))} available
                  </>
                ) : (
                  <span className="text-sm text-fg">{formatBytes(home)}</span>
                )}
              </span>
              <ChevronRight className="size-4 text-fg-dim" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Line = { node: UsageNode; depth: number; share: number };

function Results({ windowId, root, onScan }: { windowId: string; root: string; onScan: (path: string) => void }) {
  const fs = useOS((state) => state.fs);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set([root]));
  const [selected, setSelected] = useState(root);
  const [hovered, setHovered] = useState<UsageNode | null>(null);
  const [kind, setKind] = useState<ChartKind>("rings");
  const list = useRef<HTMLDivElement>(null);
  const tree = useMemo(() => usageTree(fs, root), [fs, root]);
  const isDir = (path: string) => fs[path]?.type === "dir";

  const lines: Line[] = [];
  const add = (node: UsageNode, depth: number, share: number) => {
    lines.push({ node, depth, share });
    if (open.has(node.path)) for (const child of node.children) add(child, depth + 1, child.size / node.size);
  };
  add(tree, 0, 1);
  // The chart follows the selection: that folder, or the one the selected file is in.
  const shownPath = isDir(selected) ? selected : dirname(selected);
  const shown = useMemo(() => {
    const find = (node: UsageNode): UsageNode | undefined =>
      node.path === shownPath
        ? node
        : node.children.reduce<UsageNode | undefined>((found, child) => found ?? find(child), undefined);
    return find(tree) ?? tree;
  }, [tree, shownPath]);
  const colorOf = useMemo(() => colorsOf(shown), [shown]);

  const expand = (path: string, value = true) =>
    setOpen((before) => {
      const next = new Set(before);
      if (value) next.add(path);
      else next.delete(path);
      return next;
    });
  /** Selects `path` in the list, opening the folders above it. */
  const reveal = (path: string) => {
    for (let parent = dirname(path); parent.startsWith(root) && parent !== root; parent = dirname(parent))
      expand(parent);
    expand(root);
    setSelected(path);
  };
  const menuFor = (path: string): MenuItem[] => [
    { label: "Open Folder", action: () => openPath(isDir(path) ? path : dirname(path)) },
    {
      label: "Copy Path to Clipboard",
      action: () => void navigator.clipboard?.writeText(path).catch(() => toast(windowId, "Could not copy the path")),
    },
    "separator",
    { label: "Zoom In", disabled: !isDir(path) || path === root, action: () => onScan(path) },
    {
      label: "Move to Trash",
      disabled: path === root || !path.startsWith(`${HOME}/`),
      action: () => {
        if (!undoable(() => useOS.getState().updateFs((current) => trash(current, path)))) return;
        setSelected(root);
        toast(windowId, "Moved to trash", { label: "Undo", run: () => void undo() });
      },
    },
  ];

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey) return;
    const index = lines.findIndex(({ node }) => node.path === selected);
    const line = lines[index];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = lines[Math.min(lines.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))]!;
      setSelected(next.node.path);
      list.current?.querySelector(`[data-path="${CSS.escape(next.node.path)}"]`)?.scrollIntoView({ block: "nearest" });
    } else if (event.key === "ArrowRight" && line?.node.children.length) expand(selected);
    else if (event.key === "ArrowLeft") {
      if (open.has(selected)) expand(selected, false);
      else if (selected !== root) setSelected(dirname(selected));
    } else if (event.key === "Enter" && isDir(selected) && selected !== root) onScan(selected);
    else return;
    event.preventDefault();
  };

  const chart = {
    root: shown,
    hovered: hovered?.path,
    colorOf,
    onHover: setHovered,
    onPick: (node: UsageNode) => reveal(node.path),
    onMenu: (event: React.MouseEvent, node: UsageNode) => useOS.getState().openMenu(event, menuFor(node.path)),
  };
  const caption = hovered ?? shown;

  return (
    <div className="flex h-full">
      <div className="flex min-w-0 flex-[1.4] flex-col border-r border-line bg-view">
        <div className={`${COLUMNS} border-b border-line px-4 py-2 text-xs font-bold text-fg-dim`}>
          <span>Folder</span>
          <span className="text-right">Size</span>
          <span className="text-right">Contents</span>
          <span className="text-right">Modified</span>
        </div>
        <div
          ref={list}
          role="tree"
          tabIndex={0}
          aria-label="Folders"
          className="min-h-0 flex-1 overflow-y-auto p-1 outline-none"
          onKeyDown={onKeyDown}
        >
          {lines.map(({ node, depth, share }) => (
            <div
              key={node.path}
              role="treeitem"
              data-path={node.path}
              aria-selected={node.path === selected}
              aria-level={depth + 1}
              aria-expanded={node.children.length ? open.has(node.path) : undefined}
              className={`${COLUMNS} rounded-md px-3 py-1.5 text-sm ${
                node.path === selected ? "bg-accent/20" : hovered?.path === node.path ? "bg-hover" : "hover:bg-hover"
              }`}
              onMouseEnter={() => setHovered(node)}
              onMouseLeave={() => setHovered(null)}
              onClick={() => setSelected(node.path)}
              onDoubleClick={() => isDir(node.path) && node.path !== root && onScan(node.path)}
              onContextMenu={(event) => {
                setSelected(node.path);
                useOS.getState().openMenu(event, menuFor(node.path));
              }}
            >
              <span className="flex min-w-0 items-center gap-2" style={{ paddingLeft: depth * 16 }}>
                <button
                  tabIndex={-1}
                  aria-label={open.has(node.path) ? "Collapse" : "Expand"}
                  className={`rounded p-0.5 hover:bg-fg/10 ${node.children.length ? "" : "invisible"}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    expand(node.path, !open.has(node.path));
                  }}
                >
                  <ChevronRight className={`size-3 transition-transform ${open.has(node.path) ? "rotate-90" : ""}`} />
                </button>
                <img src={fileIcon(node.path, fs[node.path]!)} alt="" className="size-5 shrink-0 object-contain" />
                <span className="min-w-0 flex-1 truncate">{node.path === "/" ? "/" : node.name}</span>
                <span className="h-1.5 w-10 shrink-0 overflow-hidden rounded-full bg-fg/10">
                  <span className="block h-full bg-accent" style={{ width: `${share * 100}%` }} />
                </span>
              </span>
              <span className="text-right tabular-nums">{formatBytes(node.size)}</span>
              <span className="truncate text-right text-xs tabular-nums text-fg-dim">
                {isDir(node.path) ? `${node.items - 1} item${node.items === 2 ? "" : "s"}` : "—"}
              </span>
              <span className="truncate text-right text-xs text-fg-dim">{modified(fs[node.path]!.mtime)}</span>
            </div>
          ))}
        </div>
      </div>
      <figure className="flex min-w-0 flex-1 flex-col items-center gap-3 p-4">
        <div className="min-h-0 w-full flex-1">
          {kind === "rings" ? <RingsChart {...chart} /> : <TreemapChart {...chart} />}
        </div>
        <figcaption className="max-w-full truncate text-sm text-fg-dim">
          {caption.path} — {formatBytes(caption.size)}
        </figcaption>
        <Segmented label="Chart" value={kind} options={CHARTS} onChange={setKind} />
      </figure>
    </div>
  );
}
