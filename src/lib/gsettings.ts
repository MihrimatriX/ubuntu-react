// `gsettings`: the schemas and keys of GNOME, Ubuntu's Dock and Night Light that this desktop really has. Each key maps
// to the preference Settings uses, so both always agree.
import { resolve } from "../os/fs";
import { DESKTOP_CORNERS, DESKTOP_ORDERS, type Settings } from "../os/settings";
import type { Command, IO } from "./shell";
import { joined } from "./text-commands";

type Key = {
  get: (settings: Settings, io: IO) => string;
  /** The preferences to change, or null when the value is not valid for this key. */
  set: (value: string, settings: Settings, io: IO) => Partial<Settings> | null;
};
type KeysOf<T> = { [K in keyof Settings]: Settings[K] extends T ? K : never }[keyof Settings];

/** An on/off key; `inverted` ones are stored the other way round. */
const bool = (key: KeysOf<boolean>, inverted = false): Key => ({
  get: (settings) => String(settings[key] !== inverted),
  set: (value) => (/^(true|false)$/.test(value) ? { [key]: (value === "true") !== inverted } : null),
});
const number = (
  key: KeysOf<number>,
  [min, max]: [number, number],
  { prefix = "", scale = 1, decimals = 0 }: { prefix?: string; scale?: number; decimals?: number } = {},
): Key => ({
  get: (settings) => `${prefix}${(settings[key] * scale).toFixed(decimals)}`,
  set(value) {
    const next = Number(value.replace(/^\w+ /, "")) / scale;
    return value && next >= min && next <= max ? { [key]: next } : null;
  },
});
/** A key with a fixed list of values: [what gsettings calls it, what it is stored as]. */
const choice = <K extends keyof Settings>(key: K, values: [string, Settings[K]][]): Key => ({
  get: (settings) => `'${values.find(([, stored]) => stored === settings[key])?.[0] ?? values[0]![0]}'`,
  set: (value) => {
    const found = values.find(([name]) => name === value);
    return found ? ({ [key]: found[1] } as Partial<Settings>) : null;
  },
});

const same = <T extends string>(...values: T[]) => values.map((value): [string, T] => [value, value]);
const WARMEST = 1700;
const COOLEST = 4700;

