// Date menu: notification list + Do Not Disturb on the left, month calendar (with month paging) on the right. Picking a
// day lists its events, as GNOME Shell does.
import { Fragment, useState } from "react";
import { BellOff, ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from "../os/symbolic";
import { dayKey, isoWeek, monthGrid } from "../lib/dates";
import { eventsOn, isAllDay } from "../lib/events";
import { useNowPlaying } from "../os/media";
import { useOS } from "../os/store";
import { cityOf, formatTime } from "../apps/clocks/model";
import { Switch } from "./chrome";
import { NoteCard } from "./Notifications";

export function CalendarPopover({ onClose }: { onClose: () => void }) {
  const clock24 = useOS((state) => state.settings.clock24);
  // GNOME Shell lists the clocks saved in GNOME Clocks, minus the one for the zone you are in.
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const worldClocks = useOS((state) => state.settings.clocksWorld).filter((zone) => zone !== localZone);
  const notes = useOS((state) => state.notes);
  const dnd = useOS((state) => state.settings.dnd);
  const { calendarEvents, calendars, weekNumbers } = useOS((state) => state.settings);
  const hidden = calendars.filter((calendar) => calendar.hidden).map((calendar) => calendar.id);
  const events = calendarEvents.filter((event) => !hidden.includes(event.calendar ?? "personal"));
  const colorOf = (id = "personal") => calendars.find((calendar) => calendar.id === id)?.color;
  const os = useOS.getState();
  const today = new Date();
  const [picked, setPicked] = useState(today);
  const planned = eventsOn(events, dayKey(picked));
  const pickedToday = dayKey(picked) === dayKey(today);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const shift = (delta: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + delta, 1));

  return (
    <div className="anim-drop absolute left-1/2 top-10 flex w-[720px] max-w-[95vw] -translate-x-1/2 gap-3 rounded-[14px] border border-line bg-shell p-3 font-normal text-fg shadow-2xl">
      <section className="flex min-h-80 flex-1 flex-col">
        <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-1">
          <MediaCard onOpen={onClose} />
          {notes.length === 0 ? (
            <div className="m-auto flex flex-col items-center gap-2 text-fg-dim">
              <BellOff className="size-12" />
              No Notifications
            </div>
          ) : (
            notes.map((note) => (
              <NoteCard key={note.id} note={note} onClose={() => useOS.getState().removeNote(note.id)} />
            ))
          )}
        </div>
        <div className="flex items-center justify-between pt-2">
          <span className="flex items-center gap-3 text-sm">
            Do Not Disturb
            <Switch label="Do Not Disturb" checked={dnd} onChange={(value) => os.setSetting("dnd", value)} />
          </span>
          <button
            className="rounded-lg bg-hover px-3 py-1.5 text-sm hover:bg-fg/15 disabled:opacity-40"
            disabled={!notes.length}
            onClick={os.clearNotes}
          >
            Clear
          </button>
        </div>
      </section>
      <section className="w-72 p-3">
        <button
          className="mb-3 w-full rounded-lg px-2 py-1 text-left hover:bg-hover"
          title="Back to today"
          onClick={() => {
            setPicked(today);
            setMonth(new Date(today.getFullYear(), today.getMonth(), 1));
          }}
        >
          <span className="block text-sm text-fg-dim">{today.toLocaleDateString("en-US", { weekday: "long" })}</span>
          <b className="block text-lg">
            {today.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })}
          </b>
        </button>
        <div className="mb-2 flex items-center justify-between">
          <button aria-label="Previous month" className="rounded-full p-1 hover:bg-hover" onClick={() => shift(-1)}>
            <ChevronLeft className="size-4" />
          </button>
          <b className="text-sm">{month.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</b>
          <button aria-label="Next month" className="rounded-full p-1 hover:bg-hover" onClick={() => shift(1)}>
            <ChevronRight className="size-4" />
          </button>
        </div>
        <div className={`grid ${weekNumbers ? "grid-cols-8" : "grid-cols-7"} gap-y-1 text-center text-xs`}>
          {weekNumbers && <span />}
          {["S", "M", "T", "W", "T", "F", "S"].map((day, index) => (
            <b key={index} className="py-1 text-fg-dim">
              {day}
            </b>
          ))}
          {monthGrid(month).map((date, index, grid) => {
            const isToday = date.toDateString() === today.toDateString();
            const outside = date.getMonth() !== month.getMonth();
            const chosen = dayKey(date) === dayKey(picked) && !pickedToday;
            return (
              <Fragment key={date.toISOString()}>
                {weekNumbers && index % 7 === 0 && (
                  <span className="m-auto rounded bg-hover px-1.5 text-[10px] text-fg-dim">
                    {/* The row starts on Sunday, which ISO counts to the week before: take its Thursday. */}
                    {isoWeek(grid[index + 4]!)}
                  </span>
                )}
                <button
                  onClick={() => setPicked(date)}
                  aria-label={date.toLocaleDateString("en-US", { dateStyle: "long" })}
                  aria-pressed={dayKey(date) === dayKey(picked)}
                  className={`relative mx-auto grid size-8 place-items-center rounded-full ${isToday ? "bg-accent font-bold text-white" : chosen ? "bg-fg/15 font-bold" : "hover:bg-hover"} ${outside ? "text-fg/30" : ""}`}
                >
                  {date.getDate()}
                  {eventsOn(events, dayKey(date)).length > 0 && (
                    <i className="absolute bottom-1 size-1 rounded-full bg-current" />
                  )}
                </button>
              </Fragment>
            );
          })}
        </div>
        <div className="mt-3 rounded-xl bg-card p-3 text-sm shadow-sm ring-1 ring-line/50">
          <b className="mb-1 block">
            {pickedToday
              ? "Today"
              : picked.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          </b>
          {planned.map((event) => (
            <span key={event.id} className="flex items-center gap-2 py-0.5">
              <i className="h-4 w-1 shrink-0 rounded-full" style={{ background: colorOf(event.calendar) }} />
              <span className="flex-1 truncate">{event.title}</span>
              <span className="text-xs text-fg-dim">
                {isAllDay(event) ? "All Day" : formatTime(Math.floor(event.start! / 60), event.start! % 60, clock24)}
              </span>
            </span>
          ))}
          {!planned.length && <span className="text-fg-dim">No Events</span>}
        </div>
        <button
          className="mt-3 w-full rounded-xl bg-card p-3 shadow-sm ring-1 ring-line/50 text-left text-sm hover:bg-hover"
          onClick={() => {
            onClose();
            os.openApp("clocks");
          }}
        >
          <b className="mb-1 block">World Clocks</b>
          {!worldClocks.length && <span className="text-fg-dim">Add world clocks…</span>}
          {worldClocks.slice(0, 3).map((zone) => (
            <span key={zone} className="flex justify-between text-fg-dim">
              {cityOf(zone)}
              <span>
                {new Date().toLocaleTimeString("en-US", {
                  timeZone: zone,
                  hour: "2-digit",
                  minute: "2-digit",
                  hour12: !clock24,
                })}
              </span>
            </span>
          ))}
        </button>
      </section>
    </div>
  );
}

