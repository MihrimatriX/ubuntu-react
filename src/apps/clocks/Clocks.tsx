// GNOME Clocks 46: an AdwViewSwitcher with World, Alarms, Stopwatch and Timer; "+" at the start of the header
// bar adds a world clock, an alarm or a timer for the visible page. Timers and the stopwatch live in small
// stores (model.ts), so they keep counting on other tabs and after the window closes.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { AlarmClock, Globe, Hourglass, Plus, Timer as StopwatchIcon } from "../../os/symbolic";
import { HeaderSlot } from "../../shell/chrome";
import { HeaderButton, MainMenu, ViewSwitcher, type ShortcutGroup } from "../../shell/adw";
import type { AppProps } from "../registry";
import { stopwatch, useRinging, useStopwatch } from "./model";
import { World } from "./world";
import { Alarms, Ringing } from "./alarms";
import { Stopwatch, Timers } from "./timing";
import type { PageProps } from "./widgets";

const PAGES = {
  world: { label: "World", icon: <Globe />, add: "Add World Clock", Page: World },
  alarms: { label: "Alarms", icon: <AlarmClock />, add: "Add Alarm", Page: Alarms },
  stopwatch: { label: "Stopwatch", icon: <StopwatchIcon />, add: null, Page: Stopwatch },
  timer: { label: "Timer", icon: <Hourglass />, add: "Add Timer", Page: Timers },
} satisfies Record<
  string,
  { label: string; icon: ReactNode; add: string | null; Page: (props: PageProps) => ReactNode }
>;
type PageId = keyof typeof PAGES;
const ORDER = Object.keys(PAGES) as PageId[];

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+N", "New world clock, alarm or timer"],
      ["Ctrl+Page Up", "Go to the previous section"],
      ["Ctrl+Page Down", "Go to the next section"],
      ["Alt+1…4", "Go to a section"],
    ],
  },
  {
    title: "Stopwatch",
    shortcuts: [
      ["Space", "Start, stop or continue"],
      ["Enter", "Lap"],
      ["Delete", "Reset"],
    ],
  },
];

export default function Clocks({ windowId }: AppProps) {
  const [page, setPage] = useState<PageId>("world");
  const [adding, setAdding] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const { add, Page } = PAGES[page];
  const alarm = useRinging((state) => state.alarm);

  useEffect(() => {
    root.current?.focus();
  }, []);

  const go = (next: PageId) => {
    setAdding(false);
    setPage(next);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (adding || (event.target as HTMLElement).closest("input, button, [role=alertdialog]")) {
      // Buttons keep Space/Enter; section switching still works from anywhere.
      if (!(event.ctrlKey && event.key.startsWith("Page"))) return;
    }
    const index = ORDER.indexOf(page);
    if (event.ctrlKey && event.key === "PageUp") go(ORDER[(index + ORDER.length - 1) % ORDER.length]!);
    else if (event.ctrlKey && event.key === "PageDown") go(ORDER[(index + 1) % ORDER.length]!);
    else if (event.altKey && /^[1-4]$/.test(event.key)) go(ORDER[Number(event.key) - 1]!);
    else if (event.ctrlKey && event.key.toLowerCase() === "n" && add) setAdding(true);
    else if (page === "stopwatch" && event.key === " ") stopwatch.toggle();
    else if (page === "stopwatch" && event.key === "Enter" && useStopwatch.getState().running) stopwatch.lapOrClear();
    else if (page === "stopwatch" && event.key === "Delete" && !useStopwatch.getState().running) stopwatch.lapOrClear();
    else return;
    event.preventDefault();
  };

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="relative flex h-full flex-col bg-window outline-none"
    >
      {add && (
        <HeaderSlot windowId={windowId} side="start">
          <HeaderButton label={add} onClick={() => setAdding(true)}>
            <Plus />
          </HeaderButton>
        </HeaderSlot>
      )}
      <ViewSwitcher
        windowId={windowId}
        pages={ORDER.map((id) => ({ id, label: PAGES[id].label, icon: PAGES[id].icon }))}
        value={page}
        onChange={go}
        narrowBelow={700}
      />
      <MainMenu windowId={windowId} appId="clocks" shortcuts={SHORTCUTS} />
      {/* Not positioned, so the pages' dialogs cover the whole window instead of scrolling with the list. */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {alarm ? <Ringing alarm={alarm} /> : <Page adding={adding} setAdding={setAdding} />}
      </div>
    </div>
  );
}
