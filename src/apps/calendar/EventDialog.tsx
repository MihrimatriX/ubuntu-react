// The event editor: title, place, when (all day or timed, over one day or several), repeats, reminder and notes.
import { useState, type ReactNode } from "react";
import { REPEATS, type CalendarEvent, type Repeat } from "../../lib/events";
import { useOS } from "../../os/store";
import { Dialog, Switch } from "../../shell/chrome";

const REMINDERS: [minutes: number | undefined, label: string][] = [
  [undefined, "None"],
  [0, "At start of event"],
  [5, "5 minutes before"],
  [10, "10 minutes before"],
  [30, "30 minutes before"],
  [60, "1 hour before"],
  [1440, "1 day before"],
  [10080, "1 week before"],
];

const toInput = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const fromInput = (text: string) => {
  const [hours, minutes] = text.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-h-9 items-center gap-3">
      <span className="w-20 shrink-0 text-fg-dim">{label}</span>
      {children}
    </label>
  );
}

export function EventDialog({
  initial,
  onSave,
  onDelete,
  onCancel,
}: {
  initial: CalendarEvent;
  onSave: (event: CalendarEvent) => void;
  onDelete: () => void;
  onCancel: () => void;
}) {
  const calendars = useOS((state) => state.settings.calendars);
  const [event, setEvent] = useState(initial);
  const patch = (change: Partial<CalendarEvent>) => setEvent({ ...event, ...change });
  const allDay = event.start === undefined;
  const endDay = event.endDay ?? event.day;
  const start = event.start ?? 9 * 60;
  const end = event.end ?? start + 60;
  const problem =
    endDay < event.day || (!allDay && endDay === event.day && end <= start)
      ? "The event must end after it starts."
      : "";
  const save = () => {
    if (!event.title.trim() || problem) return;
    const repeating = event.repeat && event.repeat !== "none";
    onSave({
      ...event,
      title: event.title.trim(),
      endDay: endDay > event.day ? endDay : undefined,
      location: event.location?.trim() || undefined,
      notes: event.notes?.trim() || undefined,
      repeat: repeating ? event.repeat : undefined,
      until: repeating ? event.until || undefined : undefined,
    });
  };
  const dateField = (label: string, value: string, change: (day: string) => void, min?: string) => (
    <input
      type="date"
      required
      aria-label={label}
      className="field min-w-0 flex-1"
      value={value}
      min={min}
      onChange={(e) => e.target.value && change(e.target.value)}
    />
  );
  const timeField = (label: string, value: number, change: (minutes: number) => void) =>
    !allDay && (
      <input
        type="time"
        required
        aria-label={label}
        className="field shrink-0"
        value={toInput(value)}
        onChange={(e) => e.target.value && change(fromInput(e.target.value))}
      />
    );
  return (
    <Dialog
      title={initial.id ? "Edit Event" : "New Event"}
      onCancel={onCancel}
      actions={[
        ...(initial.id ? [{ label: "Delete", style: "danger" as const, run: onDelete }] : []),
        { label: "Save", style: "accent", disabled: !event.title.trim() || !!problem, run: save },
      ]}
    >
      <div className="-mx-2 flex max-h-[52vh] flex-col gap-1.5 overflow-y-auto px-2 py-1 text-sm">
        <input
          autoFocus
          className="field w-full"
          aria-label="Title"
          placeholder="Title"
          value={event.title}
          onChange={(e) => patch({ title: e.target.value })}
        />
        <input
          className="field w-full"
          aria-label="Location"
          placeholder="Location"
          value={event.location ?? ""}
          onChange={(e) => patch({ location: e.target.value })}
        />
        <Field label="Calendar">
          <select
            className="field flex-1"
            aria-label="Calendar"
            value={event.calendar ?? "personal"}
            onChange={(e) => patch({ calendar: e.target.value })}
          >
            {calendars.map((calendar) => (
              <option key={calendar.id} value={calendar.id}>
                {calendar.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="All Day">
          <Switch
            label="All Day"
            checked={allDay}
            onChange={(value) => patch(value ? { start: undefined, end: undefined } : { start: 9 * 60, end: 10 * 60 })}
          />
        </Field>
        <Field label="Starts">
          {dateField("Start date", event.day, (day) =>
            patch({ day, endDay: event.endDay && event.endDay > day ? event.endDay : undefined }),
          )}
          {timeField("Start time", start, (minutes) =>
            // Moving the start keeps the event's length.
            patch({ start: minutes, end: Math.min(minutes + Math.max(end - start, 0), 1439) }),
          )}
        </Field>
        <Field label="Ends">
          {dateField("End date", endDay, (day) => patch({ endDay: day }), event.day)}
          {timeField("End time", end, (minutes) => patch({ end: minutes }))}
        </Field>
        {problem && (
          <p role="alert" className="text-xs text-[#c01c28]">
            {problem}
          </p>
        )}
        <Field label="Repeat">
          <select
            className="field flex-1"
            aria-label="Repeat"
            value={event.repeat ?? "none"}
            onChange={(e) => patch({ repeat: e.target.value as Repeat })}
          >
            {Object.entries(REPEATS).map(([repeat, label]) => (
              <option key={repeat} value={repeat}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        {event.repeat && event.repeat !== "none" && (
          <Field label="Until">
            <input
              type="date"
              aria-label="Repeat until"
              className="field flex-1"
              min={event.day}
              value={event.until ?? ""}
              onChange={(e) => patch({ until: e.target.value })}
            />
          </Field>
        )}
        <Field label="Reminder">
          <select
            className="field flex-1"
            aria-label="Reminder"
            value={REMINDERS.findIndex(([minutes]) => minutes === event.reminder)}
            onChange={(e) => patch({ reminder: REMINDERS[Number(e.target.value)]![0] })}
          >
            {REMINDERS.map(([, label], index) => (
              <option key={label} value={index}>
                {label}
              </option>
            ))}
          </select>
        </Field>
        <textarea
          className="field h-20 w-full resize-none py-1.5"
          aria-label="Notes"
          placeholder="Notes"
          value={event.notes ?? ""}
          onChange={(e) => patch({ notes: e.target.value })}
        />
      </div>
    </Dialog>
  );
}
