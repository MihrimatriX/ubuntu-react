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
} from "../../os/symbolic";
import { useOS } from "../../os/store";
import { focusedWindow } from "../../os/windows";
import { MainMenu, StatusPage } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { Apps, Color, Network, OnlineAccounts, Printers, SearchPanel, Sharing } from "./more-pages";
import { Accessibility, Mouse, Privacy } from "./input-pages";
import { Appearance, Keyboard, Sound, UbuntuDesktop } from "./pages";
import { PANEL_INDEX, type PanelInfo } from "./panels";
import { SUBPAGES, System } from "./system";
import { Bluetooth, Displays, Multitasking, Notifications, Power, Wifi } from "./system-pages";
import { NavContext } from "./widgets";

type Panel = PanelInfo & { icon: ReactNode; page: FC };

const PAGES: Record<string, [icon: ReactNode, page: FC]> = {
  network: [<NetworkIcon />, Network],
  wifi: [<WifiIcon />, Wifi],
  bluetooth: [<BluetoothIcon />, Bluetooth],
  displays: [<Monitor />, Displays],
  sound: [<Volume2 />, Sound],
  power: [<Zap />, Power],
  multitasking: [<LayoutGrid />, Multitasking],
  appearance: [<Palette />, Appearance],
  "ubuntu-desktop": [<PanelLeft />, UbuntuDesktop],
  apps: [<AppWindow />, Apps],
  notifications: [<Bell />, Notifications],
  search: [<Search />, SearchPanel],
  "online-accounts": [<UserRound />, OnlineAccounts],
  sharing: [<Share2 />, Sharing],
  mouse: [<MouseIcon />, Mouse],
  keyboard: [<KeyboardIcon />, Keyboard],
  color: [<SwatchBook />, Color],
  printers: [<Printer />, Printers],
  accessibility: [<AccessibilityIcon />, Accessibility],
  privacy: [<Shield />, Privacy],
  system: [<Settings2 />, System],
};

/** Ubuntu 24.04's panel list, in order. */
export const PANELS: Panel[] = PANEL_INDEX.map((panel) => {
  const [icon, page] = PAGES[panel.id]!;
  return { ...panel, icon, page };
});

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
