// GNOME's end-session dialog for Log Out, Restart and Power Off: counts down from 60 seconds, lists the windows
// with unsaved work, and acts when confirmed or when the time is up.
import { useEffect, useState } from "react";
import { create } from "zustand";
import { appById } from "../apps/registry";
import { useOS, type Session } from "../os/store";

type Kind = "logout" | "restart" | "poweroff";

const KINDS: Record<Kind, { title: string; next: Session; text: (seconds: number) => string }> = {
  logout: {
    title: "Log Out",
    next: "login",
    text: (seconds) => `ubuntu will be logged out automatically in ${seconds} seconds.`,
  },
  restart: {
    title: "Restart",
    next: "boot",
    text: (seconds) => `The system will restart automatically in ${seconds} seconds.`,
  },
  poweroff: {
    title: "Power Off",
    next: "off",
    text: (seconds) => `The system will power off automatically in ${seconds} seconds.`,
  },
};
const COUNTDOWN = 60;

const usePending = create<{ kind: Kind | null }>(() => ({ kind: null }));

export const endSession = (kind: Kind) => usePending.setState({ kind });
const cancel = () => usePending.setState({ kind: null });

export function EndSessionDialog() {
  const kind = usePending((state) => state.kind);
  return kind && <Countdown key={kind} kind={kind} />;
}

function Countdown({ kind }: { kind: Kind }) {
  const { title, next, text } = KINDS[kind];
  const [seconds, setSeconds] = useState(COUNTDOWN);
  const unsaved = useOS((state) => state.windows).filter((win) => win.dirty === true);
  const confirm = () => {
    cancel();
    useOS.getState().setSession(next);
  };
  useEffect(() => {
    if (seconds === 0) return confirm();
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  });

  return (
    <div
      className="fixed inset-0 z-[9200] grid place-items-center bg-black/50"
      onKeyDown={(e) => e.key === "Escape" && cancel()}
    >
      <div
        role="alertdialog"
        aria-label={title}
        className="anim-pop w-[26rem] max-w-[95vw] overflow-hidden rounded-[14px] border border-line bg-shell text-center text-fg shadow-2xl"
      >
        <h2 className="px-6 pt-7 text-xl font-bold">{title}</h2>
        <p className="px-6 pb-7 pt-3 text-sm">{text(seconds)}</p>
        {unsaved.length > 0 && (
          <div className="mx-6 mb-6 rounded-lg bg-hover p-3 text-left text-sm">
            <p className="mb-2 text-fg-dim">Some apps have unsaved work</p>
            {unsaved.map((win) => (
              <p key={win.id} className="flex items-center gap-2 py-1">
                <img src={appById(win.appId)?.icon} alt="" className="size-6" />
                <span className="truncate">{win.title}</span>
              </p>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 border-t border-line text-sm font-bold [&>button:hover]:bg-hover [&>button]:h-12">
          <button className="border-r border-line" onClick={cancel}>
            Cancel
          </button>
          <button autoFocus onClick={confirm}>
            {title}
          </button>
        </div>
      </div>
    </div>
  );
}
