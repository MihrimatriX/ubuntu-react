// The Processes page: a sortable process table (or tree) with app icons, a search bar (Ctrl+F or just type), a
// right-click menu (Stop, Continue, End, Kill, Change Priority, Properties) and the End Process action bar.
// Ending an app's process closes its window (asking to save first); killing closes it outright. Root
// processes refuse, as they would without an administrator password.
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Cog } from "../../os/symbolic";
import { appById } from "../registry";
import { useOS, type MenuItem } from "../../os/store";
import { Dialog } from "../../shell/chrome";
import { StatusPage } from "../../shell/adw";
import {
  COLUMNS,
  formatBytes,
  NICE,
  OPTIONS,
  processes,
  processTree,
  sortProcesses,
  visibleProcesses,
  type Priority,
  type Proc,
  type ProcState,
  type SortKey,
  type ViewFilter,
} from "./model";
import { useOption } from "./preferences";

const NAME_WIDTH = 180;
const cores = navigator.hardwareConcurrency || 4;

const BOOT = Date.now() - 42 * 60_000;
const MIB = 1024 * 1024;

export const priorityOf = (nice: number): Priority =>
  nice <= -20 ? "Very High" : nice < 0 ? "High" : nice === 0 ? "Normal" : nice < 19 ? "Low" : "Very Low";

type Confirm = { kind: "end" | "kill"; proc: Proc } | { kind: "denied"; proc: Proc; verb: string } | null;

/** A cell's text, for every column but the name. */
function cellText(proc: Proc, key: SortKey, iec: boolean, divide: boolean): string {
  switch (key) {
    case "cpu":
      return (divide ? proc.cpu / cores : proc.cpu).toFixed(2);
    case "memory":
    case "diskRead":
    case "diskWrite":
      return formatBytes(proc[key] * MIB, iec);
    case "nice":
      return priorityOf(proc.nice);
    case "started":
      return new Date(proc.started).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: false });
    default:
      return String(proc[key]);
  }
}

