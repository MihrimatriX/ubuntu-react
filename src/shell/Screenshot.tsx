// GNOME's screenshot tool (Print): choose a selection, the screen or a window, then press the round button (or Enter).
// The overlay hides itself before the picture is taken.
import { useEffect, useEffectEvent, useRef, useState, type PointerEvent } from "react";
import { create } from "zustand";
import type { Rect } from "../lib/snap";
import { canCapture, takeScreenshot } from "../os/capture";
import { AppWindow, Monitor, Square, X } from "../os/symbolic";
import { notify, useOS } from "../os/store";

type Mode = "selection" | "screen" | "window";
const useTool = create<{ open: boolean }>(() => ({ open: false }));

export function openScreenshotTool() {
  if (canCapture()) useTool.setState({ open: true });
  else notify({ title: "Screenshots are not available", body: "This browser does not let pages capture the screen." });
}

export const ScreenshotTool = () => (useTool((state) => state.open) ? <Tool /> : null);

const MODES: { id: Mode; label: string; icon: typeof Square }[] = [
  { id: "selection", label: "Selection", icon: Square },
  { id: "screen", label: "Screen", icon: Monitor },
  { id: "window", label: "Window", icon: AppWindow },
];
const CORNERS = ["nw", "ne", "sw", "se"] as const;
type Handle = (typeof CORNERS)[number] | "move" | "new";
const MIN = 16;

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The selection after dragging `handle` from `from` to `to`. */
export function dragged(
  rect: Rect,
  handle: Handle,
  from: { x: number; y: number },
  to: { x: number; y: number },
): Rect {
  const [width, height] = [innerWidth, innerHeight];
  if (handle === "move")
    return {
      ...rect,
      x: clamp(rect.x + to.x - from.x, 0, width - rect.w),
      y: clamp(rect.y + to.y - from.y, 0, height - rect.h),
    };
  // The corner opposite the dragged one stays put; a new selection grows from where the drag began.
  const anchor =
    handle === "new"
      ? from
      : { x: handle.endsWith("w") ? rect.x + rect.w : rect.x, y: handle.startsWith("n") ? rect.y + rect.h : rect.y };
  const [x, y] = [clamp(to.x, 0, width), clamp(to.y, 0, height)];
  return {
    x: Math.min(anchor.x, x),
    y: Math.min(anchor.y, y),
    w: Math.max(Math.abs(anchor.x - x), MIN),
    h: Math.max(Math.abs(anchor.y - y), MIN),
  };
}

function Tool() {
  const windows = useOS((state) => state.windows);
  const workspace = useOS((state) => state.workspace);
  const visible = windows.filter((win) => win.workspace === workspace && !win.minimized);
  const [mode, setMode] = useState<Mode>("selection");
  const [area, setArea] = useState<Rect>(() => ({
    x: innerWidth / 4,
    y: innerHeight / 4,
    w: innerWidth / 2,
    h: innerHeight / 2,
  }));
  const [picked, setPicked] = useState(
    visible.reduce((top, win) => (win.z > (top?.z ?? -1) ? win : top), visible[0])?.id,
  );
  const drag = useRef<{ handle: Handle; from: { x: number; y: number }; start: Rect } | null>(null);
  const close = () => useTool.setState({ open: false });

  const rectOf = (id: string): Rect => {
    const box = document.querySelector(`[data-window="${CSS.escape(id)}"]`)!.getBoundingClientRect();
    return { x: box.x, y: box.y, w: box.width, h: box.height };
  };
  const target = mode === "selection" ? area : mode === "window" && picked ? rectOf(picked) : null;
  const ready = mode !== "window" || !!picked;
  const capture = () => {
    if (!ready) return;
    close();
    void takeScreenshot(target);
  };

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const chosen = { s: "selection", c: "screen", w: "window" }[event.key.toLowerCase()] as Mode | undefined;
    if (event.key === "Escape") close();
    else if (event.key === "Enter" || event.key === " ") capture();
    else if (chosen && (chosen !== "window" || visible.length)) setMode(chosen);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  const grabHandle = (handle: Handle) => (event: PointerEvent<HTMLElement>) => {
    if (mode !== "selection" || event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { handle, from: { x: event.clientX, y: event.clientY }, start: area };
  };
  const onMove = (event: PointerEvent) => {
    if (!drag.current) return;
    const { handle, from, start } = drag.current;
    setArea(dragged(start, handle, from, { x: event.clientX, y: event.clientY }));
  };
  const onUp = () => (drag.current = null);

  return (
    <div
      role="dialog"
      aria-label="Screenshot"
      className={`fixed inset-0 z-[9500] text-white ${mode === "selection" ? "cursor-crosshair" : ""}`}
      onPointerDown={grabHandle("new")}
      onPointerMove={onMove}
      onPointerUp={onUp}
    >
      {mode === "selection" && (
        <div
          className="absolute cursor-move border-2 border-white shadow-[0_0_0_100vmax_rgb(0_0_0/0.5)]"
          style={{ left: area.x, top: area.y, width: area.w, height: area.h }}
          onPointerDown={grabHandle("move")}
        >
          {CORNERS.map((corner) => (
            <span
              key={corner}
              className="absolute size-5 rounded-full bg-white shadow"
              style={{
                [corner[0] === "n" ? "top" : "bottom"]: -11,
                [corner[1] === "w" ? "left" : "right"]: -11,
                cursor: corner === "nw" || corner === "se" ? "nwse-resize" : "nesw-resize",
              }}
              onPointerDown={grabHandle(corner)}
            />
          ))}
        </div>
      )}
      {mode === "screen" && <div className="absolute inset-0 border-4 border-accent" />}
      {mode === "window" && (
        <div className="absolute inset-0 bg-black/50">
          {visible.map((win) => {
            const box = rectOf(win.id);
            return (
              <button
                key={win.id}
                aria-label={win.title}
                aria-pressed={win.id === picked}
                className={`absolute rounded-xl ${win.id === picked ? "border-4 border-accent bg-white/15" : "border-2 border-white/40 hover:bg-white/10"}`}
                style={{ left: box.x, top: box.y, width: box.w, height: box.h, zIndex: win.z }}
                onClick={() => setPicked(win.id)}
                onDoubleClick={capture}
              />
            );
          })}
        </div>
      )}
      <div
        className="absolute bottom-10 left-1/2 z-[100000] flex -translate-x-1/2 cursor-default flex-col items-center gap-3 rounded-[28px] border border-white/10 bg-[#303030] p-4 shadow-2xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          aria-label="Close"
          className="absolute -right-2 -top-2 grid size-7 place-items-center rounded-full bg-[#4a4a4a] hover:bg-[#5a5a5a]"
          onClick={close}
        >
          <X className="size-4" />
        </button>
        <div role="radiogroup" aria-label="Capture" className="flex gap-2">
          {MODES.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              role="radio"
              aria-checked={mode === id}
              disabled={id === "window" && !visible.length}
              className={`flex w-24 flex-col items-center gap-2 rounded-2xl py-3 text-sm disabled:opacity-40 ${mode === id ? "bg-white/20" : "hover:bg-white/10"}`}
              onClick={() => setMode(id)}
            >
              <Icon className="size-6" />
              {label}
            </button>
          ))}
        </div>
        <button
          aria-label="Take Screenshot"
          title="Take Screenshot"
          disabled={!ready}
          className="grid size-12 place-items-center rounded-full border-4 border-white disabled:opacity-40"
          onClick={capture}
        >
          <span className="size-8 rounded-full bg-white" />
        </button>
      </div>
    </div>
  );
}
