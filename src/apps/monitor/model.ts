// System Monitor's data. Processes are the open windows (one per app instance, owned by "ubuntu") plus the
// usual Ubuntu 24.04 daemons. CPU is a set of mean-reverting random walks, one per logical core the browser
// reports, pushed up by main-thread lag (a real measure of how busy the page is). Network and storage
// numbers are real: bytes this page has downloaded (Resource Timing) and the origin's storage estimate.
import { processName } from "../../os/executables";
import type { Win } from "../../os/windows";

export { formatBytes, formatRate } from "../../lib/units";

export const SAMPLES = 60;

/** An on/off preference, kept under "monitor.<id>" in the settings' flags. */
export type Option = { id: string; label: string; initial: boolean };
export const OPTIONS = {
  alert: { id: "alert", label: "Alert Before Ending or Killing Processes", initial: true },
  divide: { id: "divide", label: "Divide CPU Usage by CPU Count", initial: false },
  iec: { id: "iec", label: "Show Memory in IEC Units", initial: false },
  stacked: { id: "stacked", label: "Draw CPU Chart as Stacked Area Chart", initial: false },
  bits: { id: "bits", label: "Show Network Speed in Bits", initial: false },
} satisfies Record<string, Option>;

export type Column = Option & { key: SortKey; numeric?: boolean; width?: number };
const column = (key: SortKey, label: string, width?: number, numeric = false, initial = true): Column => ({
  id: `column.${key}`,
  key,
  label,
  width,
  numeric,
  initial,
});
/** The table's columns in order; the first one is always there. */
export const COLUMNS: Column[] = [
  column("name", "Process Name"),
  column("user", "User", 72),
  column("status", "Status", 88, false, false),
  column("cpu", "% CPU", 76, true),
  column("pid", "ID", 64, true),
  column("memory", "Memory", 96, true),
  column("diskRead", "Disk Read Total", 124, true),
  column("diskWrite", "Disk Write Total", 124, true),
  column("nice", "Priority", 84),
  column("started", "Started", 96, true, false),
  column("command", "Command Line", 260, false, false),
];

/** Next value of a mean-reverting random walk clamped to [min, max]. */
export function walkStep(value: number, min: number, max: number, random = Math.random): number {
  const pull = ((min + max) / 2 - value) * 0.05;
  return Math.min(max, Math.max(min, value + pull + (random() - 0.5) * (max - min) * 0.15));
}

export type Daemon = {
  name: string;
  pid: number;
  user: "root" | "ubuntu";
  memory: number;
  command: string;
  /** Who started it, when that is not its user's systemd. */
  parent?: number;
};

const INIT = 1;
const USER_SYSTEMD = 1801;
const SHELL = 1987;

/** What a fresh Ubuntu 24.04 session runs, with plausible resident memory in MiB. */
export const DAEMONS: Daemon[] = [
  { name: "systemd", pid: INIT, user: "root", memory: 12.4, command: "/sbin/init splash", parent: 0 },
  { name: "systemd-journald", pid: 342, user: "root", memory: 24.1, command: "/usr/lib/systemd/systemd-journald" },
  { name: "systemd-udevd", pid: 388, user: "root", memory: 7.2, command: "/usr/lib/systemd/systemd-udevd" },
  { name: "systemd-resolved", pid: 641, user: "root", memory: 13.5, command: "/usr/lib/systemd/systemd-resolved" },
  { name: "NetworkManager", pid: 812, user: "root", memory: 19.8, command: "/usr/sbin/NetworkManager --no-daemon" },
  { name: "polkitd", pid: 821, user: "root", memory: 9.6, command: "/usr/libexec/polkitd --no-debug" },
  { name: "snapd", pid: 845, user: "root", memory: 38.2, command: "/usr/lib/snapd/snapd" },
  { name: "cupsd", pid: 902, user: "root", memory: 6.1, command: "/usr/sbin/cupsd -l" },
  { name: "gdm3", pid: 1120, user: "root", memory: 8.7, command: "/usr/sbin/gdm3" },
  {
    name: "systemd",
    pid: USER_SYSTEMD,
    user: "ubuntu",
    memory: 10.9,
    command: "/usr/lib/systemd/systemd --user",
    parent: INIT,
  },
  { name: "pipewire", pid: 1812, user: "ubuntu", memory: 18.9, command: "/usr/bin/pipewire" },
  { name: "wireplumber", pid: 1815, user: "ubuntu", memory: 21.3, command: "/usr/bin/wireplumber" },
  { name: "pipewire-pulse", pid: 1817, user: "ubuntu", memory: 11.6, command: "/usr/bin/pipewire-pulse" },
  {
    name: "gnome-session-binary",
    pid: 1902,
    user: "ubuntu",
    memory: 17.2,
    command: "/usr/libexec/gnome-session-binary",
  },
  { name: "gnome-shell", pid: SHELL, user: "ubuntu", memory: 312.6, command: "/usr/bin/gnome-shell" },
  {
    name: "Xwayland",
    pid: 2044,
    user: "ubuntu",
    memory: 64.1,
    command: "/usr/bin/Xwayland :0 -rootless",
    parent: SHELL,
  },
  {
    name: "ibus-daemon",
    pid: 2098,
    user: "ubuntu",
    memory: 12.0,
    command: "/usr/bin/ibus-daemon --panel disable",
    parent: SHELL,
  },
  { name: "gsd-power", pid: 2140, user: "ubuntu", memory: 24.5, command: "/usr/libexec/gsd-power" },
  { name: "gsd-media-keys", pid: 2147, user: "ubuntu", memory: 26.0, command: "/usr/libexec/gsd-media-keys" },
  { name: "xdg-desktop-portal", pid: 2263, user: "ubuntu", memory: 15.4, command: "/usr/libexec/xdg-desktop-portal" },
  { name: "tracker-miner-fs-3", pid: 2301, user: "ubuntu", memory: 33.8, command: "/usr/libexec/tracker-miner-fs-3" },
  {
    name: "evolution-source-registry",
    pid: 2318,
    user: "ubuntu",
    memory: 28.7,
    command: "/usr/libexec/evolution-source-registry",
  },
];

