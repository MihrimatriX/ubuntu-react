// Preference widgets for the Settings pages: the shared boxed-list groups and rows, a switch and `set(key)`,
// the curried settings writer every control uses as its onChange.
import { useOS, type Settings } from "../../os/store";
export { Switch } from "../../shell/chrome";

export const set =
  <K extends keyof Settings>(key: K) =>
  (value: Settings[K]) =>
    useOS.getState().setSetting(key, value);

/** Settings pages use the shared libadwaita boxed-list widgets. */
export { PrefGroup as Group, PrefRow as Row } from "../../shell/adw";