const SCHEMAS: Record<string, Record<string, Key>> = {
  "org.gnome.desktop.interface": {
    "clock-format": choice("clock24", [
      ["24h", true],
      ["12h", false],
    ]),
    "clock-show-date": bool("clockDate"),
    "clock-show-seconds": bool("clockSeconds"),
    "clock-show-weekday": bool("clockWeekday"),
    "color-scheme": choice("theme", [
      ["default", "light"],
      ["prefer-dark", "dark"],
      ["prefer-light", "light"],
    ]),
    "enable-animations": bool("reduceMotion", true),
    "enable-hot-corners": bool("hotCorner"),
    "show-battery-percentage": bool("batteryPercent"),
    "text-scaling-factor": {
      get: (settings) => (settings.largeText ? "1.25" : "1.0"),
      set: (value) => (Number(value) >= 0.5 && Number(value) <= 3 ? { largeText: Number(value) > 1 } : null),
    },
  },
  "org.gnome.desktop.a11y.interface": { "high-contrast": bool("highContrast") },
  "org.gnome.desktop.background": {
    "picture-uri": {
      get(settings, io) {
        const own = Object.entries(io.ctx.fs).find(([, node]) => node.content && node.content === settings.wallpaper);
        return `'file://${own?.[0] ?? `/usr/share/backgrounds/${settings.wallpaper.split("/").at(-1)}`}'`;
      },
      set(value, _settings, io) {
        const node = io.ctx.fs[resolve("/", decodeURI(value.replace(/^file:\/\//, "")))];
        return node?.mime?.startsWith("image/") && node.content ? { wallpaper: node.content } : null;
      },
    },
  },
  "org.gnome.desktop.calendar": { "show-weekdate": bool("weekNumbers") },
  "org.gnome.desktop.notifications": {
    "show-banners": bool("dnd", true),
    "show-in-lock-screen": bool("lockNotifications"),
  },
  "org.gnome.desktop.peripherals.mouse": {
    "left-handed": bool("leftHanded"),
    "natural-scroll": bool("naturalScroll"),
  },
  "org.gnome.desktop.privacy": { "remember-recent-files": bool("rememberRecent") },
  "org.gnome.desktop.session": { "idle-delay": number("blankMinutes", [0, 15], { prefix: "uint32 ", scale: 60 }) },
  "org.gnome.desktop.sound": { "allow-volume-above-100-percent": bool("overamplify") },
  "org.gnome.desktop.wm.preferences": { "num-workspaces": number("fixedWorkspaces", [1, 36]) },
  "org.gnome.mutter": { "dynamic-workspaces": bool("dynamicWorkspaces"), "edge-tiling": bool("edgeTiling") },
  "org.gnome.shell.app-switcher": { "current-workspace-only": bool("switcherAll", true) },
  "org.gnome.shell.extensions.dash-to-dock": {
    "click-action": choice("dockClickAction", same("focus-minimize-or-previews", "focus-or-previews", "minimize")),
    "dash-max-icon-size": number("dockIconSize", [16, 64]),
    "dock-fixed": bool("dockAutohide", true),
    "dock-position": choice("dockPosition", [
      ["LEFT", "left"],
      ["BOTTOM", "bottom"],
      ["RIGHT", "right"],
    ]),
    "extend-height": bool("dockPanel"),
    "show-trash": bool("dockTrash"),
  },
  "org.gnome.shell.extensions.ding": {
    arrangeorder: choice(
      "desktopOrder",
      DESKTOP_ORDERS.map((order) => [order.toUpperCase(), order]),
    ),
    "icon-size": choice("desktopIconSize", [
      ["tiny", 36],
      ["small", 48],
      ["standard", 64],
      ["large", 96],
    ]),
    "keep-arranged": bool("desktopKeepArranged"),
    "show-home": bool("showHome"),
    "show-trash": bool("showTrash"),
    "sort-special-folders": bool("desktopSortSpecial"),
    "start-corner": choice("desktopCorner", same(...DESKTOP_CORNERS)),
  },
  "org.gnome.settings-daemon.plugins.color": {
    "night-light-enabled": bool("nightLight"),
    "night-light-schedule-automatic": bool("nightLightSchedule"),
    "night-light-schedule-from": number("nightLightFrom", [0, 24], { decimals: 1 }),
    "night-light-schedule-to": number("nightLightTo", [0, 24], { decimals: 1 }),
    "night-light-temperature": {
      get: ({ nightLightWarmth: warmth }) => `uint32 ${Math.round(COOLEST - ((COOLEST - WARMEST) * warmth) / 100)}`,
      set(value) {
        const kelvin = Number(value.replace(/^uint32 /, ""));
        if (!(kelvin >= 1000 && kelvin <= 10000)) return null;
        const warmth = ((COOLEST - kelvin) / (COOLEST - WARMEST)) * 100;
        return { nightLightWarmth: Math.round(Math.min(Math.max(warmth, 0), 100)) };
      },
    },
  },
};

const USAGE = `Usage:
  gsettings COMMAND [ARGS…]

Commands:
  list-schemas              List installed schemas
  list-keys                 List keys in a schema
  list-recursively          List keys and values, recursively
  get                       Get the value of a key
  set                       Set the value of a key
  reset                     Reset the value of a key`;

export const gsettings: Command = ([action, schema = "", key = "", ...words], io) => {
  const { settings, defaults = settings } = io.ctx.env;
  const fail = (message: string) => {
    io.err(message);
    return { out: "", code: 1 };
  };
  if (!settings || !defaults) return fail("Failed to commit changes to dconf: no session");
  if (action === "list-schemas") return { out: joined(Object.keys(SCHEMAS).sort()) };
  const keys = SCHEMAS[schema];
  if (action === "list-recursively" && !schema)
    return {
      out: joined(
        Object.entries(SCHEMAS).flatMap(([name, all]) =>
          Object.entries(all).map(([entry, { get }]) => `${name} ${entry} ${get(settings, io)}`),
        ),
      ),
    };
  if (!/^(get|set|reset|list-keys|list-recursively)$/.test(action ?? "")) return fail(USAGE);
  if (!keys) return fail(`No such schema “${schema}”`);
  if (action === "list-keys") return { out: joined(Object.keys(keys)) };
  if (action === "list-recursively")
    return { out: joined(Object.entries(keys).map(([entry, { get }]) => `${schema} ${entry} ${get(settings, io)}`)) };
  const entry = keys[key];
  if (!entry) return fail(`No such key “${key}”`);
  if (action === "get") return { out: `${entry.get(settings, io)}\n` };
  const value = action === "reset" ? entry.get(defaults, io) : words.join(" ");
  const change = entry.set(value.replace(/^['"]|['"]$/g, ""), settings, io);
  // The default wallpaper is not a file here, so it goes back by its own address.
  const patch = change ?? (action === "reset" && key === "picture-uri" ? { wallpaper: defaults.wallpaper } : null);
  if (!patch) return fail("The provided value is outside of the valid range");
  for (const [name, next] of Object.entries(patch))
    io.effects.push({ type: "setting", key: name, value: next } as IO["effects"][number]);
  return { out: "" };
};