export const pidOf = (id: string) => 3000 + [...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9000, 7);

export type Priority = "Very High" | "High" | "Normal" | "Low" | "Very Low";
export const NICE: Record<Priority, number> = { "Very High": -20, High: -5, Normal: 0, Low: 5, "Very Low": 19 };

export type Proc = {
  pid: number;
  parent: number;
  name: string;
  user: "root" | "ubuntu";
  /** The window this process draws, if it is an app. */
  windowId?: string;
  appId?: string;
  cpu: number;
  memory: number;
  diskRead: number;
  diskWrite: number;
  command: string;
  stopped: boolean;
  status: "Running" | "Sleeping" | "Stopped";
  nice: number;
  started: number;
};

export type ProcState = {
  cpu: Map<number, number>;
  stopped: Set<number>;
  nice: Map<number, number>;
  killed: Set<number>;
};

/** The process table for these windows; per-process state (CPU walks, stopped, nice) comes from `state`. */
export function processes(windows: Win[], state: ProcState, bootTime: number): Proc[] {
  const apps = windows.map((win): Omit<Proc, "status"> => {
    const pid = pidOf(win.id);
    return {
      pid,
      // GNOME Terminal's server is a service of the session; the shell launches everything else.
      parent: win.appId === "terminal" ? USER_SYSTEMD : SHELL,
      name: processName(win.appId),
      user: "ubuntu",
      windowId: win.id,
      appId: win.appId,
      cpu: 0,
      memory: 80 + (pid % 220),
      diskRead: (pid % 97) * 0.4,
      diskWrite: (pid % 31) * 0.2,
      command: `/usr/bin/${processName(win.appId)}`,
      stopped: false,
      nice: 0,
      started: bootTime + (pid % 600) * 1000,
    };
  });
  const daemons = DAEMONS.filter((daemon) => !state.killed.has(daemon.pid)).map((daemon): Omit<Proc, "status"> => ({
    ...daemon,
    parent: daemon.parent ?? (daemon.user === "root" ? INIT : USER_SYSTEMD),
    cpu: 0,
    diskRead: (daemon.pid % 89) * 1.3,
    diskWrite: (daemon.pid % 23) * 0.7,
    stopped: false,
    nice: 0,
    started: bootTime + daemon.pid * 50,
  }));
  return [...apps, ...daemons].map((proc) => {
    const stopped = state.stopped.has(proc.pid);
    const cpu = stopped ? 0 : (state.cpu.get(proc.pid) ?? 0);
    return {
      ...proc,
      stopped,
      cpu,
      status: stopped ? "Stopped" : cpu > 0.05 ? "Running" : "Sleeping",
      nice: state.nice.get(proc.pid) ?? proc.nice,
    };
  });
}

export type ViewFilter = "all" | "mine" | "active";

export function visibleProcesses(list: Proc[], filter: ViewFilter, query: string): Proc[] {
  const needle = query.trim().toLowerCase();
  return list.filter(
    (proc) =>
      (filter === "all" || (filter === "mine" ? proc.user === "ubuntu" : proc.cpu >= 0.05)) &&
      (!needle || proc.name.toLowerCase().includes(needle) || String(proc.pid).includes(needle)),
  );
}

export type SortKey =
  "name" | "user" | "status" | "cpu" | "pid" | "memory" | "diskRead" | "diskWrite" | "nice" | "started" | "command";

export function sortProcesses(list: Proc[], key: SortKey, descending: boolean): Proc[] {
  const sorted = [...list].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    const order = typeof left === "string" ? left.localeCompare(right as string) : (left as number) - (right as number);
    return order || a.pid - b.pid;
  });
  return descending ? sorted.reverse() : sorted;
}

export type Row = { proc: Proc; depth: number; children: boolean };

/** `list` as "Show Dependencies" lays it out: children under their parent, in the list's own order. */
export function processTree(list: Proc[], collapsed: ReadonlySet<number>): Row[] {
  const shown = new Set(list.map((proc) => proc.pid));
  const rows: Row[] = [];
  const add = (proc: Proc, depth: number) => {
    const children = list.filter((other) => other.parent === proc.pid);
    rows.push({ proc, depth, children: children.length > 0 });
    if (!collapsed.has(proc.pid)) for (const child of children) add(child, depth + 1);
  };
  // A process whose parent the filter hides starts its own branch.
  for (const proc of list) if (!shown.has(proc.parent)) add(proc, 0);
  return rows;
}

/** Bytes this page has received so far, from the Resource Timing API (0 where it is unavailable). */
export function bytesReceived(): number {
  if (typeof performance === "undefined" || !performance.getEntriesByType) return 0;
  return [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].reduce(
    (sum, entry) => sum + ((entry as PerformanceResourceTiming).transferSize || 0),
    0,
  );
}
