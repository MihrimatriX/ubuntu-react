// Month view: six weeks of days with their events. A cell shows as many as fit and says how many are left; events can
// be dragged to another day.
import { useEffect, useRef, useState } from "react";
import { dayKey, monthGrid } from "../../lib/dates";
import { dateOf, eventsOn, isAllDay, occurrenceStart, type CalendarEvent } from "../../lib/events";
import { useOS } from "../../os/store";
import { useCalendars } from "./Calendar";

export type ViewProps = {
  day: string;
  events: CalendarEvent[];
  onOpen: (event: CalendarEvent) => void;
  onAdd: (day: string, start?: number, end?: number) => void;
  onMove: (id: number, from: string, to: string) => void;
};

export const DRAG_TYPE = "application/x-calendar-event";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const ROW = 22;
const HEAD = 30;

export function MonthView({ day, events, onOpen, onAdd, onMove, onDay }: ViewProps & { onDay: (day: string) => void }) {
  const { colorOf, time } = useCalendars();
  const grid = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(3);
  useEffect(() => {
    if (!grid.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setFits(Math.max(Math.floor((entry!.contentRect.height / 6 - HEAD) / ROW), 1)),
    );
    observer.observe(grid.current);
    return () => observer.disconnect();
  }, []);
  const month = dateOf(day).getMonth();
  const today = dayKey(new Date());
  return (
    <>
      <div className="grid shrink-0 grid-cols-7 border-b border-line text-xs font-bold text-fg-dim">
        {WEEKDAYS.map((name) => (
          <span key={name} className="px-2 py-1">
            {name}
          </span>
        ))}
      </div>
      <div ref={grid} className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6">
        {monthGrid(dateOf(day)).map((date) => {
          const key = dayKey(date);
          const items = eventsOn(events, key);
          const shown = items.length > fits ? items.slice(0, Math.max(fits - 1, 0)) : items;
          return (
            <div
              key={key}
              data-day={key}
              className={`flex min-h-0 min-w-0 flex-col gap-0.5 overflow-hidden border-b border-r border-line p-1 ${date.getMonth() === month ? "" : "bg-hover text-fg-dim"}`}
              onClick={(e) => e.target === e.currentTarget && onDay(key)}
              onDoubleClick={(e) => e.target === e.currentTarget && onAdd(key)}
              onDragOver={(e) => e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault()}
              onDrop={(e) => {
                const [id, from] = e.dataTransfer.getData(DRAG_TYPE).split(" ");
                if (id && from) onMove(Number(id), from, key);
              }}
            >
              <button
                aria-label={`Add event on ${date.toLocaleDateString("en-US", { month: "long", day: "numeric" })}`}
                className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${key === today ? "bg-accent font-bold text-white" : "hover:bg-hover"} ${key === day ? "ring-2 ring-accent/50" : ""}`}
                onClick={() => onAdd(key)}
              >
                {date.getDate()}
              </button>
              {shown.map((event) => {
                const filled = isAllDay(event) || !!event.endDay;
                return (
                  <button
                    key={event.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, `${event.id} ${key}`)}
                    onClick={() => onOpen(event)}
                    title={event.title}
                    className={`flex h-5 shrink-0 items-center gap-1.5 rounded px-1.5 text-left text-xs hover:brightness-110 ${filled ? "text-white" : "hover:bg-hover"}`}
                    style={filled ? { background: colorOf(event) } : undefined}
                  >
                    {!filled && <i className="size-2 shrink-0 rounded-full" style={{ background: colorOf(event) }} />}
                    <span className="truncate">{event.title}</span>
                    {!filled && occurrenceStart(event, key) === key && (
                      <span className="ml-auto shrink-0 text-fg-dim max-lg:hidden">{time(event.start!)}</span>
                    )}
                  </button>
                );
              })}
              {items.length > shown.length && (
                <button
                  className="shrink-0 rounded px-1.5 text-left text-xs text-fg-dim hover:bg-hover"
                  onClick={() => {
                    onDay(key);
                    useOS.getState().setSetting("calendarView", "week");
                  }}
                >
                  +{items.length - shown.length} more
                </button>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
