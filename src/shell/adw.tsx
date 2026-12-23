// Libadwaita 1.5 building blocks every GNOME 46 app shares: the ☰ Main Menu with its About dialog and
// Keyboard Shortcuts window (Ctrl+?), toasts with an optional "Undo"-style action, status pages for empty
// states, header-bar icon buttons, and boxed-list preference groups/rows.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { create } from "zustand";
import { ChevronRight, ExternalLink, Menu as MenuIcon, X } from "../os/symbolic";
import { appById } from "../apps/registry";
import { useOS, type MenuItem } from "../os/store";
import { focusedWindow } from "../os/windows";
import { HeaderSlot } from "./chrome";

/* ---------- Header-bar icon button ---------- */

export function HeaderButton({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`btn btn-flat [&>svg]:size-4 ${active ? "!bg-hover" : ""}`}
    >
      {children}
    </button>
  );
}

/* ---------- View switcher ---------- */

/**
 * AdwViewSwitcher in the header bar's center: icon + label per page. Below `narrowBelow` px of window
 * width it switches to the narrow layout (icon above a small label), as libadwaita does.
 */
export function ViewSwitcher<T extends string>({
  windowId,
  pages,
  value,
  onChange,
  narrowBelow = 0,
}: {
  windowId: string;
  pages: { id: T; label: string; icon: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  narrowBelow?: number;
}) {
  const [narrow, setNarrow] = useState(false);
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const frame = nav.current?.closest("[data-window]");
    if (!frame || !narrowBelow || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setNarrow(entry!.contentRect.width < narrowBelow));
    observer.observe(frame);
    return () => observer.disconnect();
  }, [narrowBelow]);
  return (
    <HeaderSlot windowId={windowId} side="center">
      <nav ref={nav} role="tablist" aria-label="Sections" className="flex gap-1">
        {pages.map(({ id, label, icon }) => (
          <button
            key={id}
            role="tab"
            aria-selected={value === id}
            onClick={() => onChange(id)}
            className={`flex items-center rounded-md font-bold [&>svg]:size-4 ${
              narrow ? "h-10 flex-col justify-center gap-0.5 px-2.5 text-[11px]" : "h-8 gap-2 px-3 text-sm"
            } ${value === id ? "bg-hover" : "hover:bg-hover/60"}`}
          >
            {icon}
            {label}
          </button>
        ))}
      </nav>
    </HeaderSlot>
  );
}

/* ---------- Main Menu, About, Keyboard Shortcuts ---------- */

export type ShortcutGroup = { title: string; shortcuts: [keys: string, label: string][] };

const isFocused = (windowId: string) => focusedWindow(useOS.getState())?.id === windowId;

/**
 * GNOME's primary menu: a ☰ button at the end of the header bar. App items come first, then
 * "Keyboard Shortcuts" (when the app lists any) and "About <App>". F10 opens it and Ctrl+? opens the
 * shortcuts window while this window has focus. Render it after the app's other end-slot widgets.
 */
export function MainMenu({
  windowId,
  appId,
  items = [],
  shortcuts,
  side = "end",
}: {
  windowId: string;
  appId: string;
  items?: MenuItem[];
  shortcuts?: ShortcutGroup[];
  /**
   * "sidebar" puts the button in the sidebar's header, as Settings and Files do in GNOME 46; "inline" renders
   * it where the component is placed (Firefox keeps its ☰ in its own toolbar).
   */
  side?: "end" | "sidebar" | "inline";
}) {
  const app = appById(appId)!;
  const button = useRef<HTMLButtonElement>(null);
  const [sheet, setSheet] = useState<"about" | "shortcuts" | null>(null);

  const menu: MenuItem[] = [
    ...items,
    ...(items.length ? (["separator"] as const) : []),
    ...(shortcuts ? [{ label: "Keyboard Shortcuts", shortcut: "Ctrl+?", action: () => setSheet("shortcuts") }] : []),
    { label: `About ${app.name}`, action: () => setSheet("about") },
  ];
  const open = () => button.current && useOS.getState().openPopover(button.current, menu);

  // Latest menu for the key handler without re-subscribing on every render.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isFocused(windowId)) return;
      if (event.key === "F10" && !event.ctrlKey && !event.altKey) openRef.current();
      else if (shortcuts && event.ctrlKey && (event.key === "?" || (event.shiftKey && event.code === "Slash")))
        setSheet("shortcuts");
      else return;
      event.preventDefault();
    };
    // Capture phase: xterm and CodeMirror swallow keys they handle before they would bubble up.
    addEventListener("keydown", onKeyDown, true);
    return () => removeEventListener("keydown", onKeyDown, true);
  }, [windowId, shortcuts]);

  const trigger = (
    <button
      ref={button}
      aria-label="Main Menu"
      title="Main Menu"
      className={`btn btn-flat ${side === "sidebar" ? "ml-auto" : ""}`}
      onClick={open}
    >
      <MenuIcon className="size-4" />
    </button>
  );
  return (
    <>
      {side === "inline" ? (
        trigger
      ) : (
        <HeaderSlot windowId={windowId} side={side}>
          {trigger}
        </HeaderSlot>
      )}
      {sheet === "about" && <AboutDialog appId={appId} onClose={() => setSheet(null)} />}
      {sheet === "shortcuts" && shortcuts && <ShortcutsWindow groups={shortcuts} onClose={() => setSheet(null)} />}
    </>
  );
}

