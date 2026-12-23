// App registry: one entry per app. Dock, App Grid, search, "Open With" and MIME → app routing all read
// this list, so adding an app = one entry here + one component file. Components are code-split via lazy().
import { lazy, type FC, type LazyExoticComponent } from "react";
import { ICONS } from "../os/icons";

export type AppProps = { windowId: string; filePath?: string; args?: string[] };

export type AppDef = {
  id: string;
  name: string;
  description: string;
  icon: string;
  component: LazyExoticComponent<FC<AppProps>>;
  defaultSize: { w: number; h: number };
  minSize?: { w: number; h: number };
  singleInstance?: boolean;
  /** In the dock on a fresh install. */
  pinned?: boolean;
  /** A snap that App Center (or `snap install`) adds and removes; everything else ships with the system. */
  optional?: boolean;
  /** App grid folder that holds this app. */
  folder?: string;
  /** Header bar with a bottom border: the app's own tab bar ("toolbar") or GNOME Terminal's always-dark GTK 3 one. */
  header?: "toolbar" | "dark";
  /** MIME types this app can open; "type/*" matches a whole family. */
  opens?: string[];
  keywords?: string;
  /** Extra launch actions in the dock's menu (the .desktop file's Actions). */
  actions?: { label: string; args: string[] }[];
  /** The app draws its own title-bar content (e.g. Firefox tabs) instead of a centered title. */
  hideTitle?: boolean;
  /** F11 shows its window full screen. */
  fullscreen?: boolean;
  /** Width of the app's sidebar; the header bar is split so the sidebar pane gets its own (slot "sidebar"). */
  sidebarWidth?: number;
  /** Shown in the app's About dialog: the version Ubuntu 24.04 ships, and who makes it. */
  about: { version: string; developer: string; website: string; license?: string };
};

const GNOME = (version: string, project: string) => ({
  version,
  developer: "The GNOME Project",
  website: `https://apps.gnome.org/${project}/`,
});

const LIBREOFFICE = {
  version: "24.2.7",
  developer: "The Document Foundation",
  website: "https://www.libreoffice.org/",
  license: "Mozilla Public License 2.0",
};

