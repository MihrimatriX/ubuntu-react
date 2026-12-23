// GNOME Logs: the current boot's journal (os/journal.ts) by category, newest first, with a search that can be narrowed
// to one field or a stretch of time, a panel with an entry's details, and export to a text file.
import { useMemo, useRef, useState } from "react";
import { HOME, dirname, write } from "../../os/fs";
import { PIDS, useJournal, type LogEntry } from "../../os/journal";
import { tryFs, useOS } from "../../os/store";
import { ChevronDown, FileText, Save, Search } from "../../os/symbolic";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";
import type { AppProps } from "../registry";

const CATEGORIES: Record<string, (entry: LogEntry) => boolean> = {
  Important: (entry) => !!entry.important,
  All: () => true,
  Applications: (entry) => /^(Started|app-)/.test(entry.message) || entry.source === "snapd",
  System: (entry) => entry.source !== "kernel",
  Security: (entry) => entry.source === "sudo" || /screen (un)?locked/i.test(entry.message),
  Hardware: (entry) => entry.source === "kernel" || entry.source === "bluetoothd",
};

/** Where the search looks, and how far back it goes. */
const FIELDS = {
  all: "All Available Fields",
  pid: "PID",
  source: "Process Name",
  message: "Message",
} as const;
const RANGES = { boot: ["Current Boot", Infinity], hour: ["Last Hour", 60], quarter: ["Last 15 Minutes", 15] } as const;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+F", "Search"],
      ["Ctrl+E", "Export logs to a file"],
    ],
  },
];

const fieldText = (entry: LogEntry): Record<keyof typeof FIELDS, string> => {
  const pid = PIDS[entry.source]?.toString() ?? "";
  return { pid, source: entry.source, message: entry.message, all: `${pid} ${entry.source} ${entry.message}` };
};
const time = (value: number) =>
  new Date(value).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
const exported = (entries: LogEntry[], host: string) =>
  entries
    .map(({ time: at, source, message }) => {
      const pid = PIDS[source];
      return `${new Date(at).toString().slice(4, 24)} ${host} ${source}${pid ? `[${pid}]` : ""}: ${message}\n`;
    })
    .join("");

