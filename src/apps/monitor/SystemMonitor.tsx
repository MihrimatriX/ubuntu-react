// GNOME System Monitor 46: Processes, Resources and File Systems in an AdwViewSwitcher. One sampler here
// ticks at the chosen interval and feeds both the process table and the history graphs (see model.ts for where
// each number comes from).
import { useEffect, useRef, useState } from "react";
import { Cpu, HardDrive, List, Search } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { HeaderButton, MainMenu, ViewSwitcher, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { bytesReceived, DAEMONS, pidOf, SAMPLES, walkStep, type ProcState, type ViewFilter } from "./model";
import { Processes } from "./processes";
import { Resources, type History } from "./resources";
import { FileSystems } from "./filesystems";
import { Preferences } from "./preferences";

export { walkStep };

type Tab = "processes" | "resources" | "filesystems";
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: "processes", label: "Processes", icon: <List /> },
  { id: "resources", label: "Resources", icon: <Cpu /> },
  { id: "filesystems", label: "File Systems", icon: <HardDrive /> },
];

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Processes",
    shortcuts: [
      ["Ctrl+F", "Search processes"],
      ["Ctrl+S", "Stop process"],
      ["Ctrl+C", "Continue process"],
      ["Ctrl+E", "End process"],
      ["Ctrl+K", "Kill process"],
      ["Alt+Enter", "Show process properties"],
    ],
  },
  {
    title: "View",
    shortcuts: [
      ["Ctrl+D", "Show dependencies"],
      ["Ctrl+,", "Preferences"],
    ],
  },
  { title: "Tabs", shortcuts: TABS.map(({ label }, index) => [`Alt+${index + 1}`, `Go to ${label}`]) },
];

/** Busy daemons get a little CPU; most sit at 0 most of the time, as on a real idle desktop. */
const DAEMON_CPU: Record<string, number> = { "gnome-shell": 9, Xwayland: 3, pipewire: 1.5, "tracker-miner-fs-3": 2 };

/** A minute of made-up history so the graphs do not open on a flat line. */
const warmUp = (start: number, min: number, max: number) => {
  const series = [start];
  while (series.length < SAMPLES) series.push(walkStep(series.at(-1)!, min, max));
  return series;
};
const flat = (value: number) => Array.from({ length: SAMPLES }, () => value);

export default function SystemMonitor({ windowId }: AppProps) {
  const [tab, setTab] = useState<Tab>("processes");
  const [filter, setFilter] = useState<ViewFilter>("mine");
  const [searching, setSearching] = useState(false);
  const [preferences, setPreferences] = useState(false);
  const interval = useOS((state) => state.settings.monitorInterval);
  const tree = useOS((state) => state.settings.monitorTree);
  const toggleTree = () => useOS.getState().setSetting("monitorTree", !tree);
  const cores = navigator.hardwareConcurrency || 4;
  const [history, setHistory] = useState<History>(() => ({
    cpu: Array.from({ length: cores }, () => warmUp(6, 1, 18)),
    memory: warmUp(32, 30, 34),
    swap: warmUp(0.4, 0.2, 0.8),
    received: flat(0),
    sent: flat(0),
    totalReceived: bytesReceived(),
    totalSent: 0,
  }));
  const [procState, setProcState] = useState<ProcState>(() => ({
    cpu: new Map(),
    stopped: new Set(),
    nice: new Map(),
    killed: new Set(),
  }));
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let last = performance.now();
    let lastReceived = bytesReceived();
    const tick = () => {
      // Main-thread lag beyond the interval: a real (if rough) sign of how busy the page is.
      const now = performance.now();
      const lag = Math.max(0, now - last - interval * 1000);
      last = now;
      const windows = useOS.getState().windows;
      const load = windows.length * 3 + Math.min(40, lag / 10);
      const received = bytesReceived();
      const receivedNow = Math.max(0, received - lastReceived);
      lastReceived = received;
      // A request is a few hundred bytes of headers; a little background chatter keeps Sending alive.
      const sentNow = receivedNow ? 400 + receivedNow * 0.02 : Math.random() < 0.3 ? 120 + Math.random() * 300 : 0;
      setHistory((current) => ({
        cpu: current.cpu.map((series) => [...series.slice(1), walkStep(series.at(-1)!, 1 + load / 3, 18 + load)]),
        memory: [
          ...current.memory.slice(1),
          walkStep(current.memory.at(-1)!, 28 + windows.length, 34 + windows.length * 2),
        ],
        swap: [...current.swap.slice(1), walkStep(current.swap.at(-1)!, 0.2, 0.8)],
        received: [...current.received.slice(1), receivedNow / interval],
        sent: [...current.sent.slice(1), sentNow / interval],
        totalReceived: received,
        totalSent: current.totalSent + sentNow,
      }));
      setProcState((current) => {
        const cpu = new Map<number, number>();
        for (const win of windows) {
          const pid = pidOf(win.id);
          cpu.set(pid, walkStep(current.cpu.get(pid) ?? 1, 0, win.appId === "firefox" ? 12 : 5));
        }
        for (const daemon of DAEMONS) {
          const max = DAEMON_CPU[daemon.name] ?? 0.4;
          cpu.set(
            daemon.pid,
            Math.random() < (DAEMON_CPU[daemon.name] ? 0.9 : 0.15)
              ? walkStep(current.cpu.get(daemon.pid) ?? 0, 0, max)
              : 0,
          );
        }
        return { ...current, cpu };
      });
    };
    const timer = setInterval(tick, interval * 1000);
    return () => clearInterval(timer);
  }, [interval]);

  useEffect(() => {
    root.current?.focus();
  }, []);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey && /^[1-3]$/.test(event.key)) setTab(TABS[Number(event.key) - 1]!.id);
    else if (event.ctrlKey && event.key.toLowerCase() === "f" && tab === "processes") setSearching(true);
    else if (event.ctrlKey && event.key.toLowerCase() === "d" && tab === "processes") toggleTree();
    else if (event.ctrlKey && event.key === ",") setPreferences(true);
    else return;
    event.preventDefault();
  };

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="relative flex h-full flex-col bg-window outline-none"
    >
      {tab === "processes" && (
        <HeaderSlot windowId={windowId} side="start">
          <HeaderButton label="Search" active={searching} onClick={() => setSearching(!searching)}>
            <Search />
          </HeaderButton>
        </HeaderSlot>
      )}
      <ViewSwitcher windowId={windowId} pages={TABS} value={tab} onChange={setTab} narrowBelow={720} />
      <MainMenu
        windowId={windowId}
        appId="system-monitor"
        shortcuts={SHORTCUTS}
        items={[
          ...(
            [
              ["active", "Active Processes"],
              ["all", "All Processes"],
              ["mine", "My Processes"],
            ] as const
          ).map(([id, label]) => ({
            label,
            checked: filter === id,
            disabled: tab !== "processes",
            action: () => setFilter(id),
          })),
          "separator",
          {
            label: "Show Dependencies",
            shortcut: "Ctrl+D",
            checked: tree,
            disabled: tab !== "processes",
            action: toggleTree,
          },
          "separator",
          { label: "Preferences", shortcut: "Ctrl+,", action: () => setPreferences(true) },
        ]}
      />
      {tab === "processes" && (
        <Processes
          filter={filter}
          tree={tree}
          searching={searching}
          setSearching={setSearching}
          procState={procState}
          setProcState={setProcState}
        />
      )}
      {tab === "resources" && <Resources history={history} seconds={SAMPLES * interval} />}
      {tab === "filesystems" && <FileSystems />}
      {preferences && <Preferences onClose={() => setPreferences(false)} />}
    </div>
  );
}