export const APPS: AppDef[] = [
  {
    id: "firefox",
    name: "Firefox",
    description: "Browse the World Wide Web",
    icon: ICONS.firefox,
    component: lazy(() => import("./firefox/Firefox")),
    defaultSize: { w: 1000, h: 680 },
    minSize: { w: 420, h: 300 },
    pinned: true,
    hideTitle: true,
    header: "toolbar",
    fullscreen: true,
    opens: ["text/html"],
    keywords: "web browser internet",
    actions: [{ label: "New Private Window", args: ["--private-window"] }],
    about: {
      version: "146.0",
      developer: "Mozilla",
      website: "https://www.mozilla.org/firefox/",
      license: "Mozilla Public License 2.0",
    },
  },
  {
    id: "thunderbird",
    name: "Thunderbird Mail",
    description: "Send and receive mail",
    icon: ICONS.thunderbird,
    component: lazy(() => import("./thunderbird/Thunderbird")),
    defaultSize: { w: 1100, h: 680 },
    minSize: { w: 560, h: 360 },
    pinned: true,
    keywords: "email mail inbox message",
    about: {
      version: "140.6.0esr",
      developer: "MZLA Technologies",
      website: "https://www.thunderbird.net/",
      license: "Mozilla Public License 2.0",
    },
  },
  {
    id: "files",
    name: "Files",
    description: "Access and organize files",
    icon: ICONS.files,
    component: lazy(() => import("./files/Files")),
    sidebarWidth: 208,
    defaultSize: { w: 880, h: 560 },
    hideTitle: true,
    minSize: { w: 480, h: 320 },
    pinned: true,
    opens: ["inode/directory"],
    keywords: "nautilus folder explorer",
    about: GNOME("46.2", "Nautilus"),
  },
  {
    id: "rhythmbox",
    name: "Rhythmbox",
    description: "Play and organize your music collection",
    icon: ICONS.rhythmbox,
    component: lazy(() => import("./rhythmbox/Rhythmbox")),
    defaultSize: { w: 940, h: 600 },
    minSize: { w: 560, h: 340 },
    singleInstance: true,
    pinned: true,
    opens: ["audio/*"],
    keywords: "music audio player song radio playlist",
    about: { version: "3.4.7", developer: "The Rhythmbox Team", website: "https://wiki.gnome.org/Apps/Rhythmbox" },
  },
  {
    id: "libreoffice-writer",
    name: "LibreOffice Writer",
    description: "Create and edit text and images in letters, reports, documents and web pages",
    icon: ICONS["libreoffice-writer"],
    component: lazy(() => import("./writer/Writer")),
    defaultSize: { w: 1060, h: 720 },
    minSize: { w: 560, h: 380 },
    pinned: true,
    fullscreen: true,
    opens: ["application/vnd.oasis.opendocument.text"],
    keywords: "word document office odt text letter",
    about: LIBREOFFICE,
  },
  {
    id: "libreoffice-calc",
    name: "LibreOffice Calc",
    description: "Perform calculations, analyze information and manage lists in spreadsheets",
    icon: ICONS["libreoffice-calc"],
    component: lazy(() => import("./calc/Calc")),
    defaultSize: { w: 1080, h: 700 },
    minSize: { w: 560, h: 380 },
    fullscreen: true,
    opens: ["application/vnd.oasis.opendocument.spreadsheet", "text/csv", "text/tab-separated-values"],
    keywords: "excel spreadsheet office ods table formula",
    about: LIBREOFFICE,
  },
  {
    id: "app-center",
    name: "App Center",
    description: "Discover, install and remove apps",
    icon: ICONS["app-center"],
    component: lazy(() => import("./appcenter/AppCenter")),
    defaultSize: { w: 960, h: 640 },
    minSize: { w: 560, h: 400 },
    singleInstance: true,
    pinned: true,
    keywords: "store software snap install uninstall apps",
    about: { version: "1.0.0", developer: "Canonical", website: "https://snapcraft.io/snap-store" },
  },
  {
    id: "help",
    name: "Help",
    description: "Get help with Ubuntu",
    icon: ICONS.help,
    component: lazy(() => import("./help/Help")),
    defaultSize: { w: 820, h: 620 },
    minSize: { w: 380, h: 320 },
    pinned: true,
    keywords: "yelp guide documentation manual shortcuts",
    about: { ...GNOME("42.2", "Yelp"), website: "https://wiki.gnome.org/Apps/Yelp" },
  },
  {
    id: "terminal",
    name: "Terminal",
    description: "Use the command line",
    icon: ICONS.terminal,
    component: lazy(() => import("./terminal/Terminal")),
    defaultSize: { w: 760, h: 480 },
    minSize: { w: 360, h: 220 },
    header: "dark",
    fullscreen: true,
    keywords: "shell console command bash",
    about: {
      version: "3.52.0",
      developer: "The GNOME Project",
      website: "https://help.gnome.org/users/gnome-terminal/",
    },
  },
  {
    id: "text-editor",
    name: "Text Editor",
    description: "Edit text files",
    icon: ICONS["text-editor"],
    component: lazy(() => import("./editor/TextEditor")),
    defaultSize: { w: 780, h: 560 },
    minSize: { w: 360, h: 240 },
    fullscreen: true,
    opens: ["text/*", "application/json"],
    keywords: "gedit gnome-text-editor notepad code",
    about: GNOME("46.3", "TextEditor"),
  },
  {
    id: "calculator",
    name: "Calculator",
    description: "Perform arithmetic, scientific or financial calculations",
    icon: ICONS.calculator,
    component: lazy(() => import("./calculator/Calculator")),
    defaultSize: { w: 360, h: 560 },
    minSize: { w: 320, h: 480 },
    singleInstance: true,
    hideTitle: true,
    keywords: "math",
    about: GNOME("46.1", "Calculator"),
  },
  {
    id: "image-viewer",
    name: "Image Viewer",
    description: "View images",
    icon: ICONS["image-viewer"],
    component: lazy(() => import("./imageviewer/ImageViewer")),
    defaultSize: { w: 820, h: 600 },
    minSize: { w: 360, h: 260 },
    folder: "Utilities",
    fullscreen: true,
    opens: ["image/*"],
    keywords: "photo picture loupe eog",
    about: GNOME("46.3", "Loupe"),
  },
  {
    id: "videos",
    name: "Videos",
    description: "Play movies",
    icon: ICONS.videos,
    component: lazy(() => import("./videos/Videos")),
    defaultSize: { w: 860, h: 560 },
    minSize: { w: 420, h: 300 },
    fullscreen: true,
    opens: ["video/*", "audio/*"],
    keywords: "video movie film clip music player media totem",
    about: GNOME("43.0", "Totem"),
  },
  {
    id: "camera",
    name: "Camera",
    description: "Take pictures and videos",
    icon: ICONS.camera,
    component: lazy(() => import("./camera/Camera")),
    defaultSize: { w: 800, h: 600 },
    minSize: { w: 360, h: 320 },
    singleInstance: true,
    keywords: "webcam photo picture snapshot cheese",
    about: GNOME("46.2", "Snapshot"),
  },
  {
    id: "document-viewer",
    name: "Document Viewer",
    description: "View multi-page documents",
    icon: ICONS["document-viewer"],
    component: lazy(() => import("./documentviewer/DocumentViewer")),
    defaultSize: { w: 860, h: 660 },
    minSize: { w: 420, h: 320 },
    folder: "Utilities",
    fullscreen: true,
    opens: ["application/pdf"],
    keywords: "pdf document evince reader",
    about: GNOME("46.3", "Evince"),
  },
  {
    id: "system-monitor",
    name: "System Monitor",
    description: "View current processes and monitor system state",
    icon: ICONS["system-monitor"],
    component: lazy(() => import("./monitor/SystemMonitor")),
    defaultSize: { w: 860, h: 600 },
    minSize: { w: 480, h: 320 },
    singleInstance: true,
    keywords: "task manager process cpu memory",
    about: GNOME("46.0", "SystemMonitor"),
  },
  {
    id: "settings",
    name: "Settings",
    description: "Utility to configure the GNOME desktop",
    icon: ICONS.settings,
    component: lazy(() => import("./settings/Settings")),
    sidebarWidth: 240,
    defaultSize: { w: 900, h: 620 },
    minSize: { w: 560, h: 400 },
    singleInstance: true,
    keywords: "preferences control wallpaper background appearance dock",
    about: GNOME("46.0", "Settings"),
  },
  {
    id: "clocks",
    name: "Clocks",
    description: "Clocks for world times, plus alarms, stopwatch and a timer",
    icon: ICONS.clocks,
    component: lazy(() => import("./clocks/Clocks")),
    defaultSize: { w: 760, h: 620 },
    minSize: { w: 420, h: 380 },
    singleInstance: true,
    keywords: "time stopwatch timer world alarm",
    about: GNOME("46.0", "Clocks"),
  },
  {
    id: "characters",
    name: "Characters",
    description: "Find and copy unusual characters and emoji",
    icon: ICONS.characters,
    component: lazy(() => import("./characters/Characters")),
    sidebarWidth: 200,
    defaultSize: { w: 760, h: 540 },
    minSize: { w: 460, h: 320 },
    singleInstance: true,
    folder: "Utilities",
    keywords: "emoji symbols unicode special",
    about: GNOME("46.0", "Characters"),
  },
  {
    id: "disk-usage",
    name: "Disk Usage Analyzer",
    description: "Check folder sizes and available disk space",
    icon: ICONS["disk-usage"],
    component: lazy(() => import("./diskusage/DiskUsage")),
    defaultSize: { w: 960, h: 580 },
    minSize: { w: 560, h: 340 },
    singleInstance: true,
    folder: "Utilities",
    keywords: "baobab storage space folder size",
    about: GNOME("46.0", "Baobab"),
  },
  {
    id: "logs",
    name: "Logs",
    description: "View system logs",
    icon: ICONS.logs,
    component: lazy(() => import("./logs/Logs")),
    sidebarWidth: 180,
    defaultSize: { w: 860, h: 560 },
    minSize: { w: 480, h: 320 },
    singleInstance: true,
    folder: "Utilities",
    keywords: "journal journalctl syslog events",
    about: GNOME("45.0", "Logs"),
  },
  {
    id: "software-updater",
    name: "Software Updater",
    description: "Show and install available updates",
    icon: ICONS["software-updater"],
    component: lazy(() => import("./updater/Updater")),
    defaultSize: { w: 520, h: 260 },
    minSize: { w: 400, h: 220 },
    singleInstance: true,
    keywords: "apt upgrade update-manager",
    about: { version: "24.04.6", developer: "Canonical", website: "https://launchpad.net/update-manager" },
  },
  {
    id: "calendar",
    name: "Calendar",
    description: "Keep track of your events",
    icon: ICONS.calendar,
    component: lazy(() => import("./calendar/Calendar")),
    sidebarWidth: 260,
    defaultSize: { w: 1040, h: 680 },
    minSize: { w: 720, h: 460 },
    singleInstance: true,
    optional: true,
    keywords: "events agenda month schedule",
    about: GNOME("46.1", "Calendar"),
  },
  {
    id: "weather",
    name: "Weather",
    description: "Show weather conditions and forecast",
    icon: ICONS.weather,
    component: lazy(() => import("./weather/Weather")),
    defaultSize: { w: 860, h: 600 },
    minSize: { w: 400, h: 420 },
    singleInstance: true,
    optional: true,
    keywords: "forecast temperature rain",
    about: GNOME("46.0", "Weather"),
  },
  {
    id: "maps",
    name: "Maps",
    description: "Find places around the world",
    icon: ICONS.maps,
    component: lazy(() => import("./maps/Maps")),
    defaultSize: { w: 960, h: 640 },
    minSize: { w: 420, h: 360 },
    singleInstance: true,
    optional: true,
    keywords: "map location address openstreetmap",
    about: GNOME("46.11", "Maps"),
  },
  {
    id: "to-do",
    name: "To Do",
    description: "Manage your personal tasks",
    icon: ICONS["to-do"],
    component: lazy(() => import("./todo/ToDo")),
    sidebarWidth: 220,
    defaultSize: { w: 860, h: 580 },
    minSize: { w: 520, h: 360 },
    singleInstance: true,
    optional: true,
    keywords: "tasks list reminder endeavour",
    about: GNOME("43.0", "Todo"),
  },
  {
    id: "sound-recorder",
    name: "Sound Recorder",
    description: "Record sound via the microphone",
    icon: ICONS["sound-recorder"],
    component: lazy(() => import("./recorder/SoundRecorder")),
    defaultSize: { w: 480, h: 540 },
    minSize: { w: 360, h: 360 },
    singleInstance: true,
    optional: true,
    keywords: "voice microphone audio memo",
    about: GNOME("43.beta", "SoundRecorder"),
  },
  {
    id: "solitaire",
    name: "AisleRiot Solitaire",
    description: "Play many different solitaire games",
    icon: ICONS.solitaire,
    component: lazy(() => import("./solitaire/Solitaire")),
    defaultSize: { w: 780, h: 620 },
    minSize: { w: 480, h: 420 },
    optional: true,
    fullscreen: true,
    keywords: "game cards klondike patience",
    about: { version: "3.22.23", developer: "The GNOME Project", website: "https://wiki.gnome.org/Apps/Aisleriot" },
  },
  {
    id: "mahjongg",
    name: "Mahjongg",
    description: "Match tiles and clear the board",
    icon: ICONS.mahjongg,
    component: lazy(() => import("./mahjongg/Mahjongg")),
    defaultSize: { w: 900, h: 640 },
    minSize: { w: 520, h: 400 },
    singleInstance: true,
    optional: true,
    keywords: "game tiles",
    about: GNOME("3.40.0", "Mahjongg"),
  },
  {
    id: "quadrapassel",
    name: "Quadrapassel",
    description: "Fit falling blocks together",
    icon: ICONS.quadrapassel,
    component: lazy(() => import("./quadrapassel/Quadrapassel")),
    defaultSize: { w: 620, h: 700 },
    minSize: { w: 420, h: 480 },
    singleInstance: true,
    optional: true,
    keywords: "game tetris blocks",
    about: GNOME("40.2", "Quadrapassel"),
  },
  {
    id: "sudoku",
    name: "Sudoku",
    description: "Test your logic skills in this number grid puzzle",
    icon: ICONS.sudoku,
    component: lazy(() => import("./sudoku/Sudoku")),
    defaultSize: { w: 720, h: 560 },
    minSize: { w: 560, h: 460 },
    singleInstance: true,
    optional: true,
    keywords: "game puzzle numbers",
    about: GNOME("46.0", "Sudoku"),
  },
  {
    id: "mines",
    name: "Mines",
    description: "Clear hidden mines from a minefield",
    icon: ICONS.mines,
    component: lazy(() => import("./mines/Mines")),
    defaultSize: { w: 720, h: 560 },
    minSize: { w: 420, h: 400 },
    optional: true,
    keywords: "game minesweeper",
    about: GNOME("40.1", "Mines"),
  },
];

export const appById = (id: string) => APPS.find((app) => app.id === id);

const matches = (pattern: string, mime: string) =>
  pattern === mime || (pattern.endsWith("/*") && mime.startsWith(pattern.slice(0, -1)));

/** Every app able to open `mime`, in registry order. */
/** Notifications name their sender by its icon. */
export const appForIcon = (icon: string | undefined) => APPS.find((app) => app.icon === icon);

export const appsForMime = (mime: string) => APPS.filter((app) => app.opens?.some((pattern) => matches(pattern, mime)));

/**
 * The app that opens `mime`: the one picked in Settings › Apps or "Open With" (`chosen`, by MIME type or "type/*",
 * an exact type winning over a family), else the first able to; undefined leads to the "Open With" dialog.
 */
export function appForMime(mime: string, chosen: Record<string, string> = {}): AppDef | undefined {
  const able = appsForMime(mime);
  const pick = (pattern: string) => (chosen[pattern] ? appById(chosen[pattern]) : undefined);
  return pick(mime) ?? able.find((app) => app.opens!.includes(mime)) ?? pick(`${mime.split("/")[0]}/*`) ?? able[0];
}
