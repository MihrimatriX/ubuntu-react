// GNOME 46 Quick Settings: action row (battery, screenshot, settings, lock, power menu), volume/brightness
// sliders and a toggle grid. Toggles with an arrow open an in-place submenu (Wi-Fi networks, Bluetooth
// devices, power modes). Every control writes straight to the persisted settings slice.
import { useState, type ReactNode } from "react";
import {
  Battery,
  Bluetooth,
  Camera,
  Check,
  ChevronRight,
  Gauge,
  GaugeFast,
  GaugeSlow,
  Lock,
  Moon,
  Plane,
  Power,
  Settings,
  Sun,
  SunMoon,
  Wifi,
} from "../os/symbolic";
import { openScreenshotTool } from "./Screenshot";
import { BT_DEVICES, NETWORKS, POWER_MODES, toggle, useOS, type Settings as SettingsType } from "../os/store";
import { Range } from "./chrome";
import { endSession } from "./EndSession";
import { useBattery, VolumeIcon } from "./TopBar";

type Option = { label: string; active?: boolean; select: () => void };

function Toggle({
  label,
  subtitle,
  icon,
  on,
  onToggle,
  open,
  onOpen,
}: {
  label: string;
  subtitle?: string;
  icon: ReactNode;
  on: boolean;
  onToggle: () => void;
  open?: boolean;
  onOpen?: () => void;
}) {
  const tone = on ? "bg-accent text-white hover:brightness-110" : "bg-fg/10 hover:bg-fg/15";
  return (
    <div className={`flex h-12 overflow-hidden rounded-full ${open ? "ring-2 ring-fg/25" : ""}`}>
      <button
        aria-pressed={on}
        onClick={onToggle}
        className={`flex min-w-0 flex-1 items-center gap-3 pl-4 text-left [&>svg]:size-4 [&>svg]:shrink-0 ${tone} ${onOpen ? "" : "pr-4"}`}
      >
        {icon}
        <span className="min-w-0">
          <b className="block truncate text-sm">{label}</b>
          {subtitle && <span className="block truncate text-xs opacity-80">{subtitle}</span>}
        </span>
      </button>
      {onOpen && (
        <button
          aria-label={`${label} options`}
          aria-expanded={open}
          onClick={onOpen}
          className={`grid w-10 place-items-center border-l border-line ${tone}`}
        >
          <ChevronRight className={`size-4 transition-transform ${open ? "rotate-90" : ""}`} />
        </button>
      )}
    </div>
  );
}

function Slider({
  icon,
  value,
  label,
  max,
  onChange,
  onIcon,
}: {
  icon: ReactNode;
  value: number;
  label: string;
  max?: number;
  onChange: (value: number) => void;
  onIcon?: () => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <button
        aria-label={onIcon ? `Mute ${label}` : label}
        onClick={onIcon}
        disabled={!onIcon}
        className="rounded-full p-1.5 hover:bg-fg/10 disabled:hover:bg-transparent [&>svg]:size-4"
      >
        {icon}
      </button>
      <Range value={value} max={max} label={label} onChange={onChange} className="w-full" />
    </div>
  );
}

const circle = "grid size-9 place-items-center rounded-full bg-fg/10 hover:bg-fg/15 [&>svg]:size-4";

