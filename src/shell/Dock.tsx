// Ubuntu Dock: pinned apps, then running unpinned ones, a separator with Trash, and "Show Apps" at the far end.
// A click opens, focuses or minimizes (activateApp); with several windows it shows their previews. Middle or Ctrl+click
// opens a new window, Shift+click minimizes. Icons drag to reorder, and apps dragged in from the App Grid get pinned.
// Dots count open windows, badges count notifications. With auto-hide on, the dock leaves only while a window overlaps
// it. Panel mode spans the whole edge; without it the dock floats. When the icons do not fit, the apps scroll while
// Trash and Show Apps stay in reach; tooltips are drawn outside so scrolling can't clip them.
import { useEffect, useRef, useState, type DragEvent, type MouseEvent, type PointerEvent } from "react";
import { APPS, type AppDef } from "../apps/registry";
import { acceptsPaths, dropPaths } from "../apps/files/dnd";
import { dockRect, dockThickness, intersects, snapRect } from "../lib/snap";
import { TRASH, emptyTrash, trashed } from "../os/fs";
import { ICONS } from "../os/icons";
import { openPath, toggleLauncher } from "../os/launch";
import { launcherPath } from "../os/launchers";
import { toggle, tryFs, useApps, useOS, type MenuItem } from "../os/store";
import { AppGridLogo } from "../os/symbolic";
import { useViewport, useWorkArea } from "../os/useDragResize";
import { focusedWindow, isFullscreen } from "../os/windows";
import { WindowPreviews } from "./WindowPreviews";

const SIDE = {
  left: {
    panel: "left-0 inset-y-0 flex-col border-r",
    float: "left-1.5 inset-y-0 my-auto h-fit max-h-full flex-col rounded-2xl border",
    hidden: "-translate-x-[110%]",
    dots: "left-0.5 top-1/2 -translate-y-1/2 flex-col",
    tip: "translate-x-3 -translate-y-1/2",
  },
  right: {
    panel: "right-0 inset-y-0 flex-col border-l",
    float: "right-1.5 inset-y-0 my-auto h-fit max-h-full flex-col rounded-2xl border",
    hidden: "translate-x-[110%]",
    dots: "right-0.5 top-1/2 -translate-y-1/2 flex-col",
    tip: "-translate-x-[calc(100%+0.75rem)] -translate-y-1/2",
  },
  bottom: {
    panel: "bottom-0 inset-x-0 flex-row border-t",
    float: "bottom-1.5 inset-x-0 mx-auto w-fit max-w-full flex-row rounded-2xl border",
    hidden: "translate-y-[110%]",
    dots: "bottom-0.5 left-1/2 -translate-x-1/2 flex-row",
    tip: "-translate-x-1/2 -translate-y-[calc(100%+0.75rem)]",
  },
};

/** Opens a menu beside the clicked dock icon (the ContextMenu flips it back on screen if needed). */
function openBeside(event: MouseEvent<HTMLElement>, items: MenuItem[]) {
  const rect = event.currentTarget.getBoundingClientRect();
  const position = useOS.getState().settings.dockPosition;
  const point =
    position === "left"
      ? { clientX: rect.right + 8, clientY: rect.top }
      : position === "right"
        ? { clientX: rect.left - 8, clientY: rect.top }
        : { clientX: rect.left, clientY: rect.top - 8 };
  useOS.getState().openMenu({ ...point, preventDefault: () => event.preventDefault() }, items);
}

export const togglePin = (id: string) =>
  useOS.getState().setSetting("pinned", toggle(useOS.getState().settings.pinned, id));

/** The app icon being dragged, from the dock or the App Grid (dragover events cannot read the drag's data). */
let dragged: string | null = null;
const endDrag = () => void (dragged = null);
export const appDragProps = (id: string) => ({
  draggable: true,
  onDragStart: (event: DragEvent) => {
    dragged = id;
    event.dataTransfer.setData("application/x-app", id);
    event.dataTransfer.effectAllowed = "copyMove";
  },
  onDragEnd: endDrag,
});

