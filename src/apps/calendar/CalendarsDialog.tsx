// "Manage Calendars": show or hide each one, change its color, rename, add and remove.
import { DEFAULT_CALENDARS, type CalendarInfo } from "../../lib/events";
import { Plus, Trash2 } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { Dialog, Switch } from "../../shell/chrome";

const COLORS = ["#3584e4", "#2190a4", "#3a944a", "#e5a50a", "#ed5b00", "#e62d42", "#d56199", "#9141ac"];

export function CalendarsDialog({ onClose }: { onClose: () => void }) {
  const calendars = useOS((state) => state.settings.calendars);
  const { setSetting } = useOS.getState();
  const change = (id: string, patch: Partial<CalendarInfo>) =>
    setSetting(
      "calendars",
      calendars.map((calendar) => (calendar.id === id ? { ...calendar, ...patch } : calendar)),
    );
  /** Events of a removed calendar move to the first one. */
  const remove = (id: string) => {
    const { calendarEvents } = useOS.getState().settings;
    setSetting(
      "calendarEvents",
      calendarEvents.map((event) => (event.calendar === id ? { ...event, calendar: "personal" } : event)),
    );
    setSetting(
      "calendars",
      calendars.filter((calendar) => calendar.id !== id),
    );
  };
  const builtIn = (id: string) => DEFAULT_CALENDARS.some((calendar) => calendar.id === id);
  return (
    <Dialog title="Manage Calendars" onCancel={onClose} actions={[]}>
      <div className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto">
        {calendars.map((calendar) => (
          <div key={calendar.id} className="flex items-center gap-2">
            <button
              aria-label={`Color of ${calendar.name}`}
              title="Change color"
              className="size-6 shrink-0 rounded-full"
              style={{ background: calendar.color }}
              onClick={() =>
                change(calendar.id, { color: COLORS[(COLORS.indexOf(calendar.color) + 1) % COLORS.length] })
              }
            />
            <input
              className="field min-w-0 flex-1"
              aria-label="Calendar name"
              value={calendar.name}
              onChange={(e) => change(calendar.id, { name: e.target.value })}
            />
            {!builtIn(calendar.id) && (
              <button
                aria-label={`Remove ${calendar.name}`}
                className="btn btn-flat"
                onClick={() => remove(calendar.id)}
              >
                <Trash2 className="size-4" />
              </button>
            )}
            <Switch
              label={`Show ${calendar.name}`}
              checked={!calendar.hidden}
              onChange={(shown) => change(calendar.id, { hidden: !shown })}
            />
          </div>
        ))}
        <button
          className="btn self-start"
          onClick={() =>
            setSetting("calendars", [
              ...calendars,
              { id: `calendar-${Date.now()}`, name: "New Calendar", color: COLORS[calendars.length % COLORS.length]! },
            ])
          }
        >
          <Plus className="size-4" />
          Add Calendar
        </button>
      </div>
    </Dialog>
  );
}
