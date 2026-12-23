// Every persisted preference: its type, its default (Ubuntu 24.04's own, from the ubuntu-settings package) and the
// fixed lists the settings choose from. Settings, Quick Settings and the apps all read this one slice.
import { APPS } from "../apps/registry";
import { DEFAULT_BOOKMARKS, type Bookmark } from "../apps/firefox/url";
import type { AngleUnit, Base } from "../lib/calc";
import type { DockPosition } from "../lib/snap";
import type { Mail } from "../lib/mail";
import type { LatLon, MapPlace } from "../lib/mercator";
import type { Place } from "../lib/weather";
import type { OwnPlaylist, Station } from "../apps/rhythmbox/Rhythmbox";
import type { Task, TaskList } from "../apps/todo/ToDo";
import { DEFAULT_CALENDARS, type CalendarEvent, type CalendarInfo } from "../lib/events";
import { DEFAULT_WALLPAPER } from "./wallpapers";

export const ACCENTS: Record<string, string> = {
  Orange: "#E95420",
  Bark: "#787859",
  Sage: "#657B69",
  Olive: "#4B8501",
  Viridian: "#03875B",
  Prussian: "#308280",
  Blue: "#0073E5",
  Purple: "#7764D8",
  Magenta: "#B34CB3",
  Red: "#DA3450",
};

/** Simulated radios: Wi-Fi networks (name, signal 0-3, secured) and paired Bluetooth devices. */
export const NETWORKS: [string, number, boolean][] = [
  ["Ubuntu-Home", 3, true],
  ["Noble-5G", 2, true],
  ["Cafe Free WiFi", 1, false],
];
export const WORLD_CITIES = [
  ["Istanbul", "Europe/Istanbul"],
  ["London", "Europe/London"],
  ["New York", "America/New_York"],
  ["Tokyo", "Asia/Tokyo"],
  ["Sydney", "Australia/Sydney"],
] as const;
export const BT_DEVICES = ["WH-1000XM4 Headphones", "MX Keys Keyboard", "Pixel 8"];
export const POWER_MODES = { performance: "Performance", balanced: "Balanced", "power-saver": "Power Saver" } as const;

/** Desktop icons: where new ones start, and what they can be sorted by. */
export const DESKTOP_CORNERS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
export const DESKTOP_ORDERS = ["name", "descendingname", "modifiedtime", "kind", "size"] as const;

export const DOCK_CLICK_ACTIONS = ["focus-minimize-or-previews", "focus-or-previews", "minimize"] as const;

/** `list` with `item` removed if present, appended otherwise (pins, Bluetooth devices, Ctrl+click selection). */
export const toggle = <T>(list: T[], item: T) =>
  list.includes(item) ? list.filter((other) => other !== item) : [...list, item];

