// GNOME Calendar 46: a sidebar with a small month and the coming days' agenda, and a Week or Month view beside it.
// Events have times, a calendar (color), repeats, a place, notes and a reminder; they live in the persisted settings
// and also show in the top bar's calendar. Drag across the week view to add one, drag an event to another day to move it.
import { useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { dayKey, monthGrid } from "../../lib/dates";
import { addDays, dateOf, eventsOn, isAllDay, occurrenceStart, type CalendarEvent } from "../../lib/events";
import { CalendarIcon, ChevronLeft, ChevronRight, List, Plus, Search } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { focusedWindow } from "../../os/windows";
import { HeaderButton, MainMenu, StatusPage, toast, ViewSwitcher, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import { formatTime } from "../clocks/model";
import type { AppProps } from "../registry";
import { EventDialog } from "./EventDialog";
import { CalendarsDialog } from "./CalendarsDialog";
import { MonthView } from "./MonthView";
import { WeekView } from "./WeekView";

/** Matches the registry's sidebarWidth. */
const SIDEBAR = 260;
const AGENDA_DAYS = 30;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "General",
    shortcuts: [
      ["Ctrl+N", "New event"],
      ["Ctrl+F", "Search"],
      ["F10", "Main menu"],
    ],
  },
  {
    title: "Navigation",
    shortcuts: [
      ["Alt+←", "Go back"],
      ["Alt+→", "Go forward"],
      ["Alt+↓", "Show today"],
      ["Alt+1", "Week view"],
      ["Alt+2", "Month view"],
    ],
  },
];

/** Colors and time format every view needs, read once from the settings. */
export function useCalendars() {
  const { calendars, calendarEvents, clock24 } = useOS((state) => state.settings);
  const hidden = new Set(calendars.filter((calendar) => calendar.hidden).map((calendar) => calendar.id));
  return {
    calendars,
    events: calendarEvents.filter((event) => !hidden.has(event.calendar ?? "personal")),
    colorOf: (event: CalendarEvent) =>
      calendars.find((calendar) => calendar.id === (event.calendar ?? "personal"))?.color ?? "var(--accent)",
    time: (minutes: number) => formatTime(Math.floor(minutes / 60) % 24, minutes % 60, clock24),
  };
}

