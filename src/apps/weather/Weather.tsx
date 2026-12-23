// GNOME Weather: current conditions, the next 24 hours and ten days for the places you added. The forecast is real and
// comes from Open-Meteo; it is asked for when the app opens and kept for ten minutes.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import {
  degrees,
  forecastUrl,
  nextHours,
  readForecast,
  skyOf,
  type Forecast,
  type Place,
  type Sky,
} from "../../lib/weather";
import { isOnline } from "../../os/settings";
import { useOS } from "../../os/store";
import { Globe, Refresh, Search, Trash2 } from "../../os/symbolic";
import {
  MapMarker,
  WeatherClear,
  WeatherClearNight,
  WeatherFewClouds,
  WeatherFewCloudsNight,
  WeatherFog,
  WeatherOvercast,
  WeatherShowers,
  WeatherShowersScattered,
  WeatherSnow,
  WeatherStorm,
} from "../../os/symbolic-apps";
import { HeaderButton, MainMenu, StatusPage } from "../../shell/adw";
import { HeaderSlot, Segmented } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { ask, searchPlaces } from "./search";

const KEEP_MS = 10 * 60_000;
const ICONS: Record<Sky, [day: typeof WeatherClear, night: typeof WeatherClear, color: string]> = {
  clear: [WeatherClear, WeatherClearNight, "text-[#f5c211]"],
  "few-clouds": [WeatherFewClouds, WeatherFewCloudsNight, "text-[#e5a50a]"],
  overcast: [WeatherOvercast, WeatherOvercast, "text-[#8a94a0]"],
  fog: [WeatherFog, WeatherFog, "text-[#8a94a0]"],
  drizzle: [WeatherShowersScattered, WeatherShowersScattered, "text-[#3584e4]"],
  showers: [WeatherShowers, WeatherShowers, "text-[#3584e4]"],
  snow: [WeatherSnow, WeatherSnow, "text-[#62a0ea]"],
  storm: [WeatherStorm, WeatherStorm, "text-[#9141ac]"],
};
function SkyIcon({ code, day, className }: { code: number; day: boolean; className: string }) {
  const [Day, Night, color] = ICONS[skyOf(code).sky];
  const Icon = day ? Day : Night;
  return <Icon className={`${className} ${color}`} />;
}

const cache = new Map<string, { at: number; forecast: Forecast }>();
const keyOf = ({ lat, lon }: Place) => `${lat},${lon}`;

