// Ubuntu 24.04's Settings panels, in order, with the extra words its search matches. Kept apart from the pages so the
// Activities search can list them without loading the Settings app.
export type PanelInfo = { id: string; label: string; aliases?: string };

export const PANEL_INDEX: PanelInfo[] = [
  { id: "network", label: "Network", aliases: "wired ethernet vpn proxy" },
  { id: "wifi", label: "Wi-Fi", aliases: "wireless" },
  { id: "bluetooth", label: "Bluetooth" },
  { id: "displays", label: "Displays", aliases: "resolution scale night light" },
  { id: "sound", label: "Sound", aliases: "volume audio microphone output input" },
  { id: "power", label: "Power", aliases: "battery blank percentage" },
  { id: "multitasking", label: "Multitasking", aliases: "hot corner workspaces alt tab screen edges" },
  { id: "appearance", label: "Appearance", aliases: "dark style accent background wallpaper" },
  { id: "ubuntu-desktop", label: "Ubuntu Desktop", aliases: "dock icons" },
  { id: "apps", label: "Apps", aliases: "applications default permissions" },
  { id: "notifications", label: "Notifications", aliases: "do not disturb lock screen" },
  { id: "search", label: "Search" },
  { id: "online-accounts", label: "Online Accounts", aliases: "google" },
  { id: "sharing", label: "Sharing", aliases: "device name media file" },
  { id: "mouse", label: "Mouse & Touchpad", aliases: "pointer scroll" },
  { id: "keyboard", label: "Keyboard", aliases: "shortcuts input" },
  { id: "color", label: "Color", aliases: "profile calibration" },
  { id: "printers", label: "Printers" },
  { id: "accessibility", label: "Accessibility", aliases: "large text contrast animation" },
  { id: "privacy", label: "Privacy & Security", aliases: "screen lock camera location trash file history" },
  { id: "system", label: "System", aliases: "about date time region language users remote ssh reset device" },
];
