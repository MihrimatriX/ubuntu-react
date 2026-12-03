// GNOME Settings 46: a split view whose sidebar has its own header (search toggle, "Settings", ☰) and the
// panel list in 46's order. Panels can push sub-pages (System › Date & Time, Apps › <app>) shown with a back
// button in the content header. args[0] deep-links to a panel or a "system/<sub>" path; legacy ids such as
// "background", "datetime" and "about" still resolve.
import { useEffect, useRef, useState, type FC, type ReactNode } from "react";
import {
  Accessibility as AccessibilityIcon,
  AppWindow,
  Bell,
  Bluetooth as BluetoothIcon,
  ChevronLeft,
  Keyboard as KeyboardIcon,
  LayoutGrid,
  Monitor,
  Mouse as MouseIcon,
  Network as NetworkIcon,
  Palette,
  PanelLeft,
  Printer,
  Search,
  Settings2,
  Share2,
  Shield,
  SwatchBook,
  UserRound,
  Volume2,
  Wifi as WifiIcon,
  Zap,
} from "lucide-react";
import { useOS } from "../../os/store";
import { focusedWindow } from "../../os/windows";
import { MainMenu, StatusPage } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { Apps, Color, Network, OnlineAccounts, Printers, SearchPanel, Sharing } from "./more-pages";
import { Accessibility, Mouse, Privacy } from "./input-pages";
import { Appearance, Keyboard, Sound, UbuntuDesktop } from "./pages";
import { SUBPAGES, System } from "./system";
import { Bluetooth, Displays, Multitasking, Notifications, Power, Wifi } from "./system-pages";
import { NavContext } from "./widgets";

type Panel = { id: string; label: string; icon: ReactNode; page: FC; aliases?: string };

/** Ubuntu 24.04's panel list, in order. */
export const PANELS: Panel[] = [
  { id: "network", label: "Network", icon: <NetworkIcon />, page: Network, aliases: "wired ethernet vpn proxy" },
  { id: "wifi", label: "Wi-Fi", icon: <WifiIcon />, page: Wifi, aliases: "wireless" },
  { id: "bluetooth", label: "Bluetooth", icon: <BluetoothIcon />, page: Bluetooth },
  { id: "displays", label: "Displays", icon: <Monitor />, page: Displays, aliases: "resolution scale night light" },
  { id: "sound", label: "Sound", icon: <Volume2 />, page: Sound, aliases: "volume audio" },
  { id: "power", label: "Power", icon: <Zap />, page: Power, aliases: "battery blank" },
  {
    id: "multitasking",
    label: "Multitasking",
    icon: <LayoutGrid />,
    page: Multitasking,
    aliases: "hot corner workspaces",
  },
  {
    id: "appearance",
    label: "Appearance",
    icon: <Palette />,
    page: Appearance,
    aliases: "dark style accent background wallpaper",
  },
  { id: "ubuntu-desktop", label: "Ubuntu Desktop", icon: <PanelLeft />, page: UbuntuDesktop, aliases: "dock icons" },
  { id: "apps", label: "Apps", icon: <AppWindow />, page: Apps, aliases: "applications default permissions" },
  { id: "notifications", label: "Notifications", icon: <Bell />, page: Notifications, aliases: "do not disturb" },
  { id: "search", label: "Search", icon: <Search />, page: SearchPanel },
  { id: "online-accounts", label: "Online Accounts", icon: <UserRound />, page: OnlineAccounts, aliases: "google" },
  { id: "sharing", label: "Sharing", icon: <Share2 />, page: Sharing, aliases: "device name media file" },
  { id: "mouse", label: "Mouse & Touchpad", icon: <MouseIcon />, page: Mouse, aliases: "pointer scroll" },
  { id: "keyboard", label: "Keyboard", icon: <KeyboardIcon />, page: Keyboard, aliases: "shortcuts input" },
  { id: "color", label: "Color", icon: <SwatchBook />, page: Color, aliases: "profile calibration" },
  { id: "printers", label: "Printers", icon: <Printer />, page: Printers },
  {
    id: "accessibility",
    label: "Accessibility",
    icon: <AccessibilityIcon />,
    page: Accessibility,
    aliases: "large text contrast animation",
  },
  {
    id: "privacy",
    label: "Privacy & Security",
    icon: <Shield />,
    page: Privacy,
    aliases: "screen lock camera location",
  },
  {
    id: "system",
    label: "System",
    icon: <Settings2 />,
    page: System,
    aliases: "about date time region language users remote ssh reset device",
  },
];

/** Old deep-link ids → panel or "panel/sub" path. */
const ALIASES: Record<string, string> = {
  background: "appearance",
  datetime: "system/datetime",
  about: "system/about",
  users: "system/users",
  region: "system/region",
};