export function QuickSettings({ close }: { close: () => void }) {
  const settings = useOS((state) => state.settings);
  const battery = useBattery();
  const os = useOS.getState();
  const [menu, setMenu] = useState<"power" | "wifi" | "bluetooth" | "mode" | null>(null);
  const set = <K extends keyof SettingsType>(key: K, value: SettingsType[K]) => os.setSetting(key, value);
  const run = (action: () => void) => () => {
    close();
    action();
  };
  const toggleMenu = (name: typeof menu) => () => setMenu(menu === name ? null : name);
  const airplane = !settings.wifi && !settings.bluetooth;

  const submenus: Record<string, { title: string; options: Option[] }> = {
    power: {
      title: "Power Off",
      options: [
        { label: "Suspend", select: run(() => os.setLocked(true)) },
        { label: "Restart…", select: run(() => endSession("restart")) },
        { label: "Power Off…", select: run(() => endSession("poweroff")) },
        { label: "Log Out…", select: run(() => endSession("logout")) },
      ],
    },
    wifi: {
      title: "Wi-Fi",
      options: NETWORKS.map(([name]) => ({
        label: name,
        active: settings.wifi && settings.wifiNetwork === name,
        select: () => {
          set("wifi", true);
          set("wifiNetwork", name);
        },
      })),
    },
    bluetooth: {
      title: "Bluetooth",
      options: BT_DEVICES.map((device) => ({
        label: device,
        active: settings.bluetooth && settings.btConnected.includes(device),
        select: () => {
          set("bluetooth", true);
          set("btConnected", toggle(settings.btConnected, device));
        },
      })),
    },
    mode: {
      title: "Power Mode",
      options: (Object.keys(POWER_MODES) as SettingsType["powerMode"][]).map((mode) => ({
        label: POWER_MODES[mode],
        active: settings.powerMode === mode,
        select: () => set("powerMode", mode),
      })),
    },
  };
  const open = menu ? submenus[menu] : undefined;

  return (
    <div className="anim-drop absolute right-1.5 top-10 flex w-[400px] flex-col gap-3 rounded-[14px] border border-line bg-shell p-4 font-normal text-fg shadow-2xl">
      <div className="flex items-center gap-2">
        <button
          className="flex h-9 items-center gap-2 rounded-full px-3 text-sm font-bold hover:bg-fg/10"
          onClick={run(() => os.openApp("settings", { args: ["power"] }))}
        >
          <Battery {...battery} className="size-4" />
          {battery.level} %
        </button>
        <div className="flex-1" />
        <button aria-label="Take Screenshot" className={circle} onClick={run(openScreenshotTool)}>
          <Camera />
        </button>
        <button aria-label="Settings" className={circle} onClick={run(() => os.openApp("settings"))}>
          <Settings />
        </button>
        <button aria-label="Lock Screen" className={circle} onClick={run(() => os.setLocked(true))}>
          <Lock />
        </button>
        <button
          aria-label="Power Off / Log Out"
          aria-expanded={menu === "power"}
          className={circle}
          onClick={toggleMenu("power")}
        >
          <Power />
        </button>
      </div>
      <Slider
        icon={<VolumeIcon volume={settings.volume} />}
        label="Volume"
        max={settings.overamplify ? 150 : 100}
        value={settings.volume}
        onChange={(value) => set("volume", value)}
        onIcon={() => set("volume", settings.volume ? 0 : 50)}
      />
      <Slider
        icon={<Sun />}
        label="Brightness"
        value={settings.brightness}
        onChange={(value) => set("brightness", Math.max(10, value))}
      />
      <div className="grid grid-cols-2 gap-2">
        <Toggle
          label="Wi-Fi"
          subtitle={settings.wifi ? settings.wifiNetwork : undefined}
          icon={<Wifi />}
          on={settings.wifi}
          onToggle={() => set("wifi", !settings.wifi)}
          open={menu === "wifi"}
          onOpen={toggleMenu("wifi")}
        />
        <Toggle
          label="Bluetooth"
          subtitle={
            settings.bluetooth && settings.btConnected.length ? `${settings.btConnected.length} connected` : undefined
          }
          icon={<Bluetooth />}
          on={settings.bluetooth}
          onToggle={() => set("bluetooth", !settings.bluetooth)}
          open={menu === "bluetooth"}
          onOpen={toggleMenu("bluetooth")}
        />
        <Toggle
          label="Power Mode"
          subtitle={POWER_MODES[settings.powerMode]}
          icon={{ performance: <GaugeFast />, balanced: <Gauge />, "power-saver": <GaugeSlow /> }[settings.powerMode]}
          on={settings.powerMode !== "balanced"}
          onToggle={toggleMenu("mode")}
          open={menu === "mode"}
          onOpen={toggleMenu("mode")}
        />
        <Toggle
          label="Night Light"
          icon={<Moon />}
          on={settings.nightLight}
          onToggle={() => set("nightLight", !settings.nightLight)}
        />
        <Toggle
          label="Dark Style"
          icon={<SunMoon />}
          on={settings.theme === "dark"}
          onToggle={() => set("theme", settings.theme === "dark" ? "light" : "dark")}
        />
        <Toggle
          label="Airplane Mode"
          icon={<Plane />}
          on={airplane}
          onToggle={() => {
            set("wifi", airplane);
            set("bluetooth", false);
          }}
        />
      </div>
      {open && (
        <div
          className="anim-drop flex flex-col rounded-[18px] bg-card p-1.5 shadow-sm ring-1 ring-line/50"
          role="menu"
          aria-label={open.title}
        >
          <b className="px-3 pb-1 pt-2 text-sm">{open.title}</b>
          {open.options.map((option) => (
            <button
              key={option.label}
              role="menuitem"
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-hover"
              onClick={option.select}
            >
              <span className="flex-1">{option.label}</span>
              {option.active && <Check className="size-4" />}
            </button>
          ))}
          {menu !== "power" && (
            <button
              className="rounded-lg px-3 py-2 text-left text-sm text-fg-dim hover:bg-hover"
              onClick={run(() => os.openApp("settings", { args: [menu === "mode" ? "power" : menu!] }))}
            >
              {open.title} Settings
            </button>
          )}
        </div>
      )}
    </div>
  );
}
