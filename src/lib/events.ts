// Calendar events: what one looks like, which days a repeating one falls on, and how the ones sharing a day are laid
// out side by side. Pure, so the Calendar app, the top bar's calendar and the reminder watcher agree.
import { dayKey } from "./dates";

export type Repeat = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

/** Times are minutes after midnight; an event without them lasts all day. `endDay` is set when it spans days. */
export type CalendarEvent = {
  id: number;
  day: string;
  title: string;
  endDay?: string;
  start?: number;
  end?: number;
  calendar?: string;
  location?: string;
  notes?: string;
  repeat?: Repeat;
  /** Last day a repeating event happens. */
  until?: string;
  /** Minutes before the start to be reminded; undefined for no reminder. */
  reminder?: number;
};

export type CalendarInfo = { id: string; name: string; color: string; hidden?: boolean };

export const DEFAULT_CALENDARS: CalendarInfo[] = [
  { id: "personal", name: "Personal", color: "#3584e4" },
  { id: "work", name: "Work", color: "#e5a50a" },
  { id: "birthdays", name: "Birthdays", color: "#9141ac" },
];

export const REPEATS: Record<Repeat, string> = {
  none: "No Repeat",
  daily: "Daily",
  weekdays: "Monday – Friday",
  weekly: "Weekly",
  monthly: "Monthly",
  yearly: "Yearly",
};

export const dateOf = (day: string) => new Date(`${day}T00:00`);
export const addDays = (day: string, count: number) => {
  const date = dateOf(day);
  date.setDate(date.getDate() + count);
  return dayKey(date);
};
const daysBetween = (from: string, to: string) =>
  Math.round((Date.UTC(...ymd(to)) - Date.UTC(...ymd(from))) / 86_400_000);
const ymd = (day: string): [number, number, number] => {
  const [y, m, d] = day.split("-").map(Number);
  return [y!, m! - 1, d!];
};

function startsOn(event: CalendarEvent, day: string): boolean {
  if (day < event.day || (event.until && day > event.until)) return false;
  if (day === event.day) return true;
  const weekday = dateOf(day).getDay();
  switch (event.repeat) {
    case "daily":
      return true;
    case "weekdays":
      return weekday > 0 && weekday < 6;
    case "weekly":
      return weekday === dateOf(event.day).getDay();
    case "monthly":
      return day.slice(8) === event.day.slice(8);
    case "yearly":
      return day.slice(5) === event.day.slice(5);
    default:
      return false;
  }
}

/** The day the occurrence covering `day` started on, or null when the event does not touch that day. */
export function occurrenceStart(event: CalendarEvent, day: string): string | null {
  const length = event.endDay ? Math.max(0, daysBetween(event.day, event.endDay)) : 0;
  for (let back = 0; back <= length; back++) {
    const start = addDays(day, -back);
    if (startsOn(event, start)) return start;
  }
  return null;
}

/** A day's events: all-day ones first, then by start time. */
export const eventsOn = (events: CalendarEvent[], day: string) =>
  events
    .filter((event) => occurrenceStart(event, day) !== null)
    .sort((a, b) => (a.start ?? -1) - (b.start ?? -1) || a.title.localeCompare(b.title));

export const isAllDay = (event: CalendarEvent) => event.start === undefined;

/** Places timed events that overlap into columns: event id → its column and how many share the space. */
export function columnsOf(events: CalendarEvent[]): Map<number, { column: number; of: number }> {
  const placed = new Map<number, { column: number; of: number }>();
  let cluster: CalendarEvent[] = [];
  let ends: number[] = [];
  const close = () => {
    for (const event of cluster) placed.get(event.id)!.of = ends.length;
    cluster = [];
    ends = [];
  };
  for (const event of events.filter((item) => !isAllDay(item)).sort((a, b) => a.start! - b.start!)) {
    if (cluster.length && ends.every((end) => end <= event.start!)) close();
    const free = ends.findIndex((end) => end <= event.start!);
    const column = free === -1 ? ends.length : free;
    ends[column] = event.end ?? event.start! + 60;
    placed.set(event.id, { column, of: 1 });
    cluster.push(event);
  }
  close();
  return placed;
}

/** Events whose reminder time falls in (from, to], with the start of the occurrence they announce. */
export function dueReminders(events: CalendarEvent[], from: number, to: number) {
  const due: { event: CalendarEvent; at: Date }[] = [];
  for (const event of events) {
    if (event.reminder === undefined) continue;
    const first = dayKey(new Date(from + event.reminder * 60_000));
    const last = dayKey(new Date(to + event.reminder * 60_000));
    for (const day of new Set([first, last])) {
      if (!startsOn(event, day)) continue;
      const at = dateOf(day);
      at.setMinutes(event.start ?? 0);
      const rings = at.getTime() - event.reminder * 60_000;
      if (rings > from && rings <= to) due.push({ event, at });
    }
  }
  return due;
}