/** px, matching the registry's sidebarWidth so the split header lines up even with Large Text. */
const SIDEBAR_WIDTH = 240;

const parse = (target: string) => (ALIASES[target] ?? target).split("/");

export default function Settings({ windowId, args }: AppProps) {
  const [path, setPath] = useState<string[]>(() => parse(args?.[0] ?? "wifi"));
  const [query, setQuery] = useState<string | null>(null);
  const search = useRef<HTMLInputElement>(null);
  const panel = PANELS.find((candidate) => candidate.id === path[0]) ?? PANELS[1]!;
  const sub = path[1] ? SUBPAGES[`${panel.id}/${path[1]}`] : undefined;
  const Page = sub?.page ?? panel.page;
  const title = sub?.label ?? panel.label;
  const terms = query?.trim().toLowerCase() ?? "";
  const visible = PANELS.filter((candidate) =>
    `${candidate.label} ${candidate.aliases ?? ""}`.toLowerCase().includes(terms),
  );

  useEffect(() => {
    if (args?.[0]) setPath(parse(args[0]));
  }, [args]);
  useEffect(() => {
    useOS.getState().patchWindow(windowId, { title });
  }, [title, windowId]);
  const searching = query !== null;
  useEffect(() => {
    if (searching) search.current?.focus();
  }, [searching]);

  // Ctrl+F toggles the search bar, like GNOME Settings.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (focusedWindow(useOS.getState())?.id !== windowId) return;
      if (!(event.ctrlKey && event.key.toLowerCase() === "f")) return;
      event.preventDefault();
      setQuery((current) => (current === null ? "" : null));
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [windowId]);

  const open = (id: string) => setPath([id]);
  const nav = {
    push: (subpage: string) => setPath([panel.id, subpage]),
    open: (target: string) => setPath(parse(target)),
    params: path.slice(1),
    windowId,
  };

  return (
    <NavContext.Provider value={nav}>
      <HeaderSlot windowId={windowId} side="sidebar">
        <button
          aria-label="Search"
          title="Search (Ctrl+F)"
          aria-pressed={query !== null}
          className={`btn btn-flat ${query !== null ? "!bg-hover" : ""}`}
          onClick={() => setQuery(query === null ? "" : null)}
        >
          <Search className="size-4" />
        </button>
        <h2 className="pointer-events-none absolute inset-x-12 text-center text-sm font-bold">Settings</h2>
      </HeaderSlot>
      {sub && (
        <HeaderSlot windowId={windowId}>
          <button aria-label="Back" title="Back" className="btn btn-flat" onClick={() => setPath([panel.id])}>
            <ChevronLeft className="size-4" />
          </button>
        </HeaderSlot>
      )}
      <MainMenu windowId={windowId} appId="settings" side="sidebar" />
      <div className="flex h-full">
        <nav
          aria-label="Settings"
          className="flex shrink-0 flex-col overflow-hidden bg-sidebar"
          style={{ width: SIDEBAR_WIDTH }}
        >
          {query !== null && (
            <div className="shrink-0 border-b border-line p-2">
              <label className="flex items-center gap-2 rounded-md bg-hover px-2">
                <Search className="size-4 text-fg-dim" />
                <input
                  ref={search}
                  aria-label="Search settings"
                  placeholder="Search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") setQuery(null);
                    if (e.key === "Enter" && visible[0]) open(visible[0].id);
                  }}
                  className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none"
                />
              </label>
            </div>
          )}
          <div
            className="flex flex-1 flex-col gap-0.5 overflow-y-auto p-2"
            onKeyDown={(e) => {
              // Typing in the list starts a search, as in GNOME.
              if (query === null && e.key.length === 1 && /\S/.test(e.key) && !e.ctrlKey && !e.altKey) setQuery(e.key);
            }}
          >
            {visible.map((candidate) => (
              <button
                key={candidate.id}
                aria-current={candidate.id === panel.id ? "page" : undefined}
                onClick={() => open(candidate.id)}
                className={`flex h-10 shrink-0 items-center gap-3 rounded-md px-3 text-left text-sm [&>svg]:size-4 ${candidate.id === panel.id ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
              >
                {candidate.icon}
                {candidate.label}
              </button>
            ))}
            {!visible.length && (
              <StatusPage compact icon={<Search />} title="No Results Found" description="Try a different search" />
            )}
          </div>
        </nav>
        <main className="relative min-w-0 flex-1 overflow-y-auto bg-window">
          <div key={path.join("/")} className="mx-auto max-w-[640px] px-6 py-6">
            <Page />
          </div>
        </main>
      </div>
    </NavContext.Provider>
  );
}