export default function Logs({ windowId }: AppProps) {
  const entries = useJournal((state) => state.entries);
  const [category, setCategory] = useState("Important");
  const [query, setQuery] = useState<string | null>(null);
  const [field, setField] = useState<keyof typeof FIELDS>("all");
  const [range, setRange] = useState<keyof typeof RANGES>("boot");
  const [open, setOpen] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const filterButton = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const needle = query?.trim().toLowerCase() ?? "";
  const shown = useMemo(() => {
    const since = entries.length ? entries.at(-1)!.time - RANGES[range][1] * 60_000 : 0;
    return entries
      .filter(CATEGORIES[category]!)
      .filter((entry) => entry.time >= since && fieldText(entry)[field].toLowerCase().includes(needle))
      .reverse();
  }, [entries, category, needle, field, range]);

  const openFilter = () =>
    useOS.getState().openPopover(filterButton.current!, [
      { label: "What", heading: true },
      ...(Object.keys(FIELDS) as (keyof typeof FIELDS)[]).map((id) => ({
        label: FIELDS[id],
        checked: id === field,
        action: () => setField(id),
      })),
      "separator",
      { label: "When", heading: true },
      ...(Object.keys(RANGES) as (keyof typeof RANGES)[]).map((id) => ({
        label: RANGES[id][0],
        checked: id === range,
        action: () => setRange(id),
      })),
    ]);
  const closeSearch = () => {
    setQuery(null);
    setField("all");
    setRange("boot");
    root.current?.focus();
  };

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative flex h-full outline-none"
      onKeyDown={(event) => {
        const key = event.key.toLowerCase();
        if (event.ctrlKey && key === "f") setQuery(query ?? "");
        else if (event.ctrlKey && key === "e") setExporting(true);
        else return;
        event.preventDefault();
      }}
    >
      <HeaderSlot windowId={windowId} side="end">
        <HeaderButton
          label="Search"
          active={query !== null}
          onClick={() => (query === null ? setQuery("") : closeSearch())}
        >
          <Search />
        </HeaderButton>
        <HeaderButton label="Export Logs to a File" disabled={!shown.length} onClick={() => setExporting(true)}>
          <Save />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="logs" shortcuts={SHORTCUTS} />
      <nav aria-label="Categories" className="flex w-[180px] shrink-0 flex-col gap-0.5 bg-sidebar p-2">
        {Object.keys(CATEGORIES).map((name) => (
          <button
            key={name}
            aria-current={name === category ? "page" : undefined}
            className={`h-9 rounded-md px-3 text-left text-sm ${name === category ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
            onClick={() => {
              setCategory(name);
              setOpen(null);
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col bg-view">
        {query !== null && (
          <div className="flex gap-1.5 border-b border-line p-2">
            <input
              autoFocus
              value={query}
              aria-label="Search logs"
              placeholder="Search logs"
              className="field min-w-0 flex-1"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && closeSearch()}
            />
            <button ref={filterButton} aria-label="Search Options" className="btn gap-1 text-sm" onClick={openFilter}>
              {FIELDS[field]}
              {range !== "boot" && `, ${RANGES[range][0]}`}
              <ChevronDown className="size-3.5" />
            </button>
          </div>
        )}
        {shown.length ? (
          <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
            {shown.map((entry) => (
              <li key={entry.id} className={open === entry.id ? "bg-hover/50" : ""}>
                <button
                  aria-expanded={open === entry.id}
                  className="grid w-full grid-cols-[9rem_1fr_auto] items-baseline gap-3 px-4 py-2 text-left text-sm hover:bg-hover"
                  onClick={() => setOpen(open === entry.id ? null : entry.id)}
                >
                  <b className={`truncate ${entry.important ? "text-[#c7162b]" : ""}`}>{entry.source}</b>
                  <span className="truncate">{entry.message}</span>
                  <span className="text-xs tabular-nums text-fg-dim">{time(entry.time)}</span>
                </button>
                {open === entry.id && <Details entry={entry} />}
              </li>
            ))}
          </ul>
        ) : (
          <StatusPage
            compact
            icon={needle ? <Search /> : <FileText />}
            title={needle ? "No Results Found" : "No Log Entries"}
            description={needle ? "Try a different search" : undefined}
          />
        )}
      </div>
      {exporting && (
        <FilePicker
          mode="save"
          title="Export Logs"
          initialDir={HOME}
          initialName="log messages.txt"
          onCancel={() => setExporting(false)}
          onPick={(path) => {
            setExporting(false);
            const text = exported([...shown].reverse(), useOS.getState().settings.deviceName);
            if (!tryFs((fs) => write(fs, path, text), "Export")) return;
            toast(windowId, "Logs exported", {
              label: "Show in Files",
              run: () => useOS.getState().openApp("files", { filePath: dirname(path) }),
            });
          }}
        />
      )}
    </div>
  );
}

function Details({ entry }: { entry: LogEntry }) {
  const rows: [string, string | undefined][] = [
    ["Sender", entry.source],
    ["Message", entry.message],
    ["Time", new Date(entry.time).toLocaleString("en-US", { dateStyle: "full", timeStyle: "medium" })],
    ["Priority", entry.important ? "3 (error)" : "6 (info)"],
    ["Process ID", PIDS[entry.source]?.toString()],
  ];
  return (
    <dl className="grid select-text grid-cols-[8rem_1fr] gap-x-4 gap-y-1.5 px-4 pb-4 pt-1 text-sm">
      {rows.map(
        ([label, value]) =>
          value && (
            <div key={label} className="contents">
              <dt className="text-right text-fg-dim">{label}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
