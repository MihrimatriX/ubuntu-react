// System Monitor's Preferences: how often it samples, how it shows CPU, memory and network, whether it asks before
// ending a process, and which columns the process table has.
import { useOS } from "../../os/store";
import { PreferencesDialog, PrefGroup, PrefRow } from "../../shell/adw";
import { Switch } from "../../shell/chrome";
import { COLUMNS, OPTIONS, type Option } from "./model";

const INTERVALS = [0.5, 1, 2, 3, 5, 10];

/** Whether an option (or column) is on: what was chosen, else its default. */
export const useOption = () => {
  const flags = useOS((state) => state.settings.flags);
  return (option: Option) => flags[`monitor.${option.id}`] ?? option.initial;
};

function OptionRow({ option }: { option: Option }) {
  const isOn = useOption();
  return (
    <PrefRow title={option.label}>
      <Switch
        label={option.label}
        checked={isOn(option)}
        onChange={(value) => {
          const { settings, setSetting } = useOS.getState();
          setSetting("flags", { ...settings.flags, [`monitor.${option.id}`]: value });
        }}
      />
    </PrefRow>
  );
}

export function Preferences({ onClose }: { onClose: () => void }) {
  const interval = useOS((state) => state.settings.monitorInterval);
  return (
    <PreferencesDialog onClose={onClose}>
      <PrefGroup title="Behavior">
        <PrefRow title="Update Interval in Seconds">
          <select
            aria-label="Update Interval in Seconds"
            className="field"
            value={interval}
            onChange={(event) => useOS.getState().setSetting("monitorInterval", Number(event.target.value))}
          >
            {INTERVALS.map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds}
              </option>
            ))}
          </select>
        </PrefRow>
        <OptionRow option={OPTIONS.alert} />
        <OptionRow option={OPTIONS.divide} />
        <OptionRow option={OPTIONS.iec} />
      </PrefGroup>
      <PrefGroup title="Resource Graphs">
        <OptionRow option={OPTIONS.stacked} />
        <OptionRow option={OPTIONS.bits} />
      </PrefGroup>
      <PrefGroup title="Information Fields" description="Process information shown in the list">
        {COLUMNS.slice(1).map((column) => (
          <OptionRow key={column.id} option={column} />
        ))}
      </PrefGroup>
    </PreferencesDialog>
  );
}
