// Calendar arithmetic in local time, shared by the top bar's calendar and the Calendar app.

/** 6×7 grid of dates for the month containing `month`, weeks starting on Sunday. */
export function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  return Array.from(
    { length: 42 },
    (_, index) => new Date(first.getFullYear(), first.getMonth(), index - first.getDay() + 1),
  );
}

/** ISO 8601 week number: weeks start on Monday and week 1 has the year's first Thursday. */
export function isoWeek(date: Date): number {
  const thursday = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 4 - (date.getDay() || 7));
  const newYear = new Date(thursday.getFullYear(), 0, 1);
  return Math.floor(Math.round((thursday.getTime() - newYear.getTime()) / 86_400_000) / 7) + 1;
}

/** "YYYY-MM-DD" of a date in local time (toISOString would shift it to UTC). */
export const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
