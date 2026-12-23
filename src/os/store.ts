// The single global store (zustand). Window management lives in windows.ts; this file adds the VFS,
// notifications, session/overlay state and clipboard. Only fs, settings, terminal history and
// one-time flags are persisted — versioned, with `migrate` and a defaults-merge for new settings keys.
import { create } from "zustand";
import { persist } from "zustand/middleware";
import { appForIcon, APPS } from "../apps/registry";
import { isBlobRef } from "./blobs";
import { FsError, HOME, mkdir, type Fs } from "./fs";
import { refreshWallpapers, seedFs } from "./seed";
import { DESKTOP_APPS, withLauncher } from "./launchers";
import { defaultSettings, type Settings } from "./settings";
import { createStorage } from "./storage";
import { DEFAULT_WALLPAPER, WALLPAPERS, wallpaperFor } from "./wallpapers";
import { createWindowSlice, type WindowSlice } from "./windows";

export * from "./settings";

export type Note = {
  id: number;
  title: string;
  body?: string;
  icon?: string;
  time: number;
  actions?: { label: string; run: () => void }[];
  /** A ringing alarm: stays until it is answered and shows even in Do Not Disturb. */
  urgent?: boolean;
};
export type Session = "boot" | "login" | "desktop" | "off";
type Overlay = "none" | "overview" | "grid";
type Clipboard = { paths: string[]; cut: boolean } | null;
export type MenuItem =
  | {
      label: string;
      action?: () => void;
      disabled?: boolean;
      checked?: boolean;
      /** A submenu; the item itself then does nothing else. */
      items?: MenuItem[];
      shortcut?: string;
      /** A dimmed caption above the items instead of an item. */
      heading?: boolean;
    }
  | "separator";
/** `popover` menus (an app's ☰ Main Menu) hang from the anchor's right edge. */
export type Menu = { x: number; y: number; items: MenuItem[]; popover?: boolean; alignStart?: boolean } | null;

type CoreSlice = {
  fs: Fs;
  updateFs: (change: (fs: Fs) => Fs) => void;
  settings: Settings;
  setSetting: <K extends keyof Settings>(key: K, value: Settings[K]) => void;
  /** Adds or removes an optional app; removing it closes its windows and unpins it. */
  installSnap: (id: string) => void;
  removeSnap: (id: string) => void;
  notes: Note[];
  toasts: number[];
  /** Returns the notification's id, or 0 when its app may not send any. */
  notify: (note: Omit<Note, "id" | "time">) => number;
  dismissToast: (id: number) => void;
  removeNote: (id: number) => void;
  clearNotes: () => void;
  session: Session;
  locked: boolean;
  setSession: (session: Session) => void;
  setLocked: (locked: boolean) => void;
  /** Which top bar menu is open: the calendar with notifications, or Quick Settings. */
  panel: "none" | "calendar" | "quick";
  setPanel: (panel: "calendar" | "quick" | "none") => void;
  overlay: Overlay;
  setOverlay: (overlay: Overlay) => void;
  clipboard: Clipboard;
  setClipboard: (clipboard: Clipboard) => void;
  termHistory: string[];
  pushHistory: (command: string) => void;
  hintShown: boolean;
  /** Alt+Tab selection index into switcherWindows(), null when the switcher is closed. */
  switcher: number | null;
  /** On-screen display for volume/brightness keys; hides itself after a moment. */
  osd: { kind: "volume" | "brightness"; value: number } | null;
  showOsd: (kind: "volume" | "brightness", delta: number) => void;
  setSwitcher: (index: number | null) => void;
  menu: Menu;
  openMenu: (event: { clientX: number; clientY: number; preventDefault: () => void }, items: MenuItem[]) => void;
  /**
   * Opens `items` as a libadwaita popover below `anchor`, right-aligned to it (header-bar menu buttons);
   * `align: "start"` hangs it from the anchor's left edge instead (buttons at the start of a header).
   */
  openPopover: (anchor: HTMLElement, items: MenuItem[], align?: "start" | "end") => void;
  closeMenu: () => void;
  openWith: string | null;
  setOpenWith: (path: string | null) => void;
  iconPositions: Record<string, { x: number; y: number }>;
  setIconPositions: (positions: OSState["iconPositions"]) => void;
  resetSystem: () => void;
};

