// Firefox's sidebar: History (Ctrl+H) grouped by day, and Bookmarks (Ctrl+B), both searchable.
import { useState } from "react";
import { useOS, type MenuItem } from "../../os/store";
import { Search, X } from "../../os/symbolic";
import { Favicon } from "./Favicon";
import type { Bookmark } from "./url";

export type Side = "history" | "bookmarks";
type Entry = Bookmark & { time?: number };

const DAY = 86_400_000;
function groupOf(time: number, now: Date): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (time >= today) return "Today";
  if (time >= today - DAY) return "Yesterday";
  if (time >= today - 7 * DAY) return "Last 7 days";
  return new Date(time).toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function Library({
  side,
  setSide,
  onOpen,
}: {
  side: Side;
  setSide: (side: Side | null) => void;
  onOpen: (url: string, inTab: boolean) => void;
}) {
  const { firefoxHistory: history, firefoxBookmarks: bookmarks } = useOS((state) => state.settings);
  const setSetting = useOS((state) => state.setSetting);
  const [query, setQuery] = useState("");
  const [now] = useState(() => new Date());
  const wanted = query.trim().toLowerCase();
  const matches = ({ title, url }: Entry) => `${title} ${url}`.toLowerCase().includes(wanted);
  const all: Entry[] = side === "history" ? history : bookmarks;
  const shown = all.filter(matches);
  const groups = side === "history" ? Map.groupBy(shown, (entry) => groupOf(entry.time!, now)) : new Map([["Bookmarks Toolbar", shown]]); // prettier-ignore

  const menu = (entry: Entry): MenuItem[] => [
    { label: "Open", action: () => onOpen(entry.url, false) },
    { label: "Open in New Tab", action: () => onOpen(entry.url, true) },
    { label: "Copy Link", action: () => void navigator.clipboard?.writeText(entry.url) },
    "separator",
    side === "history"
      ? {
          label: "Delete Page",
          action: () =>
            setSetting(
              "firefoxHistory",
              history.filter((other) => other.url !== entry.url),
            ),
        }
      : {
          label: "Delete Bookmark",
          action: () =>
            setSetting(
              "firefoxBookmarks",
              bookmarks.filter((other) => other.url !== entry.url),
            ),
        },
  ];
  return (
    <aside
      aria-label={side === "history" ? "History" : "Bookmarks"}
      className="flex w-64 shrink-0 flex-col border-r border-black/10 bg-[#f9f9fb] text-sm dark:border-white/10 dark:bg-[#1c1b22]"
    >
      <header className="flex items-center gap-1 p-2">
        <select
          aria-label="Sidebar"
          value={side}
          onChange={(e) => setSide(e.target.value as Side)}
          className="flex-1 bg-transparent font-bold outline-none [&>option]:text-black"
        >
          <option value="bookmarks">Bookmarks</option>
          <option value="history">History</option>
        </select>
        <button aria-label="Close Sidebar" className="btn btn-flat" onClick={() => setSide(null)}>
          <X className="size-4" />
        </button>
      </header>
      <label className="mx-2 mb-2 flex items-center gap-2 rounded-md bg-black/5 px-2 dark:bg-white/10">
        <Search className="size-4 opacity-60" />
        <input
          autoFocus
          aria-label={`Search ${side}`}
          placeholder={`Search ${side}`}
          value={query}
          className="h-8 min-w-0 flex-1 bg-transparent outline-none"
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {[...groups].map(([group, entries]) => (
          <section key={group}>
            {entries.length > 0 && <h3 className="px-2 pb-1 pt-2 text-xs font-bold opacity-70">{group}</h3>}
            {entries.map((entry) => (
              <button
                key={entry.url}
                title={`${entry.title}\n${entry.url}`}
                className="flex h-7 w-full items-center gap-2 rounded px-2 text-left hover:bg-black/5 dark:hover:bg-white/10"
                onClick={(e) => onOpen(entry.url, e.ctrlKey)}
                onAuxClick={(e) => e.button === 1 && onOpen(entry.url, true)}
                onContextMenu={(e) => useOS.getState().openMenu(e, menu(entry))}
              >
                <Favicon url={entry.url} />
                <span className="truncate">{entry.title}</span>
              </button>
            ))}
          </section>
        ))}
        {!shown.length && (
          <p className="p-4 text-center opacity-60">
            {query ? "No results" : side === "history" ? "No history" : "No bookmarks"}
          </p>
        )}
      </div>
    </aside>
  );
}