export type Settings = {
  theme: "light" | "dark";
  accent: string;
  wallpaper: string;
  dockPosition: DockPosition;
  dockIconSize: number;
  dockAutohide: boolean;
  dockPanel: boolean;
  dockTrash: boolean;
  /** What a click on a focused app's dock icon does; `gsettings` changes it, as on a real install. */
  dockClickAction: (typeof DOCK_CLICK_ACTIONS)[number];
  pinned: string[];
  /** Ids of the optional apps (snaps) installed from App Center or with `snap install`. */
  snaps: string[];
  desktopIconSize: number;
  desktopCorner: (typeof DESKTOP_CORNERS)[number];
  desktopOrder: (typeof DESKTOP_ORDERS)[number];
  desktopKeepArranged: boolean;
  /** Whether sorting also moves Home and Trash. */
  desktopSortSpecial: boolean;
  showHome: boolean;
  showTrash: boolean;
  hotCorner: boolean;
  powerMode: keyof typeof POWER_MODES;
  wifiNetwork: string;
  btConnected: string[];
  blankMinutes: number;
  lockNotifications: boolean;
  clock24: boolean;
  volume: number;
  brightness: number;
  wifi: boolean;
  bluetooth: boolean;
  nightLight: boolean;
  dnd: boolean;
  deviceName: string;
  starred: string[];
  /** Accessibility: real effects, applied on <html> by main.tsx. */
  largeText: boolean;
  reduceMotion: boolean;
  highContrast: boolean;
  /** Mouse & Touchpad: stored like GNOME does, but the browser owns the actual pointer. */
  leftHanded: boolean;
  naturalScroll: boolean;
  pointerSpeed: number;
  /** Text Editor preferences (GNOME Text Editor's defaults). */
  editorLineNumbers: boolean;
  editorHighlightLine: boolean;
  editorWrap: boolean;
  editorRightMargin: boolean;
  editorFontSize: number;
  editorTabs: boolean;
  editorIndent: number;
  editorSpelling: boolean;
  editorMap: boolean;
  /** Unsaved text of documents that were open when their window closed or the page reloaded. */
  editorDrafts: { path: string | null; text: string }[];
  /** Terminal profile (GNOME Terminal's "Unnamed" profile). */
  termScheme: string;
  termFontSize: number;
  termCursor: "block" | "bar" | "underline";
  termBlink: boolean;
  /** Clocks: world clock time zones (also shown in the top bar's calendar) and alarms. */
  clocksWorld: string[];
  clocksAlarms: Alarm[];
  /** Calculator: mode, angle unit, and Programming mode's base and word size (bits). */
  calcMode: "basic" | "advanced" | "financial" | "programming" | "keyboard";
  calcAngle: AngleUnit;
  calcBase: Base;
  calcWordSize: 8 | 16 | 32 | 64;
  calcVariables: Record<string, number>;
  /** Firefox's bookmarks toolbar. */
  firefoxBookmarks: Bookmark[];
  /** Pages visited in normal windows, newest first. */
  firefoxHistory: { url: string; title: string; time: number }[];
  firefoxHome: string;
  firefoxEngine: string;
  /** Calendar events by local day ("YYYY-MM-DD"); also listed in the top bar's calendar. */
  calendarEvents: CalendarEvent[];
  calendars: CalendarInfo[];
  calendarView: "week" | "month";
  /** Files: how folders are shown, and the sidebar's bookmarks. */
  filesView: "grid" | "list";
  filesSort: { key: "name" | "size" | "mtime" | "type"; descending: boolean };
  filesHidden: boolean;
  filesZoom: number;
  filesBookmarks: string[];
  /** MIME pattern → app chosen in Settings › Apps or "Open With". */
  defaultApps: Record<string, string>;
  /** Apps whose notifications are turned off. */
  mutedApps: string[];
  /** Activities search: apps themselves, and the apps that may not add results. */
  searchApps: boolean;
  searchOff: string[];
  /** Plain on/off switches of Settings pages, by name (see useFlag). */
  flags: Record<string, boolean>;
  overamplify: boolean;
  batteryPercent: boolean;
  /** Night Light: warmth 0–100, and hours it runs when it is on a schedule. */
  nightLightWarmth: number;
  nightLightSchedule: boolean;
  nightLightFrom: number;
  nightLightTo: number;
  edgeTiling: boolean;
  dynamicWorkspaces: boolean;
  fixedWorkspaces: number;
  /** Alt+Tab lists the windows of every workspace instead of only the current one. */
  switcherAll: boolean;
  /** Top bar clock and calendar. */
  clockWeekday: boolean;
  clockDate: boolean;
  clockSeconds: boolean;
  weekNumbers: boolean;
  rememberRecent: boolean;
  /** Days after which trashed files are deleted for good; 0 keeps them. */
  trashDays: number;
  /** Characters copied from the Characters app, newest first. */
  recentCharacters: string[];
  monitorInterval: number;
  monitorTree: boolean;
  /** Videos: volume 0–1, and playlists' repeat and shuffle. */
  playerVolume: number;
  playerRepeat: boolean;
  /** Mines: best times (seconds, fastest first) per "rows×cols×mines", and right-click question marks. */
  minesScores: Record<string, number[]>;
  minesQuestions: boolean;
  /** AisleRiot: cards per deal, and how the games went. */
  solitaireDraw: 1 | 3;
  solitaireStats: { played: number; won: number };
  /** Best Mahjongg times in seconds and Quadrapassel points, best first. */
  mahjonggScores: number[];
  quadrapasselScores: number[];
  /** Thunderbird's messages in all folders; null until it is opened for the first time. */
  mails: Mail[] | null;
  /** Rhythmbox, by file path: stars 0–5, how often and when it last played. */
  musicStats: Record<string, { rating: number; plays: number; last: number }>;
  musicPlaylists: OwnPlaylist[];
  radioStations: Station[];
  weatherPlaces: Place[];
  weatherFahrenheit: boolean;
  mapsView: LatLon & { zoom: number };
  mapsPlaces: MapPlace[];
  todos: Task[];
  todoLists: TaskList[];
};

/** A Clocks alarm. `days` are 0 (Sunday) … 6; empty means "once". */
export type Alarm = {
  id: number;
  hour: number;
  minute: number;
  name: string;
  days: number[];
  enabled: boolean;
  /** Minutes the alarm rings before giving up, and how long Snooze waits. */
  ring?: number;
  snooze?: number;
  /** Set while the alarm is snoozed: when it rings again. */
  snoozedUntil?: number;
};