export type OSState = CoreSlice & WindowSlice;
type Persisted = Pick<OSState, "fs" | "settings" | "termHistory" | "hintShown" | "iconPositions">;

/**
 * Version 1 → 2: the drawn SVG wallpapers became Ubuntu's own, and the defaults now match a real 24.04 install.
 * A setting still at its old default moves to the new one; anything the user changed stays.
 */
function fromVersion1(saved: Persisted): Persisted {
  const { settings: old } = saved;
  const defaults = defaultSettings();
  const oldPins = ["firefox", "files", "terminal", "text-editor", "settings"];
  const fs = { ...saved.fs };
  for (const name of ["noble-numbat", "aubergine", "dawn", "graphite"])
    delete fs[`${HOME}/Pictures/Wallpapers/${name}.svg`];
  return {
    ...saved,
    fs: refreshWallpapers(fs, true),
    settings: {
      ...old,
      pinned: String(old.pinned) === String(oldPins) ? defaults.pinned : old.pinned,
      dockTrash: old.dockTrash || defaults.dockTrash,
      showTrash: old.showTrash && defaults.showTrash,
      hotCorner: old.hotCorner && defaults.hotCorner,
    },
  };
}

/** Version 2 → 3: more apps come with the desktop, some of them with an icon on it and a place in the dock. */
function fromVersion2(saved: Persisted): Persisted {
  const { settings: old, fs } = saved;
  const defaults = defaultSettings();
  const oldPins = ["firefox", "files", "app-center", "help"];
  return {
    ...saved,
    fs: DESKTOP_APPS.reduce(withLauncher, fs),
    settings: {
      ...old,
      snaps: [...new Set([...(old.snaps ?? ["mines"]), ...defaults.snaps.filter((id) => id !== "mines")])],
      pinned: String(old.pinned) === String(oldPins) ? defaults.pinned : old.pinned,
    },
  };
}

/** A built-in wallpaper's URL from an older build no longer resolves: fall back to the default picture. */
const validWallpaper = (url: string) =>
  url.startsWith("data:") || isBlobRef(url) || WALLPAPERS.some((item) => item.url === url) ? url : DEFAULT_WALLPAPER;

const TOAST_MS = 5000;
const OSD_MS = 1500;
let osdTimer: ReturnType<typeof setTimeout> | undefined;
let noteCounter = 0;

