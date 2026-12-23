// Session screens around the desktop: boot splash (~1.5s) → GDM login (any password; skipped with
// Settings › Users › Automatic Login) → desktop; the
// lock screen (clock, then password on click/key) overlays the still-running desktop; Power Off is a
// black screen with a power-on button that boots again.
import { useEffect, useRef, useState } from "react";
import { enterFullscreen } from "../os/keyboard";
import { useOS, useWallpaper } from "../os/store";
import { AppGridLogo, ChevronRight, Power, StatusUser } from "../os/symbolic";
import { formatTime, StatusIcons, useMinute } from "./TopBar";

const BOOT_MS = 1500;

/** Ubuntu's 2022 lockup: the Circle of Friends on an orange tag that hangs beside the wordmark. */
function UbuntuLogo({ className = "" }: { className?: string }) {
  return (
    <span role="img" aria-label="Ubuntu" className={`flex items-end gap-[0.3em] leading-none text-white ${className}`}>
      <span className="flex h-[1.75em] w-[1.1em] items-end justify-center bg-[#e95420] pb-[0.12em]">
        <AppGridLogo className="size-[0.85em]" />
      </span>
      <span className="pb-[0.08em] font-normal">Ubuntu</span>
    </span>
  );
}

function enterDesktop() {
  const os = useOS.getState();
  os.setSession("desktop");
  if (os.hintShown) return;
  useOS.setState({ hintShown: true });
  os.notify({
    title: "Tip: press F11 for full screen",
    body: "Full screen with keyboard lock lets Super, Alt+Tab and Ctrl+Alt+T reach Ubuntu. Alternatives are listed in Settings › Keyboard.",
    actions: [{ label: "Enter Full Screen", run: enterFullscreen }],
  });
}

export function BootSplash() {
  useEffect(() => {
    const timer = setTimeout(() => {
      if (useOS.getState().settings.flags.autoLogin) enterDesktop();
      else useOS.getState().setSession("login");
    }, BOOT_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="fixed inset-0 flex flex-col items-center justify-center bg-black text-white" aria-label="Booting">
      <i className="mt-[30vh] block size-10 animate-spin rounded-full border-[3px] border-white/15 border-t-white" />
      <UbuntuLogo className="absolute bottom-[8vh] text-4xl" />
    </div>
  );
}

function Avatar({ size = "size-24", icon = "size-12" }: { size?: string; icon?: string }) {
  return (
    <div className={`${size} grid shrink-0 place-items-center rounded-full bg-white/10 text-white`}>
      <StatusUser className={icon} />
    </div>
  );
}

/** Avatar, name and a password entry; any non-empty password is accepted. */
function PasswordPrompt({ onUnlock, onCancel }: { onUnlock: () => void; onCancel?: () => void }) {
  const [password, setPassword] = useState("");
  return (
    <form
      className="anim-pop flex flex-col items-center gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (password) onUnlock();
      }}
    >
      <Avatar />
      <span className="text-xl font-bold">ubuntu</span>
      <div className="relative w-72">
        <input
          autoFocus
          type="password"
          aria-label="Password"
          placeholder="Password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCancel?.()}
          className="h-10 w-full rounded-full bg-white/10 px-4 pr-11 text-white outline-none placeholder:text-white/50 focus:ring-2 focus:ring-accent"
        />
        <button
          aria-label="Unlock"
          disabled={!password}
          className="absolute right-1 top-1 grid size-8 place-items-center rounded-full hover:bg-white/15 disabled:opacity-40"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </form>
  );
}

export function LoginScreen() {
  const now = useMinute();
  const settings = useOS((state) => state.settings);
  const [chosen, setChosen] = useState(false);
  return (
    <div className="fixed inset-0 flex flex-col bg-[#222] text-white">
      <header className="relative flex h-8 items-center justify-end gap-2.5 px-4 text-sm font-bold [&>svg]:size-4">
        <span className="absolute inset-x-0 text-center">
          {now.toLocaleDateString("en-US", { month: "short", day: "numeric" })}&nbsp;&nbsp;
          {formatTime(now, settings.clock24)}
        </span>
        <StatusIcons settings={settings} />
        <button
          aria-label="Power Off"
          title="Power Off"
          className="relative grid size-6 place-items-center rounded-full hover:bg-white/15 [&>svg]:size-4"
          onClick={() => useOS.getState().setSession("off")}
        >
          <Power />
        </button>
      </header>
      <main className="grid flex-1 place-items-center">
        {chosen ? (
          <PasswordPrompt onUnlock={enterDesktop} onCancel={() => setChosen(false)} />
        ) : (
          <button
            autoFocus
            className="flex w-96 max-w-[90vw] items-center gap-4 rounded-xl bg-white/5 p-3 hover:bg-white/10"
            onClick={() => setChosen(true)}
          >
            <Avatar size="size-14" icon="size-7" />
            <span className="text-lg font-bold">ubuntu</span>
          </button>
        )}
      </main>
      <footer className="flex justify-center pb-[6vh]">
        <UbuntuLogo className="text-3xl" />
      </footer>
    </div>
  );
}

export function LockScreen() {
  const now = useMinute();
  const settings = useOS((state) => state.settings);
  const wallpaper = useWallpaper();
  const [prompt, setPrompt] = useState(false);
  const lockedAt = useRef(Date.now());
  const missed = useOS((state) =>
    state.settings.lockNotifications ? state.notes.filter((note) => note.time >= lockedAt.current).length : 0,
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => !prompt && event.key !== "Escape" && setPrompt(true);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [prompt]);
  return (
    <div className="fixed inset-0 z-[10000] overflow-hidden bg-black text-white" onClick={() => setPrompt(true)}>
      <div
        className="absolute -inset-10 scale-105 bg-cover bg-center blur-2xl brightness-50"
        style={{ backgroundImage: `url("${wallpaper}")` }}
      />
      <div className="relative flex h-8 items-center justify-end gap-2.5 px-4 [&>svg]:size-4" aria-hidden>
        <StatusIcons settings={settings} />
      </div>
      <div className="relative grid h-[calc(100%-32px)] place-items-center">
        {prompt ? (
          <PasswordPrompt onUnlock={() => useOS.getState().setLocked(false)} onCancel={() => setPrompt(false)} />
        ) : (
          <div className="anim-pop flex flex-col items-center">
            <span className="text-8xl font-extralight tabular-nums">{formatTime(now, settings.clock24)}</span>
            <span className="mt-2 text-2xl">
              {now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
            </span>
            {missed > 0 && (
              <span className="mt-8 rounded-full bg-white/15 px-4 py-1.5 text-sm">
                {missed} new notification{missed > 1 ? "s" : ""}
              </span>
            )}
            <span className="mt-24 text-sm text-white/60">Click or press a key to unlock</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function PowerOff() {
  return (
    <div className="fixed inset-0 grid place-items-center bg-black">
      <button
        aria-label="Power On"
        className="flex flex-col items-center gap-3 text-white/40 hover:text-white/80"
        onClick={() => useOS.getState().setSession("boot")}
      >
        <Power className="size-14" />
        Power on
      </button>
    </div>
  );
}