/** Whether the network is up: the browser's own connection, and Wi-Fi or the wired one switched on here. */
export const isOnline = ({ wifi, flags }: Settings) => navigator.onLine && (wifi || flags.wired !== false);

/** Whether Night Light is tinting the screen at `now`: switched on and, with a schedule, inside its hours. */
export function nightLightActive(settings: Settings, now: Date): boolean {
  const { nightLight, nightLightSchedule, nightLightFrom: from, nightLightTo: to } = settings;
  if (!nightLight || !nightLightSchedule) return nightLight;
  const hour = now.getHours() + now.getMinutes() / 60;
  return from <= to ? hour >= from && hour < to : hour >= from || hour < to;
}

/** Defaults follow Ubuntu 24.04's ubuntu-settings package (dock favorites, desktop icons, hot corner…). */
export const defaultSettings = (): Settings => ({
  theme: "light",
  accent: ACCENTS.Orange!,
  wallpaper: DEFAULT_WALLPAPER,
  dockPosition: "left",
  dockIconSize: 48,
  dockAutohide: false,
  dockPanel: true,
  dockTrash: true,
  dockClickAction: "focus-minimize-or-previews",
  desktopIconSize: 48,
  desktopCorner: "bottom-right",
  desktopOrder: "name",
  desktopKeepArranged: false,
  desktopSortSpecial: false,
  showHome: true,
  showTrash: false,
  hotCorner: false,
  powerMode: "balanced",
  wifiNetwork: "Ubuntu-Home",
  btConnected: [],
  blankMinutes: 5,
  lockNotifications: true,
  pinned: APPS.filter((app) => app.pinned).map((app) => app.id),
  snaps: ["mines", "calendar", "sudoku", "solitaire", "mahjongg", "weather", "maps"],
  clock24: true,
  volume: 60,
  brightness: 100,
  wifi: true,
  bluetooth: false,
  nightLight: false,
  dnd: false,
  deviceName: "ubuntu",
  starred: [],
  largeText: false,
  reduceMotion: false,
  highContrast: false,
  leftHanded: false,
  naturalScroll: false,
  pointerSpeed: 0,
  editorLineNumbers: false,
  editorHighlightLine: false,
  editorWrap: true,
  editorRightMargin: false,
  editorFontSize: 14,
  editorTabs: true,
  editorIndent: 8,
  editorSpelling: false,
  editorMap: false,
  editorDrafts: [],
  termScheme: "yaru",
  termFontSize: 15,
  termCursor: "block",
  termBlink: true,
  clocksWorld: WORLD_CITIES.map(([, zone]) => zone),
  clocksAlarms: [],
  calcMode: "basic",
  calcAngle: "degrees",
  calcBase: 10,
  calcWordSize: 64,
  calcVariables: {},
  firefoxBookmarks: DEFAULT_BOOKMARKS,
  firefoxHistory: [],
  firefoxHome: "about:home",
  firefoxEngine: "duckduckgo",
  calendarEvents: [],
  calendars: DEFAULT_CALENDARS,
  calendarView: "month",
  filesView: "grid",
  filesSort: { key: "name", descending: false },
  filesHidden: false,
  filesZoom: 2,
  filesBookmarks: [],
  defaultApps: {},
  mutedApps: [],
  searchApps: true,
  searchOff: [],
  flags: {},
  overamplify: false,
  batteryPercent: false,
  nightLightWarmth: 50,
  nightLightSchedule: false,
  nightLightFrom: 20,
  nightLightTo: 6,
  edgeTiling: true,
  dynamicWorkspaces: true,
  fixedWorkspaces: 4,
  switcherAll: false,
  clockWeekday: false,
  clockDate: true,
  clockSeconds: false,
  weekNumbers: false,
  rememberRecent: true,
  trashDays: 0,
  recentCharacters: [],
  monitorInterval: 1,
  monitorTree: false,
  solitaireDraw: 1,
  solitaireStats: { played: 0, won: 0 },
  mahjonggScores: [],
  quadrapasselScores: [],
  mails: null,
  musicStats: {},
  musicPlaylists: [],
  radioStations: [],
  weatherPlaces: [],
  weatherFahrenheit: false,
  mapsView: { lat: 30, lon: 15, zoom: 3 },
  mapsPlaces: [],
  todos: [],
  todoLists: [],
  playerVolume: 0.8,
  playerRepeat: false,
  minesScores: {},
  minesQuestions: true,
});
