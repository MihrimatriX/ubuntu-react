// The executable behind each app on Ubuntu 24.04: what `ps` and System Monitor show, and what the shell launches.
export const EXECUTABLES: Record<string, string> = {
  firefox: "firefox",
  files: "nautilus",
  terminal: "gnome-terminal",
  "text-editor": "gnome-text-editor",
  calculator: "gnome-calculator",
  "image-viewer": "eog",
  videos: "totem",
  "document-viewer": "evince",
  "system-monitor": "gnome-system-monitor",
  settings: "gnome-control-center",
  clocks: "gnome-clocks",
  characters: "gnome-characters",
  "disk-usage": "baobab",
  logs: "gnome-logs",
  "app-center": "snap-store",
  "software-updater": "update-manager",
  help: "yelp",
  calendar: "gnome-calendar",
  sudoku: "gnome-sudoku",
  mines: "gnome-mines",
  thunderbird: "thunderbird",
  rhythmbox: "rhythmbox",
  "libreoffice-writer": "lowriter",
  "libreoffice-calc": "localc",
  camera: "snapshot",
  weather: "gnome-weather",
  maps: "gnome-maps",
  "to-do": "endeavour",
  "sound-recorder": "gnome-sound-recorder",
  solitaire: "sol",
  mahjongg: "gnome-mahjongg",
  quadrapassel: "quadrapassel",
};

/** Process name of an app: its executable, except that gnome-terminal only asks a server process for a window. */
export const processName = (appId: string) =>
  appId === "terminal" ? "gnome-terminal-server" : (EXECUTABLES[appId] ?? appId);