export const useOS = create<OSState>()(
  persist(
    (set, get, api) => ({
      ...createWindowSlice(set, get, api),
      fs: seedFs(),
      updateFs: (change) => set((state) => ({ fs: change(state.fs) })),
      settings: defaultSettings(),
      setSetting: (key, value) => set((state) => ({ settings: { ...state.settings, [key]: value } })),
      installSnap: (id) => get().setSetting("snaps", [...new Set([...get().settings.snaps, id])]),
      removeSnap(id) {
        const { settings, closeApp, setSetting } = get();
        closeApp(id);
        setSetting(
          "pinned",
          settings.pinned.filter((other) => other !== id),
        );
        setSetting(
          "snaps",
          settings.snaps.filter((other) => other !== id),
        );
      },
      notes: [],
      toasts: [],
      notify(note) {
        const sender = appForIcon(note.icon);
        if (sender && get().settings.mutedApps.includes(sender.id)) return 0;
        const id = ++noteCounter;
        set((state) => ({ notes: [{ ...note, id, time: Date.now() }, ...state.notes] }));
        if (get().settings.dnd && !note.urgent) return id;
        set((state) => ({ toasts: [...state.toasts, id] }));
        if (!note.urgent) setTimeout(() => get().dismissToast(id), TOAST_MS);
        return id;
      },
      dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((toast) => toast !== id) })),
      removeNote: (id) =>
        set((state) => ({
          notes: state.notes.filter((note) => note.id !== id),
          toasts: state.toasts.filter((toast) => toast !== id),
        })),
      clearNotes: () => set({ notes: [], toasts: [] }),
      session: "boot",
      locked: false,
      setSession: (session) =>
        set({
          session,
          overlay: "none",
          panel: "none",
          ...(session === "desktop" ? {} : { windows: [], workspace: 0 }),
        }),
      setLocked: (locked) => set({ locked, overlay: "none", panel: "none" }),
      panel: "none",
      // The message list takes over from the banners when it opens.
      setPanel: (panel) => set({ panel, ...(panel === "calendar" && { toasts: [] }) }),
      overlay: "none",
      setOverlay: (overlay) => set({ overlay }),
      clipboard: null,
      setClipboard: (clipboard) => set({ clipboard }),
      termHistory: [],
      pushHistory: (command) => set((state) => ({ termHistory: [...state.termHistory, command].slice(-500) })),
      hintShown: false,
      switcher: null,
      osd: null,
      showOsd(kind, delta) {
        const loudest = kind === "volume" && get().settings.overamplify ? 150 : 100;
        const value = Math.min(loudest, Math.max(kind === "brightness" ? 10 : 0, get().settings[kind] + delta));
        get().setSetting(kind, value);
        set({ osd: { kind, value } });
        clearTimeout(osdTimer);
        osdTimer = setTimeout(() => set({ osd: null }), OSD_MS);
      },
      setSwitcher: (switcher) => set({ switcher }),
      menu: null,
      openMenu(event, items) {
        event.preventDefault();
        set({ menu: { x: event.clientX, y: event.clientY, items } });
      },
      openPopover(anchor, items, align = "end") {
        const rect = anchor.getBoundingClientRect();
        const alignStart = align === "start";
        set({ menu: { x: alignStart ? rect.left : rect.right, y: rect.bottom + 4, items, popover: true, alignStart } });
      },
      closeMenu: () => set({ menu: null }),
      openWith: null,
      setOpenWith: (openWith) => set({ openWith }),
      iconPositions: {},
      setIconPositions: (iconPositions) => set({ iconPositions }),
      resetSystem: () =>
        set({
          fs: seedFs(),
          settings: defaultSettings(),
          termHistory: [],
          hintShown: false,
          iconPositions: {},
          notes: [],
          toasts: [],
        }),
    }),
    {
      name: "ubuntu-react",
      version: 3,
      storage: createStorage<Persisted>((chars) =>
        notify({
          title: "Storage almost full",
          body: `Using ${(chars / 1048576).toFixed(1)} MB of ~5 MB. Delete large files or empty the Trash.`,
        }),
      ),
      partialize: (state): Persisted => ({
        fs: state.fs,
        settings: state.settings,
        termHistory: state.termHistory,
        hintShown: state.hintShown,
        iconPositions: state.iconPositions,
      }),
      // Unknown (newer or corrupt) versions fall back to a fresh install.
      migrate(persisted, version) {
        const saved = persisted as Persisted;
        if (version === 1) return fromVersion2(fromVersion1(saved));
        return version === 2 ? fromVersion2(saved) : ({} as Persisted);
      },
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<Persisted>;
        const settings = { ...current.settings, ...saved.settings };
        settings.wallpaper = validWallpaper(settings.wallpaper);
        // Desktops saved by an older release have no /tmp yet.
        const fs = saved.fs ? refreshWallpapers(mkdir(saved.fs, "/tmp", true)) : current.fs;
        return { ...current, ...saved, fs, settings };
      },
    },
  ),
);

/** Apps on this machine: everything that ships with Ubuntu plus the installed snaps. */
export const installedApps = (snaps: string[]) => APPS.filter((app) => !app.optional || snaps.includes(app.id));
export const useApps = () => installedApps(useOS((state) => state.settings.snaps));

/** The current background picture, following the light/dark style. */
export const useWallpaper = () => useOS(({ settings }) => wallpaperFor(settings.wallpaper, settings.theme));

export const notify: CoreSlice["notify"] = (note) => useOS.getState().notify(note);

/** Applies a VFS change; on failure shows the Linux error as a notification and returns false. */
export function tryFs(change: (fs: Fs) => Fs, action = "Operation"): boolean {
  try {
    useOS.getState().updateFs(change);
    return true;
  } catch (error) {
    if (!(error instanceof FsError)) throw error;
    notify({ title: `${action} failed`, body: error.message });
    return false;
  }
}
