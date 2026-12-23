// The dock's window previews: a popup beside the icon with one thumbnail per open window of the app, as Ubuntu Dock
// shows when an app has several. A thumbnail is a still copy of the window's DOM scaled down (pages inside iframes
// cannot be copied, so the app icon stands in for them).
import { useEffect, useLayoutEffect, useRef } from "react";
import type { AppDef } from "../apps/registry";
import { X } from "../os/symbolic";
import { useOS } from "../os/store";
import type { Win } from "../os/windows";

const SIZE = { w: 220, h: 140 };

/** Copies the window's DOM without anything that would load, run or clash with the original. */
function snapshot(source: HTMLElement, width: number): HTMLElement {
  const copy = source.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("iframe, video, audio, script, [role=tooltip]").forEach((el) => el.remove());
  copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
  copy.removeAttribute("data-window");
  copy.removeAttribute("role");
  copy.inert = true;
  const originals = source.querySelectorAll("canvas");
  copy.querySelectorAll("canvas").forEach((canvas, index) => {
    if (originals[index]?.width) canvas.getContext("2d")?.drawImage(originals[index], 0, 0);
  });
  const { offsetWidth: w, offsetHeight: h } = source;
  const scale = Math.min(width / w, SIZE.h / h);
  Object.assign(copy.style, { left: "0", top: "0", zIndex: "0", transform: `scale(${scale})`, transition: "none" });
  copy.style.marginLeft = `${(width - w * scale) / 2}px`;
  copy.style.marginTop = `${(SIZE.h - h * scale) / 2}px`;
  // Minimized windows are shrunk and hidden; show them as they were.
  const frame = copy.firstElementChild as HTMLElement | null;
  if (frame) Object.assign(frame.style, { transform: "none", opacity: "1", visibility: "visible", animation: "none" });
  return copy;
}

function Thumbnail({ win }: { win: Win }) {
  const host = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const source = document.querySelector<HTMLElement>(`[data-window="${win.id}"]`);
    if (source?.offsetWidth) host.current?.replaceChildren(snapshot(source, SIZE.w));
  }, [win.id]);
  return <span ref={host} aria-hidden className="absolute inset-0 block overflow-hidden rounded-lg" />;
}

export function WindowPreviews({
  app,
  anchor,
  onClose,
}: {
  app: AppDef;
  anchor: { left: number; top: number; right: number; bottom: number };
  onClose: () => void;
}) {
  const windows = useOS((state) => state.windows).filter((win) => win.appId === app.id);
  const position = useOS((state) => state.settings.dockPosition);
  const root = useRef<HTMLDivElement>(null);
  const vertical = position !== "bottom";
  useEffect(() => {
    if (!windows.length) onClose();
  });
  useLayoutEffect(() => {
    const el = root.current!;
    const { width, height } = el.getBoundingClientRect();
    const middle = vertical ? (anchor.top + anchor.bottom - height) / 2 : (anchor.left + anchor.right - width) / 2;
    const inside = (value: number, size: number, limit: number, from = 8) =>
      Math.max(from, Math.min(value, limit - size - 8));
    el.style.left = `${position === "left" ? anchor.right + 10 : position === "right" ? anchor.left - width - 10 : inside(middle, width, innerWidth)}px`;
    el.style.top = `${vertical ? inside(middle, height, innerHeight, 40) : anchor.top - height - 10}px`;
    el.querySelector("button")?.focus();
  }, [anchor, position, vertical, windows.length]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (event.key === "Escape") onClose();
    if (!step) return;
    const buttons = [...root.current!.querySelectorAll<HTMLButtonElement>("[data-preview]")];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[(index + step + buttons.length) % buttons.length]?.focus();
    event.preventDefault();
  };

  return (
    <div className="fixed inset-0 z-[8500]" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={root}
        role="dialog"
        aria-label={`${app.name} windows`}
        onKeyDown={onKeyDown}
        className={`anim-pop absolute flex max-h-[calc(100%-48px)] max-w-[calc(100%-16px)] gap-2 overflow-auto rounded-2xl border border-white/10 bg-[#2b2b2b]/95 p-3 text-white shadow-2xl [scrollbar-width:none] ${vertical ? "flex-col" : "flex-row"}`}
      >
        {windows.map((win) => (
          <div key={win.id} className="group relative shrink-0" style={{ width: SIZE.w }}>
            <button
              data-preview
              aria-label={win.title}
              className="flex w-full flex-col gap-1.5 rounded-xl p-1 hover:bg-white/10 focus:bg-white/15 focus:outline-none"
              onClick={() => {
                onClose();
                useOS.getState().setOverlay("none");
                useOS.getState().focusWindow(win.id);
              }}
            >
              <span className="relative block w-full" style={{ height: SIZE.h }}>
                <Thumbnail win={win} />
                <img src={app.icon} alt="" className="absolute bottom-0 left-1/2 size-8 -translate-x-1/2 drop-shadow" />
              </span>
              <span className="block w-full truncate text-center text-sm">{win.title}</span>
            </button>
            <button
              aria-label={`Close ${win.title}`}
              className="absolute right-0 top-0 hidden size-6 place-items-center rounded-full bg-[#4a4a4a] hover:bg-[#5a5a5a] group-focus-within:grid group-hover:grid"
              onClick={() => useOS.getState().requestClose(win.id)}
            >
              <X className="size-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
