// Nautilus 46 sidebar: Recent / Starred / Home / XDG folders / Trash, then "+ Other Locations". Entries are drop
// targets for dragged files. Width is in px so the split header lines up even with Large Text.
import { Clock, Download, FileText, Home, Image, Monitor, Music, Plus, Star, Trash2, Video } from "lucide-react";
import type { ReactNode } from "react";
import { HOME, TRASH } from "../../os/fs";
import { useOS } from "../../os/store";
import { dropPaths } from "./dnd";
import { RECENT, STARRED } from "./entries";

const PLACES: [string, string, ReactNode][] = [
  [RECENT, "Recent", <Clock />],
  [STARRED, "Starred", <Star />],
  [HOME, "Home", <Home />],
  [`${HOME}/Desktop`, "Desktop", <Monitor />],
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

export function Sidebar({ current, onNavigate }: { current: string; onNavigate: (path: string) => void }) {
  const fs = useOS((state) => state.fs);
  return (
    <nav
      aria-label="Places"
      className="flex shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2 text-sm"
      style={{ width: WIDTH }}
    >
      {PLACES.map(([path, label, icon]) => {
        const exists = path.includes("://") || fs[path];
        return (
          <button
            key={path}
            disabled={!exists}
            aria-current={current === path}
            onClick={() => onNavigate(path)}
            onDragOver={(e) => !path.includes("://") && e.preventDefault()}
            onDrop={(e) => dropPaths(e, path)}
            className={`flex h-9 items-center gap-3 rounded-md px-3 text-left [&>svg]:size-4 disabled:opacity-40 ${current === path ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
          >
            {icon}
            {label}
          </button>
        );
      })}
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
