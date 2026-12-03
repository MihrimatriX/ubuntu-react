// System Monitor's data. Processes are the open windows (one per app instance, owned by "ubuntu") plus the
// usual Ubuntu 24.04 daemons. CPU is a set of mean-reverting random walks, one per logical core the browser
// reports, pushed up by main-thread lag (a real measure of how busy the page is). Network and storage
// numbers are real: bytes this page has downloaded (Resource Timing) and the origin's storage estimate.
import type { Win } from "../../os/windows";

export const SAMPLES = 60;

/** Next value of a mean-reverting random walk clamped to [min, max]. */
export function walkStep(value: number, min: number, max: number, random = Math.random): number {
  const pull = ((min + max) / 2 - value) * 0.05;
  return Math.min(max, Math.max(min, value + pull + (random() - 0.5) * (max - min) * 0.15));
}

export type Daemon = { name: string; pid: number; user: "root" | "ubuntu"; memory: number; command: string };

/** What a fresh Ubuntu 24.04 session runs, with plausible resident memory in MiB. */
export const DAEMONS: Daemon[] = [
  { name: "systemd", pid: 1, user: "root", memory: 12.4, command: "/sbin/init splash" },
  { name: "systemd-journald", pid: 342, user: "root", memory: 24.1, command: "/usr/lib/systemd/systemd-journald" },
  { name: "systemd-udevd", pid: 388, user: "root", memory: 7.2, command: "/usr/lib/systemd/systemd-udevd" },
  { name: "systemd-resolved", pid: 641, user: "root", memory: 13.5, command: "/usr/lib/systemd/systemd-resolved" },
  { name: "NetworkManager", pid: 812, user: "root", memory: 19.8, command: "/usr/sbin/NetworkManager --no-daemon" },
  { name: "polkitd", pid: 821, user: "root", memory: 9.6, command: "/usr/libexec/polkitd --no-debug" },
  { name: "snapd", pid: 845, user: "root", memory: 38.2, command: "/usr/lib/snapd/snapd" },
  { name: "cupsd", pid: 902, user: "root", memory: 6.1, command: "/usr/sbin/cupsd -l" },
  { name: "gdm3", pid: 1120, user: "root", memory: 8.7, command: "/usr/sbin/gdm3" },
  { name: "systemd", pid: 1801, user: "ubuntu", memory: 10.9, command: "/usr/lib/systemd/systemd --user" },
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
  { name: "gnome-shell", pid: 1987, user: "ubuntu", memory: 312.6, command: "/usr/bin/gnome-shell" },
  { name: "Xwayland", pid: 2044, user: "ubuntu", memory: 64.1, command: "/usr/bin/Xwayland :0 -rootless" },
  { name: "ibus-daemon", pid: 2098, user: "ubuntu", memory: 12.0, command: "/usr/bin/ibus-daemon --panel disable" },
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
  nice: number;
  started: number;
};

/** The executable behind each app, as `ps` (and so System Monitor) names it on Ubuntu 24.04. */
export const EXECUTABLES: Record<string, string> = {
  firefox: "firefox",
  files: "nautilus",
  terminal: "gnome-terminal-server",
  "text-editor": "gnome-text-editor",
  calculator: "gnome-calculator",
  "image-viewer": "loupe",
  "system-monitor": "gnome-system-monitor",
  settings: "gnome-control-center",
  clocks: "gnome-clocks",
  mines: "gnome-mines",
};

export type ProcState = {
  cpu: Map<number, number>;
  stopped: Set<number>;
  nice: Map<number, number>;
  killed: Set<number>;
};

/** The process table for these windows; per-process state (CPU walks, stopped, nice) comes from `state`. */
export function processes(windows: Win[], state: ProcState, bootTime: number): Proc[] {
  const apps: Proc[] = windows.map((win) => {
    const pid = pidOf(win.id);
    return {
      pid,
      name: EXECUTABLES[win.appId] ?? win.appId,
      user: "ubuntu",
      windowId: win.id,
      appId: win.appId,
      cpu: 0,
      memory: 80 + (pid % 220),
      diskRead: (pid % 97) * 0.4,
      diskWrite: (pid % 31) * 0.2,
      command: `/usr/bin/${EXECUTABLES[win.appId] ?? win.appId}`,
      stopped: false,
      nice: 0,
      started: bootTime + (pid % 600) * 1000,
    };
  });
  const daemons: Proc[] = DAEMONS.filter((daemon) => !state.killed.has(daemon.pid)).map((daemon) => ({
    ...daemon,
    cpu: 0,
    diskRead: (daemon.pid % 89) * 1.3,
    diskWrite: (daemon.pid % 23) * 0.7,
    stopped: false,
    nice: 0,
    started: bootTime + daemon.pid * 50,
  }));
  return [...apps, ...daemons].map((proc) => {
    const stopped = state.stopped.has(proc.pid);
    return {
      ...proc,
      stopped,
      cpu: stopped ? 0 : (state.cpu.get(proc.pid) ?? 0),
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

export type SortKey = "name" | "user" | "cpu" | "pid" | "memory" | "diskRead" | "diskWrite" | "nice";

export function sortProcesses(list: Proc[], key: SortKey, descending: boolean): Proc[] {
  const sorted = [...list].sort((a, b) => {
    const left = a[key];
    const right = b[key];
    const order = typeof left === "string" ? left.localeCompare(right as string) : (left as number) - (right as number);
    return order || a.pid - b.pid;
  });
  return descending ? sorted.reverse() : sorted;
}

/** "1.2 MB", "312.6 MB", "2.1 GB" — GNOME uses decimal units. Input in bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${Math.round(bytes)} bytes`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** Bytes this page has received so far, from the Resource Timing API (0 where it is unavailable). */
export function bytesReceived(): number {
  if (typeof performance === "undefined" || !performance.getEntriesByType) return 0;
  return [...performance.getEntriesByType("navigation"), ...performance.getEntriesByType("resource")].reduce(
    (sum, entry) => sum + ((entry as PerformanceResourceTiming).transferSize || 0),
    0,
  );
}