/** Moves (or pins) the dragged app to the place of `target`; without a target it goes to the end. */
export function placePinned(pinned: string[], id: string, target?: string): string[] {
  if (id === target) return pinned;
  const to = target === undefined ? pinned.length : pinned.indexOf(target);
  const rest = pinned.filter((other) => other !== id);
  return to < 0 ? [...rest, id] : [...rest.slice(0, to), id, ...rest.slice(to)];
}

/** What right-clicking an app offers, in the dock and in the App Grid. */
export function appMenu(app: AppDef, showWindows?: () => void): MenuItem[] {
  const os = useOS.getState();
  const pinned = os.settings.pinned.includes(app.id);
  const windows = os.windows.filter((win) => win.appId === app.id);
  const leaveOverlay = (action: () => void) => () => {
    os.setOverlay("none");
    action();
  };
  return [
    { label: app.name, heading: true },
    ...(showWindows && windows.length ? [{ label: "All Windows", action: showWindows }, "separator" as const] : []),
    ...(app.singleInstance && windows.length
      ? []
      : [
          {
            label: "New Window",
            action: leaveOverlay(() => os.openApp(app.id, { newWindow: true })),
          },
        ]),
    ...(app.actions ?? []).map(({ label, args }) => ({
      label,
      action: leaveOverlay(() => os.openApp(app.id, { newWindow: true, args })),
    })),
    "separator",
    { label: pinned ? "Unpin" : "Pin to Dock", action: () => togglePin(app.id) },
    {
      label: os.fs[launcherPath(app.id)] ? "Remove from Desktop" : "Add to Desktop",
      action: () => toggleLauncher(app.id),
    },
    "separator",
    { label: "App Details", action: leaveOverlay(() => os.openApp("app-center", { args: [app.id] })) },
    ...(windows.length
      ? [
          "separator" as const,
          {
            label: windows.length > 1 ? `Quit ${windows.length} Windows` : "Quit",
            action: () => windows.forEach((win) => os.requestClose(win.id)),
          },
        ]
      : []),
  ];
}

/** True while a window on this workspace covers the dock's place (Ubuntu's auto-hide only hides it then). */
function useOverlapped() {
  const area = useWorkArea();
  const view = useViewport();
  return useOS(({ windows, workspace, settings }) => {
    const dock = dockRect(view, settings.dockPosition, settings.dockIconSize);
    return windows.some(
      (win) => !win.minimized && win.workspace === workspace && intersects(snapRect(win.state, area, win.rect), dock),
    );
  });
}

