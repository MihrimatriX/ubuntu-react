import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { useOS, type Alarm } from "../src/os/store";
import {
  alarmDue,
  cityOf,
  formatCountdown,
  formatStopwatch,
  formatTime,
  offsetMinutes,
  relativeLabel,
  repeatLabel,
  ringing,
  stopwatch,
  timers,
  useRinging,
  useStopwatch,
  useTimers,
} from "../src/apps/clocks/model";

// 2026-06-15 10:00 UTC: Tokyo is 19:00 the same day, Los Angeles 03:00, Auckland 22:00.
const AT = Date.UTC(2026, 5, 15, 10, 0);

describe("world clocks", () => {
  test("offsets follow daylight saving time", () => {
    expect(offsetMinutes("Asia/Tokyo", AT)).toBe(540);
    expect(offsetMinutes("America/Los_Angeles", AT)).toBe(-420);
    expect(offsetMinutes("America/Los_Angeles", Date.UTC(2026, 0, 15))).toBe(-480);
    expect(offsetMinutes("Asia/Kolkata", AT)).toBe(330);
  });

  test("relative labels read like GNOME Clocks", () => {
    expect(relativeLabel("Asia/Tokyo", AT, "UTC")).toBe("Today • 9 hours later");
    expect(relativeLabel("Asia/Kolkata", AT, "UTC")).toBe("Today • 5 hours 30 minutes later");
    expect(relativeLabel("America/Los_Angeles", AT, "UTC")).toBe("Today • 7 hours earlier");
    expect(relativeLabel("Pacific/Kiritimati", AT, "UTC")).toBe("Tomorrow • 14 hours later");
    expect(relativeLabel("Pacific/Pago_Pago", Date.UTC(2026, 5, 15, 2), "UTC")).toBe("Yesterday • 11 hours earlier");
    expect(relativeLabel("Europe/London", Date.UTC(2026, 0, 15), "UTC")).toBe("Today • Current timezone");
  });

  test("city names come from the zone id", () => {
    expect(cityOf("America/Argentina/Buenos_Aires")).toBe("Buenos Aires");
  });
});

describe("alarms", () => {
  const alarm: Alarm = { id: 1, hour: 7, minute: 30, name: "", days: [], enabled: true };
  const monday = new Date(2026, 5, 15, 7, 30, 20);

  test("repeat summaries", () => {
    expect(repeatLabel([])).toBe("Once");
    expect(repeatLabel([5, 1, 2, 3, 4])).toBe("Weekdays");
    expect(repeatLabel([6, 0])).toBe("Weekends");
    expect(repeatLabel([0, 1, 2, 3, 4, 5, 6])).toBe("Every Day");
    expect(repeatLabel([1, 3])).toBe("Mon, Wed");
  });

  test("ring at their minute, on their days, only when enabled", () => {
    expect(alarmDue(alarm, monday)).toBe(true);
    expect(alarmDue({ ...alarm, minute: 31 }, monday)).toBe(false);
    expect(alarmDue({ ...alarm, enabled: false }, monday)).toBe(false);
    expect(alarmDue({ ...alarm, days: [1] }, monday)).toBe(true);
    expect(alarmDue({ ...alarm, days: [0, 6] }, monday)).toBe(false);
  });

  test("12- and 24-hour times", () => {
    expect(formatTime(0, 5, false)).toBe("12:05 AM");
    expect(formatTime(13, 0, false)).toBe("1:00 PM");
    expect(formatTime(7, 3, true)).toBe("07:03");
  });
});

describe("stopwatch and timers", () => {
  beforeEach(() => {
    useTimers.setState({ timers: [] });
    useStopwatch.setState({ startedAt: 0, elapsed: 0, running: false, laps: [] });
  });

  test("formats", () => {
    expect(formatStopwatch(65_432)).toBe("01:05.4");
    expect(formatStopwatch(3_723_400)).toBe("1:02:03.4");
    expect(formatCountdown(300_000)).toBe("00:05:00");
    expect(formatCountdown(299_001)).toBe("00:05:00");
    expect(formatCountdown(298_999)).toBe("00:04:59");
  });

  test("timers pause, resume and reset", () => {
    timers.add(60_000, "Tea");
    const [timer] = useTimers.getState().timers;
    expect(timer!.endsAt).toBeGreaterThan(Date.now());
    timers.toggle(timer!.id);
    const paused = useTimers.getState().timers[0]!;
    expect(paused.endsAt).toBeNull();
    expect(paused.left).toBeLessThanOrEqual(60_000);
    timers.toggle(timer!.id);
    expect(useTimers.getState().timers[0]!.endsAt).not.toBeNull();
    timers.reset(timer!.id);
    expect(useTimers.getState().timers[0]).toMatchObject({ endsAt: null, left: 60_000, name: "Tea" });
    timers.remove(timer!.id);
    expect(useTimers.getState().timers).toEqual([]);
  });

  test("stopwatch laps while running and clears while paused", () => {
    stopwatch.toggle();
    expect(useStopwatch.getState().running).toBe(true);
    stopwatch.lapOrClear();
    expect(useStopwatch.getState().laps).toHaveLength(1);
    stopwatch.toggle();
    expect(useStopwatch.getState().running).toBe(false);
    stopwatch.lapOrClear();
    expect(useStopwatch.getState()).toMatchObject({ elapsed: 0, laps: [] });
  });
});

describe("a ringing alarm", () => {
  const alarm: Alarm = { id: 1, hour: 7, minute: 30, name: "Tea", days: [], enabled: true, snooze: 15 };
  const saved = () => useOS.getState().settings.clocksAlarms[0]!;
  beforeEach(() => {
    useOS.getState().resetSystem();
    useOS.getState().setSetting("clocksAlarms", [alarm]);
  });
  // The store is shared with the other test files.
  afterEach(() => useOS.getState().resetSystem());

  test("a one-off alarm switches itself off; its notification stays until it is answered", () => {
    ringing.start(alarm);
    expect(useRinging.getState().alarm?.name).toBe("Tea");
    expect(saved().enabled).toBe(false);
    expect(useOS.getState().notes[0]).toMatchObject({ title: "Tea", urgent: true });
    ringing.stop();
    expect(useRinging.getState().alarm).toBeNull();
    expect(useOS.getState().notes).toEqual([]);
    expect(saved().snoozedUntil).toBeUndefined();
  });

  test("Snooze in the notification rings again after the alarm's own delay", () => {
    ringing.start(alarm);
    const before = Date.now();
    useOS
      .getState()
      .notes[0]!.actions!.find(({ label }) => label === "Snooze")!
      .run();
    expect(useRinging.getState().alarm).toBeNull();
    expect(saved().snoozedUntil! - before).toBeGreaterThanOrEqual(15 * 60_000);
    expect(saved().snoozedUntil! - before).toBeLessThan(15 * 60_000 + 1000);
  });

  test("Do Not Disturb does not hide it", () => {
    useOS.getState().setSetting("dnd", true);
    ringing.start(alarm);
    expect(useOS.getState().toasts).toHaveLength(1);
    ringing.stop();
  });
});