/** Covers the window's content with a dimmed backdrop and a centered sheet; Esc or a backdrop click closes it. */
function Sheet({
  label,
  onClose,
  className,
  children,
}: {
  label: string;
  onClose: () => void;
  className: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div
      className="absolute inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-label={label}
        tabIndex={-1}
        className={`anim-pop relative flex max-h-full flex-col overflow-hidden rounded-xl bg-popover text-fg shadow-2xl outline-none ${className}`}
      >
        <button
          aria-label="Close"
          className="absolute right-2 top-2 z-10 grid size-7 place-items-center rounded-full bg-hover hover:bg-fg/20"
          onClick={onClose}
        >
          <X className="size-3.5" />
        </button>
        {children}
      </div>
    </div>
  );
}

/** AdwAboutDialog: icon, name, developer, version pill, then Website and Legal rows. */
export function AboutDialog({ appId, onClose }: { appId: string; onClose: () => void }) {
  const app = appById(appId)!;
  const { version, developer, website, license = "GNU General Public License, version 3 or later" } = app.about;
  const [legal, setLegal] = useState(false);
  return (
    <Sheet label={`About ${app.name}`} onClose={onClose} className="w-[360px]">
      <div className="overflow-y-auto px-6 pb-6 pt-10 text-center">
        <img src={app.icon} alt="" className="mx-auto size-32" />
        <h2 className="mt-3 text-2xl font-bold">{app.name}</h2>
        <p className="mt-1 text-sm">{developer}</p>
        <span className="mt-3 inline-block rounded-full bg-accent/15 px-3 py-0.5 text-sm font-bold text-accent">
          {version}
        </span>
        <PrefGroup>
          <PrefRow
            title="Website"
            onActivate={() => useOS.getState().openApp("firefox", { args: [website], newWindow: true })}
            suffix={<ExternalLink className="size-4 text-fg-dim" />}
          />
          <PrefRow
            title="Legal"
            onActivate={() => setLegal(!legal)}
            suffix={<ChevronRight className={`size-4 text-fg-dim transition-transform ${legal ? "rotate-90" : ""}`} />}
          />
        </PrefGroup>
        {legal && (
          <p className="mt-3 text-left text-xs text-fg-dim">
            This application comes with absolutely no warranty. See the {license} for details. This is a browser
            recreation for learning; it is not affiliated with {developer}.
          </p>
        )}
      </div>
    </Sheet>
  );
}

/** Renders "Ctrl+Shift+T" as separate key caps. */
export function Keys({ combo }: { combo: string }) {
  return (
    <span className="flex shrink-0 gap-1">
      {combo.split(/\+(?=.)/).map((key, index) => (
        <kbd
          key={index}
          className="min-w-7 rounded-md border border-line bg-view px-1.5 py-0.5 text-center font-sans text-xs shadow-[0_1px_0_var(--line)]"
        >
          {key}
        </kbd>
      ))}
    </span>
  );
}

