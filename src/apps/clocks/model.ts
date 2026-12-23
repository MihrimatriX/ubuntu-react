// GNOME Clocks' data, independent of the window: world-clock helpers, running timers (a small store, so they
// keep counting after the window closes, like Clocks running in the background), the ringing alarm, and the watcher
// that sets off alarms and finished timers. The desktop mounts useClockWatcher() once.
import { useEffect } from "react";
import { create } from "zustand";
import { ICONS } from "../../os/icons";
import { chime, ring } from "../../os/sound";
import { notify, useOS, type Alarm } from "../../os/store";

export const cityOf = (zone: string) => zone.split("/").pop()!.replace(/_/g, " ");
export const regionOf = (zone: string) => zone.split("/")[0]!.replace(/_/g, " ");

/** ICU (and so Chromium) still lists some zones under their old names; GNOME shows the current ones. */
const RENAMED: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Godthab": "America/Nuuk",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Pacific/Truk": "Pacific/Chuuk",
  "Pacific/Ponape": "Pacific/Pohnpei",
};

/** Every IANA zone the browser knows, for the "Add a New World Clock" search. */
export const allZones = (): string[] =>
  ((Intl as typeof Intl & { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? []).map(
    (zone) => RENAMED[zone] ?? zone,
  );

/** Minutes east of UTC for `zone` at `at`. */
export function offsetMinutes(zone: string, at: number): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)]),
  );
  const asUtc = Date.UTC(parts.year!, parts.month! - 1, parts.day!, parts.hour!, parts.minute!);
  return Math.round((asUtc - (at - (at % 60_000))) / 60_000);
}

/** "Today • 3 hours later", "Tomorrow • 9 hours later", "Yesterday • 30 minutes earlier"… as GNOME Clocks says. */
export function relativeLabel(zone: string, at: number, localZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const diff = offsetMinutes(zone, at) - offsetMinutes(localZone, at);
  const day = (z: string) => new Intl.DateTimeFormat("en-CA", { timeZone: z, dateStyle: "short" }).format(at);
  const dayDiff = Math.round((Date.parse(day(zone)) - Date.parse(day(localZone))) / 86_400_000);
  const dayLabel = dayDiff === 0 ? "Today" : dayDiff > 0 ? "Tomorrow" : "Yesterday";
  if (diff === 0) return `${dayLabel} • Current timezone`;
  const hours = Math.floor(Math.abs(diff) / 60);
  const minutes = Math.abs(diff) % 60;
  const amount = [hours && `${hours} hour${hours > 1 ? "s" : ""}`, minutes && `${minutes} minutes`]
    .filter(Boolean)
    .join(" ");
  return `${dayLabel} • ${amount} ${diff > 0 ? "later" : "earlier"}`;
}

/** Daytime is 06:00–18:59 in that zone (GNOME Clocks switches the row's sun/moon at roughly those hours). */
export const isDaytime = (zone: string, at: number) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(at),
  );
  return hour >= 6 && hour < 19;
};

export const DAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const DAY_NAMES = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"];

/** GNOME Clocks' repeat summary for an alarm. */
export function repeatLabel(days: number[]): string {
  const sorted = [...days].sort();
  if (!sorted.length) return "Once";
  if (sorted.length === 7) return "Every Day";
  if (sorted.join() === "1,2,3,4,5") return "Weekdays";
  if (sorted.join() === "0,6") return "Weekends";
  return sorted.map((day) => DAY_NAMES[day]!.slice(0, 3)).join(", ");
}

/** Whether `alarm` should ring at the minute starting at `at` (local time). */
export function alarmDue(alarm: Alarm, at: Date): boolean {
  return (
    alarm.enabled &&
    alarm.hour === at.getHours() &&
    alarm.minute === at.getMinutes() &&
    (!alarm.days.length || alarm.days.includes(at.getDay()))
  );
}

/** The choices for how long an alarm rings and how long Snooze waits, in minutes. */
export const DURATIONS = [1, 5, 10, 15, 20, 30];
export const RING_MINUTES = 5;
export const SNOOZE_MINUTES = 10;
const MINUTE = 60_000;

const patchAlarm = (id: number, patch: Partial<Alarm>) => {
  const { settings, setSetting } = useOS.getState();
  setSetting(
    "clocksAlarms",
    settings.clocksAlarms.map((alarm) => (alarm.id === id ? { ...alarm, ...patch } : alarm)),
  );
};

/** The alarm that is ringing now: Clocks shows it instead of its pages, and a notification offers the same buttons. */
export const useRinging = create<{ alarm: Alarm | null }>(() => ({ alarm: null }));
let silence: (() => void) | undefined;

