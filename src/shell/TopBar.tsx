// GNOME top bar: workspace pill (→ Overview), clock (→ calendar + notifications), status icons
// (→ Quick Settings). The clock re-renders exactly on minute boundaries; the top-left pixel is the hot
// corner (opens the Overview when enabled); battery state comes from the Battery Status API when available.
import { useEffect, useState } from "react";
import {
  Battery,
  BellOff,
  Bluetooth,
  Moon,
  Plane,
  Power,
  Volume0,
  Volume1,
  Volume2,
  VolumeX,
  Wifi,
  Wifi1,
  Wifi2,
} from "../os/symbolic";
import { NETWORKS, nightLightActive, useOS, type Settings } from "../os/store";
import { isFullscreen, workspaceCount } from "../os/windows";
import { CalendarPopover } from "./CalendarPopover";
import { QuickSettings } from "./QuickSettings";

/** Current time, refreshed at each minute boundary (or every second). */
export function useMinute(seconds = false): Date {
  const [now, setNow] = useState(() => new Date());
  const step = seconds ? 1000 : 60_000;
  useEffect(() => {
    const timer = setTimeout(() => setNow(new Date()), step - (Date.now() % step) + 20);
    return () => clearTimeout(timer);
  }, [now, step]);
  return now;
}

type BatteryManager = EventTarget & { level: number; charging: boolean };

/** Real battery level/charging state where the browser exposes it, otherwise a full, charging battery. */
export function useBattery() {
  const [battery, setBattery] = useState({ level: 100, charging: true });
  useEffect(() => {
    let manager: BatteryManager | undefined;
    const read = () => manager && setBattery({ level: Math.round(manager.level * 100), charging: manager.charging });
    const getBattery = (navigator as Navigator & { getBattery?: () => Promise<BatteryManager> }).getBattery;
    getBattery
      ?.call(navigator)
      .then((found) => {
        manager = found;
        read();
        ["levelchange", "chargingchange"].forEach((type) => found.addEventListener(type, read));
      })
      .catch(() => undefined);
    return () => ["levelchange", "chargingchange"].forEach((type) => manager?.removeEventListener(type, read));
  }, []);
  return battery;
}

export function VolumeIcon({ volume, className }: { volume: number; className?: string }) {
  const Icon = volume === 0 ? VolumeX : volume < 34 ? Volume0 : volume < 67 ? Volume1 : Volume2;
  return <Icon className={className} />;
}

/** The status glyphs of the top bar and the lock screen, in GNOME's order. */
export function StatusIcons({ settings }: { settings: Settings }) {
  const battery = useBattery();
  const signal = NETWORKS.find(([name]) => name === settings.wifiNetwork)?.[1] ?? 3;
  const Signal = signal > 2 ? Wifi : signal > 1 ? Wifi2 : Wifi1;
  return (
    <>
      {nightLightActive(settings, new Date()) && <Moon />}
      {settings.bluetooth && settings.btConnected.length > 0 && <Bluetooth />}
      {settings.wifi ? <Signal /> : !settings.bluetooth && <Plane />}
      <VolumeIcon volume={settings.volume} />
      <Battery {...battery} />
      {settings.batteryPercent && <span className="-ml-1 font-normal tabular-nums">{battery.level} %</span>}
    </>
  );
}

export const formatTime = (date: Date, clock24: boolean, seconds = false) =>
  date.toLocaleTimeString("en-US", {
    hour: clock24 ? "2-digit" : "numeric",
    minute: "2-digit",
    second: seconds ? "2-digit" : undefined,
    hour12: !clock24,
  });

/** The clock as Settings › Date & Time wants it: "Wed Aug 28  14:05:09". */
function clockLabel(now: Date, { clockWeekday, clockDate, clockSeconds, clock24 }: Settings) {
  const day = [
    clockWeekday && now.toLocaleDateString("en-US", { weekday: "short" }),
    clockDate && now.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
  ].filter(Boolean);
  return [day.join(" "), formatTime(now, clock24, clockSeconds)].filter(Boolean).join("\u00a0\u00a0");
}

export function TopBar() {
  const settings = useOS((state) => state.settings);
  const now = useMinute(settings.clockSeconds);
  const workspace = useOS((state) => state.workspace);
  const count = useOS(workspaceCount);
  const overlay = useOS((state) => state.overlay);
  const unread = useOS((state) => state.notes.length > 0);
  const covered = useOS(isFullscreen);
  const popover = useOS((state) => state.panel);
  const setPopover = useOS((state) => state.setPanel);
  useEffect(() => {
    if (popover === "none") return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setPopover("none");
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [popover, setPopover]);
  const toggle = (next: "calendar" | "quick") => setPopover(popover === next ? "none" : next);
  const pill = "flex h-6 items-center rounded-full px-3 hover:bg-white/15 aria-expanded:bg-white/20";

  return (
    <header
      className={`fixed inset-x-0 top-0 z-[6000] h-8 items-center justify-between bg-[#131313] px-1.5 text-sm font-bold text-[#f2f2f2] ${covered ? "hidden" : "flex"}`}
    >
      <div
        aria-hidden
        className="absolute left-0 top-0 size-1"
        onPointerEnter={() =>
          settings.hotCorner && useOS.getState().setOverlay(overlay === "none" ? "overview" : "none")
        }
      />
      <button
        aria-label="Activities"
        aria-expanded={overlay !== "none"}
        className={`${pill} gap-1.5`}
        onWheel={(e) => useOS.getState().switchWorkspace(workspace + Math.sign(e.deltaY))}
        onClick={() => useOS.getState().setOverlay(overlay === "none" ? "overview" : "none")}
      >
        {Array.from({ length: count }, (_, index) => (
          <i
            key={index}
            className={`block h-2 rounded-full bg-[#f2f2f2] transition-all ${index === workspace ? "w-8" : "w-2 opacity-50"}`}
          />
        ))}
      </button>
      <button
        aria-expanded={popover === "calendar"}
        className={`${pill} absolute left-1/2 -translate-x-1/2 gap-2 whitespace-nowrap tabular-nums`}
        onClick={() => toggle("calendar")}
      >
        {clockLabel(now, settings)}
        {settings.dnd ? (
          <BellOff className="size-3.5" />
        ) : (
          unread && <i className="block size-1.5 rounded-full bg-white" />
        )}
      </button>
      <button
        aria-label="System menu"
        aria-expanded={popover === "quick"}
        className={`${pill} gap-2.5 [&>svg]:size-4`}
        onWheel={(e) => useOS.getState().showOsd("volume", -Math.sign(e.deltaY) * 5)}
        onClick={() => toggle("quick")}
      >
        <StatusIcons settings={settings} />
        <Power />
      </button>
      {popover !== "none" && (
        <>
          <div className="fixed inset-0 top-8" onPointerDown={() => setPopover("none")} />
          {popover === "calendar" ? (
            <CalendarPopover onClose={() => setPopover("none")} />
          ) : (
            <QuickSettings close={() => setPopover("none")} />
          )}
        </>
      )}
    </header>
  );
}