export default function Calendar({ windowId }: AppProps) {
  const { events } = useCalendars();
  const view = useOS((state) => state.settings.calendarView);
  const { setSetting } = useOS.getState();
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [managing, setManaging] = useState(false);
  const [query, setQuery] = useState<string | null>(null);
  const all = () => useOS.getState().settings.calendarEvents;
  const save = (event: CalendarEvent) => {
    const saved = { ...event, id: event.id || Date.now() };
    setSetting("calendarEvents", [...all().filter((other) => other.id !== saved.id), saved]);
  };
  const remove = (event: CalendarEvent) => {
    const before = all();
    setSetting(
      "calendarEvents",
      before.filter((other) => other.id !== event.id),
    );
    toast(windowId, "Event deleted", { label: "Undo", run: () => setSetting("calendarEvents", before) });
  };
  /** Moves an occurrence dragged from `from` to `to`; a repeating event moves as a whole. */
  const move = (id: number, from: string, to: string) => {
    const event = all().find((other) => other.id === id);
    if (!event || from === to) return;
    const days = Math.round((dateOf(to).getTime() - dateOf(from).getTime()) / 86_400_000);
    save({ ...event, day: addDays(event.day, days), endDay: event.endDay && addDays(event.endDay, days) });
  };
  /** A new event at the next full hour of `on`, or for the times dragged over in the week view. */
  const add = (on: string, start?: number, end?: number) => {
    const hour = Math.min(new Date().getHours() + 1, 23) * 60;
    setEditing({ id: 0, day: on, title: "", start: start ?? hour, end: end ?? (start ?? hour) + 60 });
  };
  const shift = (step: number) => {
    if (view === "week") return setDay(addDays(day, 7 * step));
    const date = dateOf(day);
    setDay(dayKey(new Date(date.getFullYear(), date.getMonth() + step, 1)));
  };
  const today = () => setDay(dayKey(new Date()));

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (focusedWindow(useOS.getState())?.id !== windowId || editing || managing) return;
    const combo = `${event.ctrlKey ? "Ctrl+" : ""}${event.altKey ? "Alt+" : ""}${event.key.toLowerCase()}`;
    const run = {
      "Ctrl+n": () => add(day),
      "Ctrl+f": () => setQuery(query === null ? "" : null),
      escape: () => setQuery(null),
      "Alt+arrowleft": () => shift(-1),
      "Alt+arrowright": () => shift(1),
      "Alt+arrowdown": today,
      "Alt+1": () => setSetting("calendarView", "week"),
      "Alt+2": () => setSetting("calendarView", "month"),
    }[combo];
    if (!run) return;
    event.preventDefault();
    run();
  });
  useEffect(() => {
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const date = dateOf(day);
  const viewProps = { day, events, onOpen: setEditing, onAdd: add, onMove: move };
  return (
    <div className="relative flex h-full">
      <HeaderSlot windowId={windowId} side="sidebar">
        <HeaderButton label="Add Event" onClick={() => add(day)}>
          <Plus />
        </HeaderButton>
        <h2 className="pointer-events-none absolute inset-x-12 text-center text-sm font-bold">Calendar</h2>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="calendar"
        side="sidebar"
        shortcuts={SHORTCUTS}
        items={[{ label: "Manage Calendars…", action: () => setManaging(true) }]}
      />
      <HeaderSlot windowId={windowId}>
        <HeaderButton label={view === "week" ? "Previous Week" : "Previous Month"} onClick={() => shift(-1)}>
          <ChevronLeft />
        </HeaderButton>
        <HeaderButton label={view === "week" ? "Next Week" : "Next Month"} onClick={() => shift(1)}>
          <ChevronRight />
        </HeaderButton>
        <button className="btn btn-flat" onClick={today}>
          Today
        </button>
      </HeaderSlot>
      <ViewSwitcher
        windowId={windowId}
        value={view}
        onChange={(next) => setSetting("calendarView", next)}
        pages={[
          { id: "week", label: "Week", icon: <List /> },
          { id: "month", label: "Month", icon: <CalendarIcon /> },
        ]}
      />
      <HeaderSlot windowId={windowId} side="end">
        <HeaderButton label="Search" active={query !== null} onClick={() => setQuery(query === null ? "" : null)}>
          <Search />
        </HeaderButton>
      </HeaderSlot>

      <aside className="flex shrink-0 flex-col overflow-hidden bg-sidebar" style={{ width: SIDEBAR }}>
        <MiniMonth day={day} events={events} onPick={setDay} />
        <Agenda from={day} events={events} onOpen={setEditing} />
      </aside>
      <main className="flex min-w-0 flex-1 flex-col bg-view">
        {query !== null ? (
          <SearchView query={query} setQuery={setQuery} events={events} onOpen={setEditing} />
        ) : (
          <>
            <h2 className="px-4 py-2 text-2xl font-bold">
              {date.toLocaleDateString("en-US", { month: "long" })}{" "}
              <span className="font-normal text-fg-dim">{date.getFullYear()}</span>
            </h2>
            {view === "week" ? <WeekView {...viewProps} /> : <MonthView {...viewProps} onDay={setDay} />}
          </>
        )}
      </main>
      {editing && (
        <EventDialog
          initial={editing}
          onCancel={() => setEditing(null)}
          onSave={(event) => {
            save(event);
            setDay(event.day);
            setEditing(null);
          }}
          onDelete={() => {
            remove(editing);
            setEditing(null);
          }}
        />
      )}
      {managing && <CalendarsDialog onClose={() => setManaging(false)} />}
    </div>
  );
}

/** The sidebar's month: pick a day, and see which days have something on. */
function MiniMonth({ day, events, onPick }: { day: string; events: CalendarEvent[]; onPick: (day: string) => void }) {
  const chosen = dateOf(day);
  const today = dayKey(new Date());
  return (
    <div className="grid shrink-0 grid-cols-7 gap-y-0.5 p-3 text-center text-xs">
      {["S", "M", "T", "W", "T", "F", "S"].map((name, index) => (
        <b key={index} className="py-1 text-fg-dim">
          {name}
        </b>
      ))}
      {monthGrid(chosen).map((date) => {
        const key = dayKey(date);
        return (
          <button
            key={key}
            aria-label={date.toLocaleDateString("en-US", { dateStyle: "long" })}
            aria-current={key === today ? "date" : undefined}
            onClick={() => onPick(key)}
            className={`relative mx-auto grid size-7 place-items-center rounded-full ${key === today ? "bg-accent font-bold text-white" : "hover:bg-hover"} ${key === day ? "ring-2 ring-accent/60" : ""} ${date.getMonth() === chosen.getMonth() ? "" : "text-fg/35"}`}
          >
            {date.getDate()}
            {eventsOn(events, key).length > 0 && <i className="absolute bottom-0.5 size-1 rounded-full bg-current" />}
          </button>
        );
      })}
    </div>
  );
}

const dayTitle = (key: string) => {
  const today = dayKey(new Date());
  if (key === today) return "Today";
  if (key === addDays(today, 1)) return "Tomorrow";
  return dateOf(key).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
};

function EventRow({ event, day, onOpen }: { event: CalendarEvent; day: string; onOpen: (e: CalendarEvent) => void }) {
  const { colorOf, time } = useCalendars();
  return (
    <button
      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-hover"
      onClick={() => onOpen(event)}
    >
      <i className="h-8 w-1 shrink-0 rounded-full" style={{ background: colorOf(event) }} />
      <span className="min-w-0 flex-1">
        <span className="block truncate">{event.title}</span>
        {event.location && <span className="block truncate text-xs text-fg-dim">{event.location}</span>}
      </span>
      <span className="shrink-0 text-xs text-fg-dim">
        {isAllDay(event) || occurrenceStart(event, day) !== day ? "All day" : time(event.start!)}
      </span>
    </button>
  );
}

/** What is on in the days from `from`, skipping empty ones. */
function Agenda({
  from,
  events,
  onOpen,
}: {
  from: string;
  events: CalendarEvent[];
  onOpen: (e: CalendarEvent) => void;
}) {
  const days = Array.from({ length: AGENDA_DAYS }, (_, index) => addDays(from, index))
    .map((day) => ({ day, items: eventsOn(events, day) }))
    .filter(({ items }) => items.length);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto border-t border-line p-2">
      {!days.length && (
        <StatusPage
          compact
          icon={<CalendarIcon />}
          title="No Events"
          description="Nothing planned for the next month"
        />
      )}
      {days.map(({ day, items }) => (
        <section key={day} className="mb-2">
          <h3 className="px-2 py-1 text-xs font-bold text-fg-dim">{dayTitle(day)}</h3>
          {items.map((event) => (
            <EventRow key={event.id} event={event} day={day} onOpen={onOpen} />
          ))}
        </section>
      ))}
    </div>
  );
}

