// World: one row per saved location with its local time, how far ahead/behind it is and a sun/moon for
// day/night; "+" searches every IANA time zone the browser knows.
import { useMemo, useState } from "react";
import { Globe, MoonNight, SunDay, X } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { Dialog } from "../../shell/chrome";
import { StatusPage } from "../../shell/adw";
import { allZones, cityOf, formatTime, isDaytime, regionOf, relativeLabel } from "./model";
import { useNow, type PageProps } from "./widgets";

const timeIn = (zone: string, at: number, clock24: boolean) => {
  const [hour, minute] = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  })
    .format(at)
    .split(":")
    .map(Number);
  return formatTime(hour!, minute!, clock24);
};

export function World({ adding, setAdding }: PageProps) {
  const now = useNow(1000);
  const clock24 = useOS((state) => state.settings.clock24);
  const zones = useOS((state) => state.settings.clocksWorld);
  const setSetting = useOS((state) => state.setSetting);

  return (
    <>
      {zones.length ? (
        <div className="mx-auto max-w-[600px] p-6">
          <ul
            aria-label="World clocks"
            className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view"
          >
            {zones.map((zone) => (
              <li key={zone} className="flex min-h-16 items-center gap-4 px-4 py-2">
                {isDaytime(zone, now) ? (
                  <SunDay aria-label="Day" className="size-5 shrink-0 text-fg-dim" />
                ) : (
                  <MoonNight aria-label="Night" className="size-5 shrink-0 text-fg-dim" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-bold">{cityOf(zone)}</div>
                  <div className="truncate text-xs text-fg-dim">{relativeLabel(zone, now)}</div>
                </div>
                <span className="text-xl tabular-nums">{timeIn(zone, now, clock24)}</span>
                <button
                  aria-label={`Delete ${cityOf(zone)}`}
                  title="Delete"
                  className="btn btn-flat rounded-full !p-1.5"
                  onClick={() =>
                    setSetting(
                      "clocksWorld",
                      zones.filter((other) => other !== zone),
                    )
                  }
                >
                  <X className="size-4" />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <StatusPage icon={<Globe />} title="Add World Clocks" description="Use the + button to add world clocks" />
      )}
      {adding && (
        <AddLocation
          exclude={zones}
          onCancel={() => setAdding(false)}
          onAdd={(zone) => {
            setSetting("clocksWorld", [...zones, zone]);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function AddLocation({
  exclude,
  onCancel,
  onAdd,
}: {
  exclude: string[];
  onCancel: () => void;
  onAdd: (zone: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase().replace(/\s+/g, " ");
    if (!needle) return [];
    return allZones()
      .filter((zone) => zone.includes("/") && !exclude.includes(zone))
      .filter((zone) => cityOf(zone).toLowerCase().includes(needle) || regionOf(zone).toLowerCase().startsWith(needle))
      .slice(0, 30);
  }, [query, exclude]);
  const chosen = picked && results.includes(picked) ? picked : results[0];

  return (
    <Dialog
      title="Add a New World Clock"
      onCancel={onCancel}
      actions={[{ label: "Add", style: "accent", disabled: !chosen, run: () => chosen && onAdd(chosen) }]}
    >
      <input
        autoFocus
        type="search"
        aria-label="Search for a city"
        placeholder="Search for a city"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        className="field w-full"
      />
      <ul
        role="listbox"
        aria-label="Locations"
        className="mt-3 h-56 overflow-y-auto rounded-xl border border-line bg-view"
      >
        {results.map((zone) => (
          <li key={zone}>
            <button
              role="option"
              aria-selected={zone === chosen}
              onClick={() => setPicked(zone)}
              onDoubleClick={() => onAdd(zone)}
              className={`flex w-full flex-col px-3 py-2 text-left ${zone === chosen ? "bg-accent/15" : "hover:bg-hover"}`}
            >
              <span className="text-sm font-bold">{cityOf(zone)}</span>
              <span className="text-xs text-fg-dim">{regionOf(zone)}</span>
            </button>
          </li>
        ))}
        {!results.length && (
          <li className="grid h-full place-items-center p-4 text-center text-sm text-fg-dim">
            {query.trim() ? "No results" : "Search for a city to add its clock"}
          </li>
        )}
      </ul>
    </Dialog>
  );
}
