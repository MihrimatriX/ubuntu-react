// The logged-in session: wallpaper + desktop icons, the window layer (translated per workspace so switching
// slides), top bar, dock and global overlays. Brightness and Night Light are pointer-transparent overlays.
import { useEffect, useState } from "react";
import { appsForMime, type AppDef } from "../apps/registry";
import { basename, expireTrash } from "../os/fs";
import { openPath } from "../os/launch";
import { nightLightActive, useApps, useOS, useWallpaper } from "../os/store";
import { useGlobalKeyboard } from "../os/keyboard";
import { focusedWindow } from "../os/windows";
import { AltTab, Osd } from "./AltTab";
import { AppGrid } from "./AppGrid";
import { ContextMenu } from "./ContextMenu";
import { DesktopIcons } from "./DesktopIcons";
import { Dock } from "./Dock";
import { EndSessionDialog } from "./EndSession";
import { ScreenshotTool } from "./Screenshot";
import { Notifications } from "./Notifications";
import { Overview, OverviewBackdrop } from "./Overview";
import { TopBar, useMinute } from "./TopBar";
import { Switch } from "./chrome";
import { Window } from "./Window";
import { useReminders } from "../apps/calendar/reminders";
import { useClockWatcher } from "../apps/clocks/model";

/** The "Open With" chooser: recommended apps first, and a switch that makes the choice the default for the file type. */
function OpenWith() {
  const path = useOS((state) => state.openWith);
  return path ? <OpenWithDialog key={path} path={path} /> : null;
}

function OpenWithDialog({ path }: { path: string }) {
  const mime = useOS((state) => state.fs[path]?.mime ?? "");
  const [always, setAlways] = useState(false);
  const apps = useApps();
  const recommended = appsForMime(mime).filter((app) => apps.includes(app));
  const others = apps.filter((app) => !recommended.includes(app));
  const close = () => useOS.getState().setOpenWith(null);
  const choose = (app: AppDef) => {
    const { settings, setSetting } = useOS.getState();
    if (always) setSetting("defaultApps", { ...settings.defaultApps, [mime]: app.id });
    close();
    openPath(path, app.id);
  };
  const list = (title: string, items: AppDef[], focusFirst: boolean) =>
    items.length > 0 && (
      <>
        <span className="px-2 pb-1 pt-2 text-xs font-bold text-fg-dim">{title}</span>
        {items.map((app, index) => (
          <button
            key={app.id}
            autoFocus={focusFirst && index === 0}
            className="flex items-center gap-3 rounded-lg p-2 text-left hover:bg-hover focus:bg-hover"
            onClick={() => choose(app)}
          >
            <img src={app.icon} alt="" className="size-8" />
            {app.name}
          </button>
        ))}
      </>
    );
  return (
    <div
      className="fixed inset-0 z-[8500] grid place-items-center bg-black/40"
      onPointerDown={close}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div
        role="dialog"
        aria-label="Open With"
        className="anim-pop w-96 rounded-2xl bg-popover p-4 text-fg shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <h3 className="text-center font-bold">Open “{basename(path)}”</h3>
        <p className="mb-1 text-center text-sm text-fg-dim">Choose an application</p>
        <div className="flex max-h-80 flex-col overflow-y-auto">
          {list("Recommended Apps", recommended, true)}
          {list(recommended.length ? "Other Apps" : "Apps", others, !recommended.length)}
        </div>
        {mime && (
          <label className="mt-3 flex items-center gap-3 px-2 text-sm">
            <span className="flex-1">Always use for this file type</span>
            <Switch label="Always use for this file type" checked={always} onChange={setAlways} />
          </label>
        )}
        <button className="btn mt-3 w-full" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Locks the screen after Settings › Power › Screen Blank minutes without pointer or keyboard input. */
function useIdleLock(enabled: boolean) {
  const minutes = useOS((state) => state.settings.blankMinutes);
  useEffect(() => {
    if (!enabled || !minutes) return;
    let timer = setTimeout(lock, minutes * 60_000);
    function lock() {
      useOS.getState().setLocked(true);
    }
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, minutes * 60_000);
    };
    const events = ["pointermove", "pointerdown", "keydown", "wheel"];
    events.forEach((type) => window.addEventListener(type, reset, true));
    return () => {
      clearTimeout(timer);
      events.forEach((type) => window.removeEventListener(type, reset, true));
    };
  }, [enabled, minutes]);
}

/** Clicks inside an <iframe> never reach the desktop, but the frame takes the focus: raise the window it is in. */
function useFrameClicks() {
  useEffect(() => {
    const onBlur = () => {
      const { windows, focusWindow, setPanel, closeMenu } = useOS.getState();
      if (document.activeElement?.tagName !== "IFRAME") return;
      const id = document.activeElement.closest<HTMLElement>("[data-window]")?.dataset.window;
      const win = windows.find((candidate) => candidate.id === id);
      if (!win) return;
      closeMenu();
      setPanel("none");
      if (focusedWindow(useOS.getState())?.id !== win.id) focusWindow(win.id);
    };
    addEventListener("blur", onBlur);
    return () => removeEventListener("blur", onBlur);
  }, []);
}

/** Night Light's warm tint, on now or on its schedule. */
function NightLightTint() {
  const settings = useOS((state) => state.settings);
  const now = useMinute();
  if (!nightLightActive(settings, now)) return null;
  return (
    <div
      className="pointer-events-none fixed inset-0 z-[9500] bg-[#ff9329] mix-blend-multiply"
      style={{ opacity: 0.08 + settings.nightLightWarmth * 0.0035 }}
    />
  );
}

export function Desktop() {
  const wallpaper = useWallpaper();
  const brightness = useOS((state) => state.settings.brightness);
  const windows = useOS((state) => state.windows);
  const workspace = useOS((state) => state.workspace);
  const locked = useOS((state) => state.locked);
  useGlobalKeyboard(!locked);
  useIdleLock(!locked);
  useClockWatcher();
  useReminders();
  useFrameClicks();
  useEffect(() => {
    const { settings, updateFs } = useOS.getState();
    if (settings.trashDays) updateFs((fs) => expireTrash(fs, settings.trashDays));
  }, []);

  return (
    <div
      className="fixed inset-0 overflow-hidden bg-black bg-cover bg-center"
      style={{ backgroundImage: `url("${wallpaper}")` }}
    >
      <DesktopIcons />
      <OverviewBackdrop />
      <div
        className="pointer-events-none absolute inset-0 transition-transform duration-250 ease-out"
        style={{ transform: `translateX(${-workspace * 100}vw)` }}
      >
        {windows.map((win) => (
          <Window key={win.id} win={win} />
        ))}
      </div>
      <Overview />
      <AppGrid />
      <TopBar />
      <Dock />
      <AltTab />
      <Osd />
      <Notifications />
      <OpenWith />
      <ContextMenu />
      <EndSessionDialog />
      <ScreenshotTool />
      <NightLightTint />
      <div
        className="pointer-events-none fixed inset-0 z-[9500] bg-black"
        style={{ opacity: (1 - brightness / 100) * 0.8 }}
      />
    </div>
  );
}