/** The controls of the player that is running, above the notifications. */
function MediaCard({ onOpen }: { onOpen: () => void }) {
  const current = useNowPlaying((state) => state.current);
  if (!current) return null;
  const button = "grid size-8 place-items-center rounded-full hover:bg-hover disabled:opacity-40";
  return (
    <section
      aria-label="Media"
      className="flex items-center gap-3 rounded-xl bg-card p-3 shadow-sm ring-1 ring-line/50"
    >
      <button
        className="flex min-w-0 flex-1 items-center gap-3 text-left text-sm"
        onClick={() => {
          onOpen();
          useOS.getState().openApp(current.appId);
        }}
      >
        <img src={current.icon} alt="" className="size-10" />
        <span className="min-w-0">
          <b className="block truncate">{current.title}</b>
          <span className="block truncate text-fg-dim">{current.artist}</span>
        </span>
      </button>
      <button aria-label="Previous" className={button} disabled={!current.previous} onClick={current.previous}>
        <SkipBack />
      </button>
      <button aria-label={current.playing ? "Pause" : "Play"} className={button} onClick={current.toggle}>
        {current.playing ? <Pause /> : <Play />}
      </button>
      <button aria-label="Next" className={button} disabled={!current.next} onClick={current.next}>
        <SkipForward />
      </button>
    </section>
  );
}
