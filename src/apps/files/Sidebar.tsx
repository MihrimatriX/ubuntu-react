// Nautilus 46 sidebar: Recent / Starred / Home / XDG folders / Trash, your bookmarks (Ctrl+D), then "+ Other
// Locations". Entries are drop targets for dragged files. Width is in px so the split header lines up even with Large Text.
import {
  Bookmark,
  Clock,
  Download,
  FileText,
  Home,
  Image,
  UserDesktop,
  Music,
  Plus,
  Star,
  Trash2,
  Video,
} from "../../os/symbolic";
import type { ReactNode } from "react";
import { HOME, TRASH, basename } from "../../os/fs";
import { useOS } from "../../os/store";
import { acceptsPaths, dropPaths } from "./dnd";
import { RECENT, STARRED } from "./entries";

const PLACES: [string, string, ReactNode][] = [
  [RECENT, "Recent", <Clock />],
  [STARRED, "Starred", <Star />],
  [HOME, "Home", <Home />],
  [`${HOME}/Desktop`, "Desktop", <UserDesktop />],
  [`${HOME}/Documents`, "Documents", <FileText />],
  [`${HOME}/Downloads`, "Downloads", <Download />],
  [`${HOME}/Music`, "Music", <Music />],
  [`${HOME}/Pictures`, "Pictures", <Image />],
  [`${HOME}/Videos`, "Videos", <Video />],
  [TRASH, "Trash", <Trash2 />],
];

export const OTHER = "other-locations://";
/** Matches the registry's sidebarWidth for Files. */
const WIDTH = 208;

export function Sidebar({
  current,
  onNavigate,
  onNewTab,
}: {
  current: string;
  onNavigate: (path: string) => void;
  onNewTab: (path: string) => void;
}) {
  const fs = useOS((state) => state.fs);
  const bookmarks = useOS((state) => state.settings.filesBookmarks);
  const os = useOS.getState();
  const row = (path: string, label: string, icon: ReactNode, bookmark = false) => (
    <button
      key={path}
      disabled={!path.includes("://") && !fs[path]}
      aria-current={current === path}
      onClick={() => onNavigate(path)}
      onAuxClick={(e) => e.button === 1 && onNewTab(path)}
      onContextMenu={(e) =>
        os.openMenu(e, [
          { label: "Open", action: () => onNavigate(path) },
          { label: "Open in New Tab", action: () => onNewTab(path) },
          { label: "Open in New Window", action: () => os.openApp("files", { filePath: path, newWindow: true }) },
          ...(bookmark
            ? ([
                "separator",
                {
                  label: "Remove from Bookmarks",
                  action: () =>
                    os.setSetting(
                      "filesBookmarks",
                      bookmarks.filter((other) => other !== path),
                    ),
                },
              ] as const)
            : []),
        ])
      }
      onDragOver={(e) => !path.includes("://") && acceptsPaths(e) && e.preventDefault()}
      onDrop={(e) => dropPaths(e, path)}
      className={`flex h-9 shrink-0 items-center gap-3 rounded-md px-3 text-left [&>svg]:size-4 [&>svg]:shrink-0 disabled:opacity-40 ${current === path ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );
  return (
    <nav
      aria-label="Places"
      className="flex shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2 text-sm"
      style={{ width: WIDTH }}
    >
      {PLACES.map(([path, label, icon]) => row(path, label, icon))}
      {bookmarks.length > 0 && <div role="separator" className="mx-2 my-1 h-px shrink-0 bg-line" />}
      {bookmarks.map((path) => row(path, basename(path), <Bookmark />, true))}
      <div role="separator" className="mx-2 my-1 h-px shrink-0 bg-line" />
      <button
        aria-current={current === OTHER}
        onClick={() => onNavigate(OTHER)}
        className={`flex h-9 shrink-0 items-center gap-3 rounded-md px-3 text-left [&>svg]:size-4 ${current === OTHER ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
      >
        <Plus />
        Other Locations
      </button>
    </nav>
  );
}
