// Preference widgets for the Settings pages: the shared boxed-list groups and rows, a switch, `set(key)` (the
// curried settings writer every control uses as its onChange) and sub-page navigation.
import { createContext, useContext, type ReactNode } from "react";
import { ChevronRight } from "../../os/symbolic";
import { useOS, type Settings } from "../../os/store";
import { PrefRow } from "../../shell/adw";
export { Switch } from "../../shell/chrome";

export const set =
  <K extends keyof Settings>(key: K) =>
  (value: Settings[K]) =>
    useOS.getState().setSetting(key, value);

/** A switch that has no field of its own in Settings but is remembered all the same: [value, set]. */
export function useFlag(name: string, initial = false): [boolean, (value: boolean) => void] {
  const value = useOS((state) => state.settings.flags[name] ?? initial);
  return [value, (next) => set("flags")({ ...useOS.getState().settings.flags, [name]: next })];
}

/** A row's drop-down (AdwComboRow). */
export function Select<T extends string | number>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: [value: T, text: string][];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <select
      className="field max-w-60"
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(options[e.target.selectedIndex]![0])}
    >
      {options.map(([option, text]) => (
        <option key={option} value={option}>
          {text}
        </option>
      ))}
    </select>
  );
}

/** Two or three linked buttons for a small choice. */
export function Choice<T extends string | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex overflow-hidden rounded-md border border-line">
      {options.map(([option, text]) => (
        <button
          key={text}
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={`px-3 py-1.5 text-sm ${value === option ? "bg-accent text-white" : "hover:bg-hover"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

/** A row with a radio button in front, as GNOME lists exclusive options with a description. */
export function RadioRow({
  name,
  title,
  subtitle,
  checked,
  onSelect,
}: {
  name: string;
  title: string;
  subtitle?: string;
  checked: boolean;
  onSelect: () => void;
}) {
  return (
    <label className="flex min-h-14 items-center gap-3 px-4 py-2 text-sm hover:bg-hover">
      <input type="radio" name={name} checked={checked} onChange={onSelect} className="accent-accent" />
      <span>
        {title}
        {subtitle && <span className="block text-xs text-fg-dim">{subtitle}</span>}
      </span>
    </label>
  );
}

/** Settings pages use the shared libadwaita boxed-list widgets. */
export { PrefGroup as Group, PrefRow as Row } from "../../shell/adw";

/** Lets a panel open one of its sub-pages; `params` holds the path after the panel id. */
export const NavContext = createContext<{
  push: (subpage: string) => void;
  open: (panel: string) => void;
  params: string[];
  windowId: string;
}>({ push: () => {}, open: () => {}, params: [], windowId: "" });
export const useNav = () => useContext(NavContext);

/** A row that opens a sub-page (or anything else) with a trailing chevron. */
export function NavRow({
  title,
  subtitle,
  prefix,
  value,
  onActivate,
}: {
  title: string;
  subtitle?: string;
  prefix?: ReactNode;
  value?: string;
  onActivate: () => void;
}) {
  return (
    <PrefRow
      title={title}
      subtitle={subtitle}
      prefix={prefix}
      onActivate={onActivate}
      suffix={
        <>
          {value && <span className="text-sm text-fg-dim">{value}</span>}
          <ChevronRight className="size-4 text-fg-dim" />
        </>
      }
    />
  );
}