export function Processes({
  filter,
  tree,
  searching,
  setSearching,
  procState,
  setProcState,
}: {
  filter: ViewFilter;
  /** Lists children under the process that started them. */
  tree: boolean;
  searching: boolean;
  setSearching: (searching: boolean) => void;
  procState: ProcState;
  setProcState: Dispatch<SetStateAction<ProcState>>;
}) {
  const windows = useOS((state) => state.windows);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: "cpu", descending: true });
  const [selected, setSelected] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [details, setDetails] = useState<"properties" | "priority" | null>(null);
  const table = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const all = processes(windows, procState, BOOT);
  const isOn = useOption();
  const columns = COLUMNS.filter((column, index) => !index || isOn(column));
  const [iec, divide] = [isOn(OPTIONS.iec), isOn(OPTIONS.divide)];
  const [collapsed, setCollapsed] = useState<ReadonlySet<number>>(new Set());
  const sorted = sortProcesses(visibleProcesses(all, filter, searching ? query : ""), sort.key, sort.descending);
  const layout = tree ? processTree(sorted, collapsed) : sorted.map((proc) => ({ proc, depth: 0, children: false }));
  const rows = layout.map(({ proc }) => proc);
  const current = rows.find((proc) => proc.pid === selected) ?? null;
  const expand = (pid: number, open: boolean) =>
    setCollapsed((before) => {
      const next = new Set(before);
      if (open) next.delete(pid);
      else next.add(pid);
      return next;
    });

  useEffect(() => {
    if (searching) search.current?.focus();
    else setQuery("");
  }, [searching]);

  const update = (change: (state: ProcState) => Partial<ProcState>) =>
    setProcState((state) => ({ ...state, ...change(state) }));

  const signal = (proc: Proc, kind: "stop" | "continue" | "end" | "kill") => {
    if (proc.user === "root") {
      setConfirm({ kind: "denied", proc, verb: kind === "continue" ? "continue" : kind });
      return;
    }
    if (kind === "stop") update((state) => ({ stopped: new Set(state.stopped).add(proc.pid) }));
    else if (kind === "continue")
      update((state) => {
        const stopped = new Set(state.stopped);
        stopped.delete(proc.pid);
        return { stopped };
      });
    else {
      if (proc.windowId) {
        const os = useOS.getState();
        if (kind === "end") os.requestClose(proc.windowId);
        else os.closeWindow(proc.windowId);
      } else update((state) => ({ killed: new Set(state.killed).add(proc.pid) }));
      setSelected(null);
    }
    table.current?.focus();
  };

  const ask = (kind: "end" | "kill", proc: Proc) =>
    isOn(OPTIONS.alert) ? setConfirm({ kind, proc }) : signal(proc, kind);

  const menuFor = (proc: Proc): MenuItem[] => [
    { label: "Properties", shortcut: "Alt+Enter", action: () => setDetails("properties") },
    "separator",
    { label: "Change Priority…", action: () => setDetails("priority") },
    "separator",
    { label: "Stop", shortcut: "Ctrl+S", disabled: proc.stopped, action: () => signal(proc, "stop") },
    { label: "Continue", shortcut: "Ctrl+C", disabled: !proc.stopped, action: () => signal(proc, "continue") },
    "separator",
    { label: "End", shortcut: "Ctrl+E", action: () => ask("end", proc) },
    { label: "Kill", shortcut: "Ctrl+K", action: () => ask("kill", proc) },
  ];

  const onKeyDown = (event: React.KeyboardEvent) => {
    const index = rows.findIndex((proc) => proc.pid === selected);
    const ctrl = event.ctrlKey && !event.shiftKey && !event.altKey;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = rows[Math.min(rows.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)))];
      if (next) setSelected(next.pid);
    } else if (current && tree && (event.key === "ArrowRight" || event.key === "ArrowLeft"))
      expand(current.pid, event.key === "ArrowRight");
    else if (current && ctrl && event.key === "e") ask("end", current);
    else if (current && ctrl && event.key === "k") ask("kill", current);
    else if (current && ctrl && event.key === "s") signal(current, "stop");
    else if (current && ctrl && event.key === "c") signal(current, "continue");
    else if (current && event.altKey && event.key === "Enter") setDetails("properties");
    else if (current && event.key === "ContextMenu") {
      const row = table.current?.querySelector<HTMLElement>(`[data-pid="${current.pid}"]`);
      const rect = row?.getBoundingClientRect();
      if (rect)
        useOS
          .getState()
          .openMenu({ clientX: rect.left + 40, clientY: rect.bottom, preventDefault() {} }, menuFor(current));
    } else if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.altKey && !event.metaKey) {
      // Type-ahead opens the search bar, as in GNOME.
      setQuery(event.key);
      setSearching(true);
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      {searching && (
        <div className="flex justify-center border-b border-line bg-header px-3 py-2">
          <input
            ref={search}
            type="search"
            aria-label="Search processes"
            placeholder="Search processes"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setSearching(false);
                table.current?.focus();
              } else if (event.key === "ArrowDown") {
                setSelected(rows[0]?.pid ?? null);
                table.current?.focus();
              }
            }}
            className="field w-full max-w-md"
          />
        </div>
      )}
      <div
        ref={table}
        tabIndex={0}
        role="grid"
        aria-label="Processes"
        aria-rowcount={rows.length}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 overflow-auto bg-view outline-none"
      >
        {rows.length ? (
          <table
            className="w-full table-fixed text-sm"
            style={{ minWidth: columns.reduce((sum, column) => sum + (column.width ?? NAME_WIDTH), 0) }}
          >
            <thead className="sticky top-0 z-10 bg-view text-left text-xs">
              <tr className="border-b border-line">
                {columns.map((column) => {
                  const active = sort.key === column.key;
                  return (
                    <th
                      key={column.key}
                      aria-sort={active ? (sort.descending ? "descending" : "ascending") : "none"}
                      style={{ width: column.width }}
                      className="p-0 font-normal"
                    >
                      <button
                        className={`flex w-full items-center gap-1 whitespace-nowrap px-3 py-1.5 hover:bg-hover ${column.numeric ? "justify-end" : ""} ${active ? "font-bold" : "text-fg-dim"}`}
                        onClick={() =>
                          setSort({ key: column.key, descending: active ? !sort.descending : !!column.numeric })
                        }
                      >
                        {column.label}
                        {active &&
                          (sort.descending ? <ArrowDown className="size-3" /> : <ArrowUp className="size-3" />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {layout.map(({ proc, depth, children }) => {
                const isSelected = proc.pid === selected;
                const icon = proc.appId ? appById(proc.appId)?.icon : undefined;
                return (
                  <tr
                    key={proc.pid}
                    data-pid={proc.pid}
                    aria-selected={isSelected}
                    aria-level={tree ? depth + 1 : undefined}
                    aria-expanded={children ? !collapsed.has(proc.pid) : undefined}
                    onClick={() => setSelected(proc.pid)}
                    onDoubleClick={() => setDetails("properties")}
                    onContextMenu={(event) => {
                      setSelected(proc.pid);
                      useOS.getState().openMenu(event, menuFor(proc));
                    }}
                    className={`${isSelected ? "bg-accent/20" : "hover:bg-hover"} ${proc.stopped ? "text-fg-dim" : ""}`}
                  >
                    <td className="truncate px-3 py-1.5">
                      <span className="flex items-center gap-2" style={{ paddingLeft: depth * 18 }}>
                        {tree && (
                          <button
                            aria-label={collapsed.has(proc.pid) ? "Expand" : "Collapse"}
                            className={`-mx-1 rounded p-0.5 hover:bg-hover ${children ? "" : "invisible"}`}
                            onClick={(event) => {
                              event.stopPropagation();
                              expand(proc.pid, collapsed.has(proc.pid));
                            }}
                          >
                            <ChevronRight
                              className={`size-3 transition-transform ${collapsed.has(proc.pid) ? "" : "rotate-90"}`}
                            />
                          </button>
                        )}
                        {icon ? (
                          <img src={icon} alt="" className="size-4 shrink-0" />
                        ) : (
                          <Cog className="size-4 shrink-0 text-fg-dim" />
                        )}
                        <span className="truncate">{proc.name}</span>
                      </span>
                    </td>
                    {columns.slice(1).map((column) => (
                      <td
                        key={column.key}
                        className={`truncate px-3 ${column.numeric ? "text-right tabular-nums" : ""}`}
                      >
                        {cellText(proc, column.key, iec, divide)}
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <StatusPage compact icon={<Cog />} title="No Processes Found" description="Try a different search" />
        )}
      </div>
      <footer className="flex items-center justify-end gap-2 border-t border-line bg-header px-3 py-2">
        <button className="btn btn-danger" disabled={!current} onClick={() => current && ask("end", current)}>
          End Process
        </button>
      </footer>

      {confirm && confirm.kind !== "denied" && (
        <Dialog
          title={`${confirm.kind === "end" ? "End" : "Kill"} the selected process “${confirm.proc.name}” (PID: ${confirm.proc.pid})?`}
          body={`${confirm.kind === "end" ? "Ending" : "Killing"} a process may destroy data, break the session or introduce a security risk. Only unresponsive processes should be ${confirm.kind === "end" ? "ended" : "killed"}.`}
          onCancel={() => setConfirm(null)}
          actions={[
            {
              label: confirm.kind === "end" ? "End Process" : "Kill Process",
              style: "danger",
              run: () => {
                setConfirm(null);
                signal(confirm.proc, confirm.kind as "end" | "kill");
              },
            },
          ]}
        />
      )}
      {confirm?.kind === "denied" && (
        <Dialog
          title={`Cannot ${confirm.verb} process with PID ${confirm.proc.pid}`}
          body="Operation not permitted. This process belongs to the system."
          onCancel={() => setConfirm(null)}
          actions={[]}
          cancelLabel="OK"
        />
      )}
      {details === "properties" && current && <Properties proc={current} onClose={() => setDetails(null)} />}
      {details === "priority" && current && (
        <ChangePriority
          proc={current}
          onCancel={() => setDetails(null)}
          onChange={(nice) => {
            setDetails(null);
            if (current.user === "root" || nice < 0)
              setConfirm({ kind: "denied", proc: current, verb: "change priority of" });
            else update((state) => ({ nice: new Map(state.nice).set(current.pid, nice) }));
          }}
        />
      )}
    </>
  );
}

function Properties({ proc, onClose }: { proc: Proc; onClose: () => void }) {
  const seconds = Math.round((Date.now() - proc.started) / 1000);
  const rows: [string, string][] = [
    ["Process Name", proc.name],
    ["User", proc.user],
    ["Status", proc.status],
    ["Memory", formatBytes(proc.memory * MIB)],
    ["Virtual Memory", formatBytes(proc.memory * 4.2 * MIB)],
    ["Resident Memory", formatBytes(proc.memory * 1.3 * MIB)],
    ["Shared Memory", formatBytes(proc.memory * 0.35 * MIB)],
    ["CPU", `${proc.cpu.toFixed(2)} %`],
    ["CPU Time", `${Math.floor(seconds / 600)}:${String(Math.floor(seconds / 10) % 60).padStart(2, "0")}`],
    ["Started", new Date(proc.started).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })],
    ["Nice", String(proc.nice)],
    ["Priority", priorityOf(proc.nice)],
    ["ID", String(proc.pid)],
    ["Command Line", proc.command],
  ];
  return (
    <Dialog title={`${proc.name} (PID ${proc.pid})`} onCancel={onClose} actions={[]} cancelLabel="Close">
      <dl className="max-h-80 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-view text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 px-3 py-2">
            <dt className="shrink-0 text-fg-dim">{label}</dt>
            <dd className="min-w-0 break-all text-right">{value}</dd>
          </div>
        ))}
      </dl>
    </Dialog>
  );
}

function ChangePriority({
  proc,
  onCancel,
  onChange,
}: {
  proc: Proc;
  onCancel: () => void;
  onChange: (nice: number) => void;
}) {
  const [nice, setNice] = useState(proc.nice);
  return (
    <Dialog
      title={`Change Priority of Process “${proc.name}” (PID: ${proc.pid})`}
      body="The priority of a process is given by its nice value. A lower nice value corresponds to a higher priority."
      onCancel={onCancel}
      actions={[{ label: "Change Priority", style: "accent", run: () => onChange(nice) }]}
    >
      <div
        role="radiogroup"
        aria-label="Priority"
        className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view"
      >
        {(Object.entries(NICE) as [Priority, number][]).map(([label, value]) => (
          <label key={label} className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-hover">
            <input
              type="radio"
              name="priority"
              checked={nice === value}
              onChange={() => setNice(value)}
              className="accent-[var(--accent)]"
            />
            <span className="flex-1">{label}</span>
            <span className="text-xs text-fg-dim">nice {value}</span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}