function SearchView({
  query,
  setQuery,
  events,
  onOpen,
}: {
  query: string;
  setQuery: (query: string | null) => void;
  events: CalendarEvent[];
  onOpen: (event: CalendarEvent) => void;
}): ReactNode {
  const needle = query.trim().toLowerCase();
  const found = needle
    ? events
        .filter((event) => `${event.title} ${event.location ?? ""} ${event.notes ?? ""}`.toLowerCase().includes(needle))
        .sort((a, b) => a.day.localeCompare(b.day))
    : [];
  return (
    <>
      <div className="border-b border-line p-2">
        <input
          autoFocus
          aria-label="Search events"
          placeholder="Search for events"
          className="field mx-auto block w-full max-w-md"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <div className="mx-auto min-h-0 w-full max-w-xl flex-1 overflow-y-auto p-3">
        {found.map((event) => (
          <section key={event.id}>
            <h3 className="px-2 pt-2 text-xs font-bold text-fg-dim">
              {dateOf(event.day).toLocaleDateString("en-US", { dateStyle: "full" })}
            </h3>
            <EventRow event={event} day={event.day} onOpen={onOpen} />
          </section>
        ))}
        {!found.length && (
          <StatusPage
            compact
            icon={<Search />}
            title={needle ? "No Results Found" : "Search for Events"}
            description={needle ? "Try a different search" : "By title, place or notes"}
          />
        )}
      </div>
    </>
  );
}