/** GtkShortcutsWindow: titled groups of "keys → action" rows. */
export function ShortcutsWindow({ groups, onClose }: { groups: ShortcutGroup[]; onClose: () => void }) {
  return (
    <Sheet label="Shortcuts" onClose={onClose} className="h-full max-h-[560px] w-full max-w-[640px]">
      <h2 className="shrink-0 border-b border-line py-3 text-center text-sm font-bold">Shortcuts</h2>
      <div className="columns-1 gap-8 overflow-y-auto p-6 sm:columns-2">
        {groups.map((group) => (
          <section key={group.title} className="mb-6 break-inside-avoid">
            <h3 className="mb-2 text-sm font-bold">{group.title}</h3>
            {group.shortcuts.map(([keys, label]) => (
              <div key={label} className="flex items-center gap-3 py-1.5 text-sm">
                <Keys combo={keys} />
                <span className="text-fg-dim">{label}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Sheet>
  );
}

/* ---------- Toasts ---------- */

export type Toast = { id: number; windowId: string; title: string; action?: { label: string; run: () => void } };

const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let nextToast = 1;
const TOAST_MS = 5000;

/** Shows an AdwToast at the bottom of `windowId`. A new toast replaces the window's current one, as in libadwaita. */
export function toast(windowId: string, title: string, action?: Toast["action"]) {
  const id = nextToast++;
  useToasts.setState(({ toasts }) => ({
    toasts: [...toasts.filter((other) => other.windowId !== windowId), { id, windowId, title, action }],
  }));
  setTimeout(() => dismissToast(id), TOAST_MS);
  return id;
}

export const dismissToast = (id: number) =>
  useToasts.setState(({ toasts }) => ({ toasts: toasts.filter((other) => other.id !== id) }));

/** Rendered once per window by the window frame. */
export function ToastOverlay({ windowId }: { windowId: string }) {
  const current = useToasts((state) => state.toasts.find((other) => other.windowId === windowId));
  if (!current) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-4 z-40 flex justify-center px-4">
      <div
        role="status"
        className="anim-drop pointer-events-auto flex min-h-11 max-w-full items-center gap-2 rounded-full bg-[#303030] py-1.5 pl-5 pr-1.5 text-sm text-white shadow-xl"
      >
        <span className="truncate">{current.title}</span>
        {current.action && (
          <button
            className="rounded-full px-3 py-1.5 font-bold hover:bg-white/10"
            onClick={() => {
              current.action!.run();
              dismissToast(current.id);
            }}
          >
            {current.action.label}
          </button>
        )}
        <button
          aria-label="Dismiss"
          className="grid size-8 place-items-center rounded-full hover:bg-white/10"
          onClick={() => dismissToast(current.id)}
        >
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

/* ---------- Status page ---------- */

/** AdwStatusPage: the large dimmed icon, title and description GNOME apps show for empty states. */
export function StatusPage({
  icon,
  title,
  description,
  children,
  compact,
}: {
  icon: ReactNode;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="grid h-full place-items-center overflow-y-auto p-6">
      <div className="flex max-w-sm flex-col items-center text-center">
        <div className={`text-fg/30 ${compact ? "[&>svg]:size-16" : "[&>svg]:size-32"}`}>{icon}</div>
        <h2 className={`mt-6 font-bold ${compact ? "text-lg" : "text-2xl"}`}>{title}</h2>
        {description && <p className="mt-2 text-sm text-fg-dim">{description}</p>}
        {children && <div className="mt-6">{children}</div>}
      </div>
    </div>
  );
}

/* ---------- Preferences (boxed lists) ---------- */

/** AdwPreferencesDialog: a sheet of PrefGroups over the window; every change applies at once. */
export function PreferencesDialog({
  title = "Preferences",
  onClose,
  children,
}: {
  title?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="absolute inset-0 z-50 grid place-items-center bg-black/40 p-4 text-fg"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        onClose();
      }}
    >
      <div
        role="dialog"
        aria-label="Preferences"
        className="anim-pop flex max-h-full w-full max-w-[500px] flex-col overflow-hidden rounded-xl bg-window shadow-2xl"
      >
        <header className="relative flex h-[46px] shrink-0 items-center justify-center border-b border-line bg-header">
          <span className="text-sm font-bold">{title}</span>
          <button autoFocus aria-label="Close" className="btn btn-flat absolute right-2" onClick={onClose}>
            <X className="size-4" />
          </button>
        </header>
        <div className="overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

export function PrefGroup({
  title,
  description,
  suffix,
  children,
}: {
  title?: string;
  description?: string;
  suffix?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-6 text-left first:mt-0">
      {(title || suffix) && (
        <div className="mb-2 flex items-end gap-2">
          <div className="min-w-0 flex-1">
            {title && <h3 className="text-sm font-bold">{title}</h3>}
            {description && <p className="text-xs text-fg-dim">{description}</p>}
          </div>
          {suffix}
        </div>
      )}
      <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">{children}</div>
    </section>
  );
}

/** AdwActionRow. With `onActivate` the whole row is a button (navigation rows, links). */
export function PrefRow({
  title,
  subtitle,
  prefix,
  suffix,
  children,
  disabled,
  onActivate,
}: {
  title: string;
  subtitle?: string;
  prefix?: ReactNode;
  suffix?: ReactNode;
  children?: ReactNode;
  disabled?: boolean;
  onActivate?: () => void;
}) {
  const body = (
    <>
      {prefix}
      <div className="min-w-0 flex-1 text-left">
        <div className="text-sm">{title}</div>
        {subtitle && <div className="text-xs text-fg-dim">{subtitle}</div>}
      </div>
      {children}
      {suffix}
    </>
  );
  const className = `flex min-h-14 w-full items-center gap-4 px-4 py-2 ${disabled ? "opacity-50" : ""}`;
  return onActivate ? (
    <button disabled={disabled} className={`${className} hover:bg-hover`} onClick={onActivate}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
