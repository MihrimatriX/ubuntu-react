// Alarms: a boxed list of alarms (time, name, repeat days, on/off switch); "+" or a click on a row opens the
// New/Edit Alarm dialog. The desktop's clock watcher (model.ts) rings them even with the window closed.
import { useState } from "react";
import { AlarmClock } from "lucide-react";
import { useOS, type Alarm } from "../../os/store";
import { Dialog, Switch } from "../../shell/chrome";
import { StatusPage } from "../../shell/adw";
import { DAY_LETTERS, formatTime, repeatLabel } from "./model";
import { Spin, type PageProps } from "./widgets";

/** GNOME lists the week from Monday. */
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const DAY_TITLES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function Alarms({ adding, setAdding }: PageProps) {
  const alarms = useOS((state) => state.settings.clocksAlarms);
  const clock24 = useOS((state) => state.settings.clock24);
  const setSetting = useOS((state) => state.setSetting);
  const [editing, setEditing] = useState<Alarm | null>(null);
  const save = (next: Alarm[]) => setSetting("clocksAlarms", next);
  const sorted = [...alarms].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  const close = () => {
    setEditing(null);
    setAdding(false);
  };

  return (
    <>
      {alarms.length ? (
        <div className="mx-auto max-w-[600px] p-6">
          <ul
            aria-label="Alarms"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view"
          >
            {sorted.map((alarm) => (
              <li key={alarm.id} className="flex items-center gap-4 px-4 py-3 hover:bg-hover">
                <button
                  className="min-w-0 flex-1 text-left"
                  aria-label={`Edit alarm ${formatTime(alarm.hour, alarm.minute, clock24)}`}
                  onClick={() => setEditing(alarm)}
                >
                  <div className={`text-3xl font-light tabular-nums ${alarm.enabled ? "" : "text-fg-dim"}`}>
                    {formatTime(alarm.hour, alarm.minute, clock24)}
                  </div>
                  <div className="truncate text-sm text-fg-dim">
                    {[alarm.name || "Alarm", repeatLabel(alarm.days)].join(" • ")}
                  </div>
                </button>
                <Switch
                  label={`Enable alarm ${formatTime(alarm.hour, alarm.minute, clock24)}`}
                  checked={alarm.enabled}
                  onChange={(enabled) =>
                    save(alarms.map((other) => (other.id === alarm.id ? { ...other, enabled } : other)))
                  }
                />
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <StatusPage icon={<AlarmClock />} title="No Alarms" description="Add an alarm to get started">
          <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={() => setAdding(true)}>
            Add Alarm
          </button>
        </StatusPage>
      )}
      {(adding || editing) && (
        <AlarmDialog
          alarm={editing}
          clock24={clock24}
          onCancel={close}
          onDelete={() => {
            save(alarms.filter((other) => other.id !== editing?.id));
            close();
          }}
          onSave={(alarm) => {
            save(editing ? alarms.map((other) => (other.id === alarm.id ? alarm : other)) : [...alarms, alarm]);
            close();
          }}
        />
      )}
    </>
  );
}

function AlarmDialog({
  alarm,
  clock24,
  onCancel,
  onDelete,
  onSave,
}: {
  alarm: Alarm | null;
  clock24: boolean;
  onCancel: () => void;
  onDelete: () => void;
  onSave: (alarm: Alarm) => void;
}) {
  const [draft, setDraft] = useState<Alarm>(() => {
    if (alarm) return alarm;
    const now = new Date();
    return { id: Date.now(), hour: now.getHours(), minute: now.getMinutes(), name: "", days: [], enabled: true };
  });
  const pm = draft.hour >= 12;
  const setHour = (hour: number) => setDraft({ ...draft, hour });

  return (
    <Dialog
      title={alarm ? "Edit Alarm" : "New Alarm"}
      onCancel={onCancel}
      actions={[
        ...(alarm ? [{ label: "Delete", style: "danger" as const, run: onDelete }] : []),
        { label: alarm ? "Done" : "Add", style: "accent", run: () => onSave({ ...draft, enabled: true }) },
      ]}
    >
      <div className="flex items-center justify-center gap-2">
        {clock24 ? (
          <Spin label="Hour" value={draft.hour} min={0} max={23} onChange={setHour} />
        ) : (
          <Spin
            label="Hour"
            value={draft.hour % 12 || 12}
            min={1}
            max={12}
            onChange={(hour) => setHour((hour % 12) + (pm ? 12 : 0))}
          />
        )}
        <span className="text-4xl font-light">:</span>
        <Spin
          label="Minute"
          value={draft.minute}
          min={0}
          max={59}
          onChange={(minute) => setDraft({ ...draft, minute })}
        />
        {!clock24 && (
          <button aria-label="AM or PM" className="btn ml-2 w-14" onClick={() => setHour((draft.hour + 12) % 24)}>
            {pm ? "PM" : "AM"}
          </button>
        )}
      </div>
      <div className="mt-5 divide-y divide-line overflow-hidden rounded-xl border border-line bg-view text-sm">
        <div className="flex items-center justify-between gap-3 px-3 py-2.5">
          <span>Repeat</span>
          <div className="flex gap-1">
            {WEEK.map((day) => {
              const on = draft.days.includes(day);
              return (
                <button
                  key={day}
                  aria-label={DAY_TITLES[day]}
                  title={DAY_TITLES[day]}
                  aria-pressed={on}
                  onClick={() =>
                    setDraft({ ...draft, days: on ? draft.days.filter((d) => d !== day) : [...draft.days, day] })
                  }
                  className={`size-8 rounded-full text-xs font-bold ${on ? "bg-accent text-white" : "bg-hover hover:bg-fg/15"}`}
                >
                  {DAY_LETTERS[day]}
                </button>
              );
            })}
          </div>
        </div>
        <label className="flex items-center gap-3 px-3 py-1.5">
          <span>Name</span>
          <input
            aria-label="Name"
            placeholder="Alarm"
            value={draft.name}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            className="min-w-0 flex-1 bg-transparent py-1 text-right outline-none"
          />
        </label>
      </div>
    </Dialog>
  );
}
