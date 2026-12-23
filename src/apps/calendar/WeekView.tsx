// Week view: seven day columns over 24 hours, all-day events on top, a line at the current time. Overlapping events
// share the column; dragging over empty hours adds an event of that length (a click adds one hour).
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { dayKey } from "../../lib/dates";
import { addDays, columnsOf, dateOf, eventsOn, isAllDay, occurrenceStart, type CalendarEvent } from "../../lib/events";
import { useMinute } from "../../shell/TopBar";
import { useCalendars } from "./Calendar";
import { DRAG_TYPE, type ViewProps } from "./MonthView";

const HOUR = 48;
const STEP = 30;
const DAY = 24 * 60;

export function WeekView({ day, events, onOpen, onAdd, onMove }: ViewProps) {
  const { colorOf, time } = useCalendars();
  const now = useMinute();
  const scroller = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<{ day: string; from: number; to: number } | null>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = Math.max(new Date().getHours() - 3, 0) * HOUR;
  }, []);
  const start = addDays(day, -dateOf(day).getDay());
  const days = Array.from({ length: 7 }, (_, index) => addDays(start, index));
  const today = dayKey(now);
  /** Events with a time that begin and end on this day go in the grid; everything else goes on top. */
  const timed = (event: CalendarEvent, key: string) =>
    !isAllDay(event) && !event.endDay && occurrenceStart(event, key) === key;
  const dropOn = (key: string) => ({
    onDragOver: (e: React.DragEvent) => e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault(),
    onDrop: (e: React.DragEvent) => {
      const [id, from] = e.dataTransfer.getData(DRAG_TYPE).split(" ");
      if (id && from) onMove(Number(id), from, key);
    },
  });

  function startDraft(event: PointerEvent<HTMLDivElement>, key: string) {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    const el = event.currentTarget;
    const at = (e: { clientY: number }) => {
      const minutes = ((e.clientY - el.getBoundingClientRect().top) / HOUR) * 60;
      return Math.min(Math.max(Math.floor(minutes / STEP) * STEP, 0), DAY - STEP);
    };
    const from = at(event);
    let range = { day: key, from, to: from + 60 };
    setDraft(range);
    el.setPointerCapture(event.pointerId);
    el.onpointermove = (e) => {
      const to = at(e);
      range = to >= from ? { day: key, from, to: to + STEP } : { day: key, from: to, to: from + STEP };
      setDraft(range);
    };
    el.onpointerup = el.onpointercancel = (e) => {
      el.onpointermove = el.onpointerup = el.onpointercancel = null;
      setDraft(null);
      if (e.type === "pointerup") onAdd(range.day, range.from, Math.min(range.to, DAY - 1));
    };
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="grid shrink-0 grid-cols-[52px_repeat(7,minmax(0,1fr))] border-b border-line pr-[var(--scrollbar,0px)]">
        <span />
        {days.map((key) => (
          <div key={key} className="border-l border-line px-1 pb-1" {...dropOn(key)}>
            <div className={`py-1 text-center ${key === today ? "font-bold text-accent" : "text-fg-dim"}`}>
              {dateOf(key).toLocaleDateString("en-US", { weekday: "short" })}{" "}
              <b className="text-base">{Number(key.slice(8))}</b>
            </div>
            <div className="flex max-h-24 flex-col gap-0.5 overflow-y-auto">
              {eventsOn(events, key)
                .filter((event) => !timed(event, key))
                .map((event) => (
                  <button
                    key={event.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, `${event.id} ${key}`)}
                    className="shrink-0 truncate rounded px-1.5 py-0.5 text-left text-white hover:brightness-110"
                    style={{ background: colorOf(event) }}
                    onClick={() => onOpen(event)}
                  >
                    {event.title}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
        <div className="relative grid grid-cols-[52px_repeat(7,minmax(0,1fr))]" style={{ height: 24 * HOUR }}>
          <div className="relative text-fg-dim">
            {Array.from({ length: 23 }, (_, index) => (
              <span
                key={index}
                className="absolute right-2 -translate-y-1/2 whitespace-nowrap"
                style={{ top: (index + 1) * HOUR }}
              >
                {time((index + 1) * 60)}
              </span>
            ))}
          </div>
          {days.map((key) => {
            const items = eventsOn(events, key).filter((event) => timed(event, key));
            const columns = columnsOf(items);
            return (
              <div
                key={key}
                data-day={key}
                className="relative border-l border-line"
                style={{
                  backgroundImage: "linear-gradient(var(--line) 1px, transparent 1px)",
                  backgroundSize: `100% ${HOUR}px`,
                }}
                onPointerDown={(e) => startDraft(e, key)}
                {...dropOn(key)}
              >
                {items.map((event) => {
                  const { column, of } = columns.get(event.id)!;
                  const minutes = Math.max((event.end ?? event.start! + 60) - event.start!, 20);
                  return (
                    <button
                      key={event.id}
                      draggable
                      onDragStart={(e) => e.dataTransfer.setData(DRAG_TYPE, `${event.id} ${key}`)}
                      onClick={() => onOpen(event)}
                      title={event.title}
                      className="absolute flex flex-col overflow-hidden rounded border border-view px-1.5 py-0.5 text-left leading-tight text-white hover:brightness-110"
                      style={{
                        background: colorOf(event),
                        top: (event.start! / 60) * HOUR,
                        height: (minutes / 60) * HOUR,
                        left: `${(column / of) * 100}%`,
                        width: `${100 / of}%`,
                      }}
                    >
                      <b className="truncate">{event.title}</b>
                      {minutes >= 45 && <span className="truncate opacity-85">{time(event.start!)}</span>}
                      {minutes >= 75 && event.location && <span className="truncate opacity-85">{event.location}</span>}
                    </button>
                  );
                })}
                {draft?.day === key && (
                  <div
                    className="pointer-events-none absolute inset-x-0 rounded bg-accent/40 px-1.5 py-0.5"
                    style={{ top: (draft.from / 60) * HOUR, height: ((draft.to - draft.from) / 60) * HOUR }}
                  >
                    {time(draft.from)} – {time(draft.to)}
                  </div>
                )}
                {key === today && (
                  <div
                    className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-accent"
                    style={{ top: ((now.getHours() * 60 + now.getMinutes()) / 60) * HOUR }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
