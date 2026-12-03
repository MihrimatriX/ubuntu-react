// Preference widgets for the Settings pages: the shared boxed-list groups and rows, a switch, `set(key)` (the
// curried settings writer every control uses as its onChange) and sub-page navigation.
import { createContext, useContext, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { useOS, type Settings } from "../../os/store";
import { PrefRow } from "../../shell/adw";
export { Switch } from "../../shell/chrome";

export const set =
  <K extends keyof Settings>(key: K) =>
  (value: Settings[K]) =>
    useOS.getState().setSetting(key, value);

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