export default function Weather({ windowId }: AppProps) {
  const { weatherPlaces: places, weatherFahrenheit: fahrenheit, clock24 } = useOS((state) => state.settings);
  const online = useOS((state) => isOnline(state.settings));
  const { setSetting } = useOS.getState();
  const [place, setPlace] = useState<Place | null>(places[0] ?? null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [failed, setFailed] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [tab, setTab] = useState<"hourly" | "daily">("hourly");
  const root = useRef<HTMLDivElement>(null);

  const load = async (target: Place, fresh: boolean) => {
    const known = cache.get(keyOf(target));
    if (known && !fresh && Date.now() - known.at < KEEP_MS) return setForecast(known.forecast);
    setForecast(null);
    setFailed(false);
    const answer = online ? await ask<Parameters<typeof readForecast>[0]>(forecastUrl(target)) : null;
    if (!answer) return setFailed(true);
    const next = readForecast(answer);
    cache.set(keyOf(target), { at: Date.now(), forecast: next });
    setForecast(next);
  };
  const onPlace = useEffectEvent((next: Place) => load(next, false));
  useEffect(() => {
    useOS.getState().patchWindow(windowId, { title: place?.name ?? "Weather" });
    if (place) void onPlace(place);
  }, [place, windowId]);
  // The first time there is no place yet: start with the city of this computer's time zone.
  const guess = useEffectEvent(async () => {
    if (place || !online) return;
    const city = Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop()!.replace(/_/g, " ");
    const [first] = (await searchPlaces(city)) ?? [];
    if (first) add(first);
    else setChoosing(true);
  });
  useEffect(() => {
    root.current?.focus();
    void guess();
  }, []);

  const add = (next: Place) => {
    setSetting("weatherPlaces", [next, ...places.filter((other) => keyOf(other) !== keyOf(next))].slice(0, 10));
    setPlace(next);
    setChoosing(false);
  };
  const remove = (gone: Place) => {
    const rest = places.filter((other) => other !== gone);
    setSetting("weatherPlaces", rest);
    if (place && keyOf(place) === keyOf(gone)) setPlace(rest[0] ?? null);
  };
  const hour = (time: string) =>
    clock24 ? time.slice(11, 16) : new Date(time).toLocaleTimeString("en-US", { hour: "numeric" });

  const hours = forecast ? nextHours(forecast) : [];
  const today = forecast?.days[0];
  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative h-full overflow-y-auto outline-none"
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key.toLowerCase() === "l") setChoosing(true);
        else if ((event.ctrlKey && event.key.toLowerCase() === "r") || event.key === "F5")
          void (place && load(place, true));
        else return;
        event.preventDefault();
      }}
    >
      <HeaderSlot windowId={windowId}>
        <button className="btn btn-flat" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
          <MapMarker className="size-4" /> Places
        </button>
        <HeaderButton label="Refresh" disabled={!place} onClick={() => place && void load(place, true)}>
          <Refresh />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="weather"
        shortcuts={[
          {
            title: "General",
            shortcuts: [
              ["Ctrl+L", "Search for a location"],
              ["Ctrl+R", "Refresh"],
            ],
          },
        ]}
        items={[
          { label: "Celsius", checked: !fahrenheit, action: () => setSetting("weatherFahrenheit", false) },
          { label: "Fahrenheit", checked: fahrenheit, action: () => setSetting("weatherFahrenheit", true) },
        ]}
      />
      {choosing && (
        <Places places={places} current={place} onPick={add} onRemove={remove} onClose={() => setChoosing(false)} />
      )}
      {!place ? (
        <StatusPage icon={<Globe />} title="Welcome to Weather!" description="To get started, select a location.">
          <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={() => setChoosing(true)}>
            Search for a City
          </button>
        </StatusPage>
      ) : failed ? (
        <StatusPage
          icon={<WeatherOvercast />}
          title="Couldn’t Load the Forecast"
          description={online ? "The weather service did not answer." : "This computer is offline."}
        >
          <button className="btn !h-10 !rounded-full px-6 font-bold" onClick={() => void load(place, true)}>
            Try Again
          </button>
        </StatusPage>
      ) : !forecast || !today ? (
        <div className="grid h-full place-items-center">
          <Refresh className="size-8 animate-spin text-fg-dim" aria-label="Loading" />
        </div>
      ) : (
        <div className="mx-auto flex max-w-[820px] flex-col gap-6 p-6">
          <section className="flex flex-wrap items-center justify-center gap-x-10 gap-y-4 py-2">
            <SkyIcon code={forecast.now.code} day={forecast.now.day} className="size-28" />
            <div>
              <p className="text-6xl font-light tabular-nums" data-temperature>
                {degrees(forecast.now.temperature, fahrenheit)}
              </p>
              <p className="mt-1 font-bold">{skyOf(forecast.now.code).text}</p>
              <p className="text-sm text-fg-dim">
                Feels like {degrees(forecast.now.feels, fahrenheit)} · {place.name}
                {place.country && `, ${place.country}`}
              </p>
            </div>
            <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-1 text-sm [&>dd]:text-right [&>dd]:tabular-nums [&>dt]:text-fg-dim">
              <dt>Humidity</dt>
              <dd>{forecast.now.humidity} %</dd>
              <dt>Wind</dt>
              <dd>{Math.round(forecast.now.wind)} km/h</dd>
              <dt>Pressure</dt>
              <dd>{Math.round(forecast.now.pressure)} hPa</dd>
              <dt>Sunrise</dt>
              <dd>{hour(today.sunrise)}</dd>
              <dt>Sunset</dt>
              <dd>{hour(today.sunset)}</dd>
            </dl>
          </section>
          <div className="flex justify-center">
            <Segmented label="Forecast" value={tab} options={{ hourly: "Hourly", daily: "Daily" }} onChange={setTab} />
          </div>
          {tab === "hourly" ? (
            <section aria-label="Hourly" className="overflow-x-auto rounded-xl border border-line bg-view">
              <Curve temperatures={hours.map((item) => item.temperature)} />
              <ol className="flex w-max">
                {hours.map((item, index) => (
                  <li key={item.time} className="flex w-16 flex-col items-center gap-2 py-3 text-sm">
                    <b className="tabular-nums">{degrees(item.temperature, fahrenheit)}</b>
                    <SkyIcon code={item.code} day={item.day} className="size-7" />
                    <span className="h-4 text-xs text-[#3584e4]">{item.rain >= 10 ? `${item.rain} %` : ""}</span>
                    <span className="text-xs text-fg-dim">{index ? hour(item.time) : "Now"}</span>
                  </li>
                ))}
              </ol>
            </section>
          ) : (
            <section aria-label="Daily" className="divide-y divide-line rounded-xl border border-line bg-view text-sm">
              {forecast.days.map((day, index) => {
                const [coldest, hottest] = [
                  Math.min(...forecast.days.map(({ low }) => low)),
                  Math.max(...forecast.days.map(({ high }) => high)),
                ];
                const share = (value: number) => ((value - coldest) / (hottest - coldest || 1)) * 100;
                return (
                  <div key={day.date} className="flex h-14 items-center gap-4 px-4">
                    <span className="w-28">
                      <b className="block">
                        {index
                          ? new Date(`${day.date}T12:00`).toLocaleDateString("en-US", { weekday: "long" })
                          : "Today"}
                      </b>
                      <span className="text-xs text-fg-dim">
                        {new Date(`${day.date}T12:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}
                      </span>
                    </span>
                    <SkyIcon code={day.code} day className="size-7 shrink-0" />
                    <span className="hidden w-28 truncate sm:block">{skyOf(day.code).text}</span>
                    <span className="w-12 text-xs text-[#3584e4]">{day.rain >= 10 ? `${day.rain} %` : ""}</span>
                    <span className="w-10 text-right tabular-nums text-fg-dim">{degrees(day.low, fahrenheit)}</span>
                    <span className="relative h-1.5 min-w-16 flex-1 rounded-full bg-hover">
                      <i
                        className="absolute h-full rounded-full bg-gradient-to-r from-[#62a0ea] to-[#f6a13a]"
                        style={{ left: `${share(day.low)}%`, right: `${100 - share(day.high)}%` }}
                      />
                    </span>
                    <b className="w-10 text-right tabular-nums">{degrees(day.high, fahrenheit)}</b>
                  </div>
                );
              })}
            </section>
          )}
          <p className="text-center text-xs text-fg-dim">
            Weather data by{" "}
            <button
              className="underline"
              onClick={() =>
                useOS.getState().openApp("firefox", { args: ["https://open-meteo.com/"], newWindow: true })
              }
            >
              Open-Meteo.com
            </button>
          </p>
        </div>
      )}
    </div>
  );
}

/** The temperature line over the hours, 64 px per hour. */
function Curve({ temperatures }: { temperatures: number[] }) {
  const [low, high] = [Math.min(...temperatures), Math.max(...temperatures)];
  const points = temperatures.map((value, index) => [index * 64 + 32, 54 - ((value - low) / (high - low || 1)) * 38]);
  const line = points.map(([x, y]) => `${x} ${y}`).join("L");
  return (
    <svg width={temperatures.length * 64} height="64" className="block text-[#f6a13a]" aria-hidden>
      <path d={`M${points[0]?.[0]} 64L${line}L${points.at(-1)?.[0]} 64z`} fill="currentColor" opacity="0.18" />
      <path d={`M${line}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function Places({
  places,
  current,
  onPick,
  onRemove,
  onClose,
}: {
  places: Place[];
  current: Place | null;
  onPick: (place: Place) => void;
  onRemove: (place: Place) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<Place[] | null>(null);
  const [message, setMessage] = useState("");
  const look = async () => {
    if (text.trim().length < 2) return;
    setMessage("Searching…");
    const results = await searchPlaces(text.trim());
    setFound(results);
    setMessage(!results ? "The search did not work" : results.length ? "" : "No results found");
  };
  const listed = found ?? places;
  return (
    <div className="absolute inset-0 z-20" onPointerDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        role="dialog"
        aria-label="Places"
        className="anim-pop absolute left-2 top-1 w-80 rounded-xl border border-line bg-popover p-2 text-sm shadow-2xl"
        onKeyDown={(event) => event.key === "Escape" && onClose()}
      >
        <form
          className="relative"
          onSubmit={(event) => {
            event.preventDefault();
            void look();
          }}
        >
          <Search className="absolute left-2.5 top-2.5 size-4 text-fg-dim" />
          <input
            autoFocus
            className="field w-full !pl-8"
            placeholder="Search for a city"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setFound(null);
              setMessage("");
            }}
          />
        </form>
        {message && <p className="px-2 py-3 text-center text-fg-dim">{message}</p>}
        <ul className="mt-1 max-h-72 overflow-y-auto">
          {listed.map((item) => (
            <li key={keyOf(item)} className="group flex items-center rounded-md hover:bg-hover">
              <button className="min-w-0 flex-1 px-2 py-1.5 text-left" onClick={() => onPick(item)}>
                <span className={`block truncate ${current && keyOf(current) === keyOf(item) ? "font-bold" : ""}`}>
                  {item.name}
                </span>
                <span className="block truncate text-xs text-fg-dim">{item.country}</span>
              </button>
              {!found && (
                <button
                  aria-label={`Remove ${item.name}`}
                  className="p-2 opacity-60 hover:opacity-100"
                  onClick={() => onRemove(item)}
                >
                  <Trash2 className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