export function Dock() {
  const { dockPosition, dockIconSize, dockAutohide, dockPanel, dockTrash, pinned } = useOS((state) => state.settings);
  const windows = useOS((state) => state.windows);
  const notes = useOS((state) => state.notes);
  const trashFull = trashed(useOS((state) => state.fs)).length > 0; // in render, not a selector: selectors rerun on every store change
  const focusedApp = useOS((state) => focusedWindow(state)?.appId);
  const overlay = useOS((state) => state.overlay);
  const [tip, setTip] = useState<{ label: string; x: number; y: number } | null>(null);
  const [previews, setPreviews] = useState<{ app: AppDef; anchor: DOMRect } | null>(null);
  const [launching, setLaunching] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const installed = useApps();
  const overlapped = useOverlapped();
  const covered = useOS(isFullscreen);
  const os = useOS.getState();
  const apps = dockApps(pinned, windows, installed);
  const side = SIDE[dockPosition];
  const thickness = dockThickness(dockIconSize);
  const vertical = dockPosition !== "bottom";
  const hidden = dockAutohide && overlapped && overlay === "none" && !previews;
  const cell = { width: dockIconSize + 8, height: dockIconSize + 8 };
  /** Pointer handlers that show `label` beside the hovered icon. */
  const tooltip = (label: string) => ({
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      const box = e.currentTarget.getBoundingClientRect();
      const x = dockPosition === "left" ? box.right : dockPosition === "right" ? box.left : box.left + box.width / 2;
      setTip({ label, x, y: vertical ? box.top + box.height / 2 : box.top });
    },
    onPointerLeave: () => setTip(null),
  });
  const list = useRef<HTMLDivElement>(null);
  const iconOf = (id: string) => list.current?.querySelector(`[data-dock-app="${id}"]`);
  useEffect(() => {
    if (focusedApp) iconOf(focusedApp)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [focusedApp]);

  const showWindows = (app: AppDef) => {
    setTip(null);
    const anchor = iconOf(app.id)?.getBoundingClientRect();
    if (anchor) setPreviews({ app, anchor });
  };
  function press(app: AppDef, event: MouseEvent) {
    const mine = windows.filter((win) => win.appId === app.id);
    const isFocused = focusedApp === app.id && overlay === "none";
    if (event.button === 1 || event.ctrlKey || event.metaKey) os.openApp(app.id, { newWindow: true });
    else if (event.shiftKey && isFocused) os.minimizeWindow(focusedWindow(useOS.getState())!.id);
    else if (isFocused && mine.length > 1 && os.settings.dockClickAction !== "minimize") return showWindows(app);
    else if (overlay !== "none" && mine.length) os.focusWindow(mine.reduce((a, b) => (b.z > a.z ? b : a)).id);
    else os.activateApp(app.id);
    if (!mine.length) setLaunching(app.id);
    os.setOverlay("none");
  }
  const dropApp = (event: DragEvent, target?: string) => {
    setDropTarget(null);
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    os.setSetting("pinned", placePinned(pinned, dragged, target));
    endDrag();
  };

  return (
    <nav
      aria-label="Dock"
      className={`group/dock fixed z-[5000] ${covered ? "hidden" : ""}`}
      style={
        vertical
          ? { [dockPosition]: 0, top: 32, bottom: 0, width: hidden ? 6 : thickness }
          : { left: 0, right: 0, bottom: 0, height: hidden ? 6 : thickness }
      }
    >
      <div
        className={`absolute flex items-center gap-0.5 border-white/10 bg-[#1d1d1d]/80 p-1.5 backdrop-blur-xl transition-transform duration-200 ${dockPanel ? side.panel : side.float} ${
          hidden ? `${side.hidden} group-hover/dock:translate-x-0 group-hover/dock:translate-y-0` : ""
        }`}
        style={
          vertical
            ? { width: dockPanel ? thickness : thickness - 6 }
            : { height: dockPanel ? thickness : thickness - 6 }
        }
        onDragOver={(e) => dragged && e.preventDefault()}
        onDrop={(e) => dropApp(e)}
      >
        <div
          ref={list}
          onScroll={() => setTip(null)}
          className={`flex min-h-0 min-w-0 gap-0.5 overflow-auto [scrollbar-width:none] ${vertical ? "flex-col" : "flex-row"}`}
        >
          {apps.map((app) => {
            const count = windows.filter((win) => win.appId === app.id).length;
            const badge = notes.filter((note) => note.icon === app.icon).length;
            return (
              <button
                key={app.id}
                data-dock-app={app.id}
                aria-label={app.name}
                style={cell}
                className={`relative grid shrink-0 place-items-center rounded-[9px] hover:bg-[#eee]/20 active:bg-[#eee]/30 ${focusedApp === app.id ? "bg-[#eee]/20" : ""} ${dropTarget === app.id ? "ring-2 ring-inset ring-white/70" : ""}`}
                {...tooltip(app.name)}
                {...appDragProps(app.id)}
                onDragOver={(e) => {
                  if (!dragged || dragged === app.id) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDropTarget(app.id);
                }}
                onDragLeave={() => setDropTarget(null)}
                onDrop={(e) => dropApp(e, app.id)}
                onClick={(e) => press(app, e)}
                onAuxClick={(e) => e.button === 1 && press(app, e)}
                onContextMenu={(e) =>
                  openBeside(
                    e,
                    appMenu(app, () => showWindows(app)),
                  )
                }
              >
                <img src={app.icon} alt="" draggable={false} style={{ width: dockIconSize }} />
                {launching === app.id && (
                  <img
                    src={app.icon}
                    alt=""
                    className="anim-launch pointer-events-none absolute"
                    style={{ width: dockIconSize }}
                    onAnimationEnd={() => setLaunching(null)}
                  />
                )}
                <span className={`absolute flex gap-0.5 ${side.dots}`}>
                  {Array.from({ length: Math.min(count, 4) }, (_, index) => (
                    <i key={index} className="block size-[5px] rounded-full bg-accent" />
                  ))}
                </span>
                {badge > 0 && (
                  <span
                    aria-label={`${badge} notifications`}
                    className="absolute right-0 top-0 min-w-[18px] rounded-full bg-[#e01b24] px-1 text-center text-[11px] font-bold leading-[18px] text-white"
                  >
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {dockTrash && (
          <hr className={`shrink-0 border-white/20 ${vertical ? "my-1 w-9 border-t" : "mx-1 h-9 border-l"}`} />
        )}
        {dockTrash && (
          <button
            aria-label="Trash"
            style={cell}
            className="relative grid shrink-0 place-items-center rounded-[9px] hover:bg-[#eee]/20"
            {...tooltip("Trash")}
            onClick={() => openPath(TRASH)}
            onDragOver={(e) => acceptsPaths(e) && e.preventDefault()}
            onDrop={(e) => dropPaths(e, TRASH)}
            onContextMenu={(e) =>
              openBeside(e, [
                { label: "Trash", heading: true },
                { label: "Open", action: () => openPath(TRASH) },
                { label: "Empty Trash", disabled: !trashFull, action: () => tryFs(emptyTrash) },
              ])
            }
          >
            <img
              src={trashFull ? ICONS["trash-full"] : ICONS.trash}
              alt=""
              draggable={false}
              style={{ width: dockIconSize }}
            />
          </button>
        )}
        {dockPanel && <div className="flex-1" />}
        <button
          aria-label="Show Applications"
          style={cell}
          className={`relative grid shrink-0 place-items-center rounded-[9px] text-white hover:bg-[#eee]/20 ${overlay === "grid" ? "bg-[#eee]/20" : ""}`}
          {...tooltip("Show Apps")}
          onClick={() => os.setOverlay(overlay === "grid" ? "none" : "grid")}
          onContextMenu={(e) =>
            openBeside(e, [
              { label: "Dock Settings…", action: () => os.openApp("settings", { args: ["ubuntu-desktop"] }) },
            ])
          }
        >
          <AppGridLogo style={{ width: dockIconSize * 0.6, height: dockIconSize * 0.6 }} />
        </button>
      </div>
      {tip && (
        <span
          role="tooltip"
          className={`pointer-events-none fixed whitespace-nowrap rounded-full border border-white/10 bg-[#1d1d1d] px-3.5 py-1.5 text-sm text-white shadow-lg ${side.tip}`}
          style={{ left: tip.x, top: tip.y }}
        >
          {tip.label}
        </span>
      )}
      {previews && <WindowPreviews {...previews} onClose={() => setPreviews(null)} />}
    </nav>
  );
}

/** Dock order: the pinned apps, then the running ones that are not pinned. */
function dockApps(pinned: string[], windows: { appId: string }[], installed: AppDef[]) {
  const running = [...new Set(windows.map((win) => win.appId))];
  return [...pinned, ...running.filter((id) => !pinned.includes(id))]
    .map((id) => installed.find((app) => app.id === id))
    .filter((app) => app !== undefined);
}

/** Super+1…9: opens or activates the app at that place in the dock; with Shift it always opens a new window. */
export function activateDockIndex(index: number, newWindow: boolean) {
  const os = useOS.getState();
  const installed = APPS.filter((app) => !app.optional || os.settings.snaps.includes(app.id));
  const app = dockApps(os.settings.pinned, os.windows, installed)[index];
  if (!app) return;
  os.setOverlay("none");
  if (newWindow) os.openApp(app.id, { newWindow: true });
  else os.activateApp(app.id);
}
