import { expect, test } from "bun:test";
import { isoWeek } from "../src/lib/dates";
import { columnsOf, dueReminders, eventsOn, occurrenceStart, type CalendarEvent } from "../src/lib/events";

const event = (patch: Partial<CalendarEvent>): CalendarEvent => ({
  id: 1,
  day: "2024-04-25",
  title: "Noble",
  ...patch,
});

test("repeats fall on the right days and stop at their last one", () => {
  const on = (patch: Partial<CalendarEvent>, day: string) => occurrenceStart(event(patch), day) !== null;
  expect(on({}, "2024-04-25")).toBe(true);
  expect(on({}, "2024-05-02")).toBe(false);
  expect(on({ repeat: "weekly" }, "2024-05-02")).toBe(true);
  expect(on({ repeat: "weekly" }, "2024-04-18")).toBe(false); // before it began
  expect(on({ repeat: "weekly", until: "2024-04-30" }, "2024-05-02")).toBe(false);
  expect(on({ repeat: "weekdays" }, "2024-04-27")).toBe(false); // a Saturday
  expect(on({ repeat: "monthly" }, "2024-05-25")).toBe(true);
  expect(on({ repeat: "yearly" }, "2025-04-25")).toBe(true);
});

test("an event over several days covers each of them, also across a clock change", () => {
  const trip = event({ day: "2024-03-30", endDay: "2024-04-01" });
  expect(
    ["2024-03-29", "2024-03-30", "2024-03-31", "2024-04-01", "2024-04-02"].map((day) => occurrenceStart(trip, day)),
  ).toEqual([null, "2024-03-30", "2024-03-30", "2024-03-30", null]);
});

test("a day lists all-day events first, then by start", () => {
  const list = [
    event({ id: 1, start: 600, title: "b" }),
    event({ id: 2, start: 540, title: "c" }),
    event({ id: 3, title: "a" }),
  ];
  expect(eventsOn(list, "2024-04-25").map((item) => item.title)).toEqual(["a", "c", "b"]);
});

test("overlapping events share the width; separate ones take all of it", () => {
  const columns = columnsOf([
    event({ id: 1, start: 540, end: 660 }),
    event({ id: 2, start: 600, end: 720 }),
    event({ id: 3, start: 660, end: 700 }),
    event({ id: 4, start: 800, end: 860 }),
  ]);
  expect([1, 2, 3, 4].map((id) => columns.get(id))).toEqual([
    { column: 0, of: 2 },
    { column: 1, of: 2 },
    { column: 0, of: 2 },
    { column: 0, of: 1 },
  ]);
});

test("reminders ring once, in the interval that contains them", () => {
  const meeting = event({ start: 9 * 60, reminder: 10 });
  const at = new Date("2024-04-25T08:50").getTime();
  expect(dueReminders([meeting], at - 1000, at)).toHaveLength(1);
  expect(dueReminders([meeting], at, at + 1000)).toHaveLength(0);
  expect(dueReminders([event({ start: 540 })], at - 1000, at)).toHaveLength(0);
});

test("isoWeek follows ISO 8601 around New Year", () => {
  expect([new Date(2024, 0, 1), new Date(2023, 0, 1), new Date(2026, 11, 31)].map(isoWeek)).toEqual([1, 52, 53]);
});