export const ringing = {
  start(alarm: Alarm) {
    ringing.stop();
    const { clock24 } = useOS.getState().settings;
    // One-off alarms switch themselves off once they have rung, as in GNOME Clocks.
    patchAlarm(alarm.id, { snoozedUntil: undefined, enabled: alarm.days.length > 0 });
    const note = notify({
      title: alarm.name || "Alarm",
      body: formatTime(alarm.hour, alarm.minute, clock24),
      icon: ICONS.clocks,
      urgent: true,
      actions: [
        { label: "Snooze", run: () => ringing.snooze() },
        { label: "Stop", run: () => ringing.stop() },
      ],
    });
    const stopSound = ring();
    const giveUp = setTimeout(() => ringing.stop(), (alarm.ring ?? RING_MINUTES) * MINUTE);
    silence = () => {
      stopSound();
      clearTimeout(giveUp);
      useOS.getState().removeNote(note);
    };
    useRinging.setState({ alarm });
  },
  stop() {
    silence?.();
    silence = undefined;
    useRinging.setState({ alarm: null });
  },
  snooze() {
    const { alarm } = useRinging.getState();
    ringing.stop();
    if (alarm) patchAlarm(alarm.id, { snoozedUntil: Date.now() + (alarm.snooze ?? SNOOZE_MINUTES) * MINUTE });
  },
};

export type RunningTimer = { id: number; total: number; endsAt: number | null; left: number; name: string };

export const useTimers = create<{ timers: RunningTimer[] }>(() => ({ timers: [] }));
let nextTimer = 1;

export const timers = {
  add(total: number, name = "") {
    useTimers.setState(({ timers }) => ({
      timers: [...timers, { id: nextTimer++, total, endsAt: Date.now() + total, left: total, name }],
    }));
  },
  toggle(id: number) {
    useTimers.setState(({ timers }) => ({
      timers: timers.map((timer) =>
        timer.id !== id
          ? timer
          : timer.endsAt
            ? { ...timer, endsAt: null, left: Math.max(timer.endsAt - Date.now(), 0) }
            : { ...timer, endsAt: Date.now() + timer.left },
      ),
    }));
  },
  reset(id: number) {
    useTimers.setState(({ timers }) => ({
      timers: timers.map((timer) => (timer.id === id ? { ...timer, endsAt: null, left: timer.total } : timer)),
    }));
  },
  remove(id: number) {
    useTimers.setState(({ timers }) => ({ timers: timers.filter((timer) => timer.id !== id) }));
  },
};

export const formatTime = (hour: number, minute: number, clock24: boolean) =>
  clock24
    ? `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`
    : `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;

/** Rings alarms (once per minute) and finished timers. Mounted once by the desktop. */
export function useClockWatcher() {
  useEffect(() => {
    let lastMinute = -1;
    const tick = () => {
      const now = new Date();
      const alarms = useOS.getState().settings.clocksAlarms;
      const minute = Math.floor(now.getTime() / 60_000);
      if (minute !== lastMinute) {
        lastMinute = minute;
        for (const alarm of alarms.filter((candidate) => alarmDue(candidate, now))) ringing.start(alarm);
      }
      for (const alarm of alarms) {
        if (!alarm.snoozedUntil || alarm.snoozedUntil > now.getTime()) continue;
        // A snooze that ran out while this page was closed is over.
        if (now.getTime() - alarm.snoozedUntil > MINUTE) patchAlarm(alarm.id, { snoozedUntil: undefined });
        else ringing.start(alarm);
      }
      for (const timer of useTimers.getState().timers) {
        if (!timer.endsAt || timer.endsAt > Date.now()) continue;
        useTimers.setState(({ timers }) => ({
          timers: timers.map((other) => (other.id === timer.id ? { ...other, endsAt: null, left: 0 } : other)),
        }));
        notify({ title: "Time is up!", body: timer.name || "Timer has elapsed", icon: ICONS.clocks });
        chime();
      }
    };
    const interval = setInterval(tick, 500);
    return () => clearInterval(interval);
  }, []);
}

/** The stopwatch keeps running while you look at another tab (or close the window), as in GNOME Clocks. */
type StopwatchState = { startedAt: number; elapsed: number; running: boolean; laps: number[] };
export const useStopwatch = create<StopwatchState>(() => ({ startedAt: 0, elapsed: 0, running: false, laps: [] }));

export const stopwatch = {
  total: (state: StopwatchState, now = Date.now()) => state.elapsed + (state.running ? now - state.startedAt : 0),
  toggle() {
    const state = useStopwatch.getState();
    useStopwatch.setState(
      state.running ? { running: false, elapsed: stopwatch.total(state) } : { running: true, startedAt: Date.now() },
    );
  },
  /** Running: records a lap (total time at that moment). Paused: clears everything. */
  lapOrClear() {
    const state = useStopwatch.getState();
    if (state.running) useStopwatch.setState({ laps: [...state.laps, stopwatch.total(state)] });
    else useStopwatch.setState({ startedAt: 0, elapsed: 0, running: false, laps: [] });
  },
};

const pad = (value: number) => String(Math.floor(value)).padStart(2, "0");

/** "05:03.2" for the stopwatch; hours appear once they are needed ("1:02:03.4"). */
export function formatStopwatch(ms: number): string {
  const hours = Math.floor(ms / 3_600_000);
  const rest = `${pad((ms / 60_000) % 60)}:${pad((ms / 1000) % 60)}.${Math.floor((ms % 1000) / 100)}`;
  return hours ? `${hours}:${rest}` : rest;
}

/** "00:04:59" for timers, rounded up so a fresh 5-minute timer reads 00:05:00. */
export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${pad(seconds / 3600)}:${pad((seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
