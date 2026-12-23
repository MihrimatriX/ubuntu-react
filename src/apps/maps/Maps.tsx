// GNOME Maps with OpenStreetMap's tiles: drag to move, scroll to zoom, search for cities (Open-Meteo's place names),
// your own position, pins and favorites. Following the tile policy, only what is on screen is loaded and the
// attribution always shows.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  formatPosition,
  MAX_ZOOM,
  MIN_ZOOM,
  scaleBar,
  tilesFor,
  toLatLon,
  toPixels,
  type LatLon,
  type MapPlace,
} from "../../lib/mercator";
import { isOnline } from "../../os/settings";
import { useOS } from "../../os/store";
import { Copy, Minus, Plus, Search, Star, StarFilled } from "../../os/symbolic";
import { FindLocation, MapMarker } from "../../os/symbolic-apps";
import { track } from "../../os/useDragResize";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { searchPlaces } from "../weather/search";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Map",
    shortcuts: [
      ["Ctrl+F", "Search"],
      ["Ctrl++", "Zoom in"],
      ["Ctrl+-", "Zoom out"],
      ["←", "Move (all arrow keys)"],
      ["Ctrl+L", "Go to current location"],
    ],
  },
];
const PLACE_ZOOM = 12;
const same = (a: LatLon, b: LatLon) => a.lat === b.lat && a.lon === b.lon;

export default function Maps({ windowId }: AppProps) {
  const { mapsPlaces: favorites, mapsView: view } = useOS((state) => state.settings);
  const dark = useOS((state) => state.settings.theme === "dark");
  const online = useOS((state) => isOnline(state.settings));
  const { setSetting } = useOS.getState();
  const [size, setSize] = useState({ w: 960, h: 594 });
  const [place, setPlace] = useState<MapPlace | null>(null);
  const [me, setMe] = useState<LatLon | null>(null);
  const [list, setList] = useState<"search" | "favorites" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const middle = toPixels(view, view.zoom);

  useLayoutEffect(() => {
    const el = root.current!;
    el.focus();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => useOS.getState().patchWindow(windowId, { title: place?.name ?? "Maps" }), [windowId, place]);

  const show = (center: LatLon, zoom = view.zoom) => setSetting("mapsView", { lat: center.lat, lon: center.lon, zoom });
  const moveBy = (dx: number, dy: number, from = middle) =>
    show(toLatLon(from.x + dx, Math.max(0, from.y + dy), view.zoom));
  /** Zooms so that the point at (x, y) of the view stays where it is. */
  const zoomTo = (zoom: number, x = size.w / 2, y = size.h / 2) => {
    const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
    if (next === view.zoom) return;
    const anchor = toLatLon(middle.x + x - size.w / 2, middle.y + y - size.h / 2, view.zoom);
    const at = toPixels(anchor, next);
    show(toLatLon(at.x - x + size.w / 2, at.y - y + size.h / 2, next), next);
  };
  // React listens to wheel events passively, but the page must not zoom or scroll along.
  const wheel = useRef<(event: WheelEvent) => void>(undefined);
  wheel.current = (event) => {
    event.preventDefault();
    const box = root.current!.getBoundingClientRect();
    if (Math.abs(event.deltaY) > 2)
      zoomTo(view.zoom - Math.sign(event.deltaY), event.clientX - box.left, event.clientY - box.top);
  };
  useEffect(() => {
    const el = root.current!.querySelector<HTMLElement>("[data-map]");
    if (!el) return;
    let last = 0;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (event.timeStamp - last < 120) return; // one step per notch, also with a touchpad
      last = event.timeStamp;
      wheel.current!(event);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [online]);

  const goTo = (next: MapPlace) => {
    setPlace(next);
    setList(null);
    show(next, Math.max(view.zoom, PLACE_ZOOM));
  };
  const locate = () =>
    navigator.geolocation?.getCurrentPosition(
      ({ coords }) => {
        const at = { lat: coords.latitude, lon: coords.longitude };
        setMe(at);
        show(at, 15);
      },
      () => toast(windowId, "Your location is not available"),
      { timeout: 10_000 },
    );
  const isFavorite = !!place && favorites.some((other) => same(other, place));
  const toggleFavorite = () =>
    place &&
    setSetting("mapsPlaces", isFavorite ? favorites.filter((other) => !same(other, place)) : [...favorites, place]);

  function onKeyDown(event: React.KeyboardEvent) {
    if ((event.target as HTMLElement).tagName === "INPUT") return;
    const key = event.key.toLowerCase();
    const step = 90;
    if (event.ctrlKey && key === "f") setList("search");
    else if (event.ctrlKey && key === "l") locate();
    else if (key === "+" || key === "=") zoomTo(view.zoom + 1);
    else if (key === "-") zoomTo(view.zoom - 1);
    else if (key === "arrowleft") moveBy(-step, 0);
    else if (key === "arrowright") moveBy(step, 0);
    else if (key === "arrowup") moveBy(0, -step);
    else if (key === "arrowdown") moveBy(0, step);
    else if (key === "escape") setPlace(null);
    else return;
    event.preventDefault();
  }
  const pinAt = (event: React.MouseEvent): MapPlace => {
    const box = root.current!.getBoundingClientRect();
    const at = toLatLon(
      middle.x + event.clientX - box.left - size.w / 2,
      middle.y + event.clientY - box.top - size.h / 2,
      view.zoom,
    );
    return { ...at, name: "Dropped Pin", detail: formatPosition(at) };
  };
  const onScreen = (point: LatLon) => {
    const at = toPixels(point, view.zoom);
    return { left: at.x - middle.x + size.w / 2, top: at.y - middle.y + size.h / 2 };
  };
  const scale = scaleBar(view, view.zoom);
  const round = "grid size-9 place-items-center bg-popover hover:bg-[color-mix(in_srgb,var(--fg)_10%,var(--popover))]";

  return (
    <div ref={root} tabIndex={-1} onKeyDown={onKeyDown} className="relative h-full overflow-hidden outline-none">
      <HeaderSlot windowId={windowId}>
        <HeaderButton label="Current Location" onClick={locate}>
          <FindLocation />
        </HeaderButton>
        <HeaderButton
          label="Search"
          active={list === "search"}
          onClick={() => setList(list === "search" ? null : "search")}
        >
          <Search />
        </HeaderButton>
        <HeaderButton
          label="Favorites"
          active={list === "favorites"}
          onClick={() => setList(list === "favorites" ? null : "favorites")}
        >
          <Star />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="maps" shortcuts={SHORTCUTS} />
      {!online ? (
        <StatusPage
          icon={<MapMarker />}
          title="Maps is Offline"
          description="Maps need an active internet connection, but one can’t be found."
        />
      ) : (
        <>
          <div
            data-map
            className="absolute inset-0 cursor-grab touch-none bg-[#dcdcdc] active:cursor-grabbing dark:bg-[#222]"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              setList(null);
              const from = middle;
              track(
                event,
                3,
                (dx, dy) => moveBy(-dx, -dy, from),
                () => undefined,
              );
            }}
            onDoubleClick={(event) => {
              const box = root.current!.getBoundingClientRect();
              zoomTo(view.zoom + 1, event.clientX - box.left, event.clientY - box.top);
            }}
            onContextMenu={(event) => {
              const pin = pinAt(event);
              useOS.getState().openMenu(event, [
                { label: pin.detail, heading: true },
                { label: "Drop a Pin Here", action: () => setPlace(pin) },
                { label: "Center Map Here", action: () => show(pin) },
                { label: "Copy Location", action: () => void navigator.clipboard.writeText(`${pin.lat}, ${pin.lon}`) },
              ]);
            }}
          >
            <div
              className="absolute inset-0"
              style={dark ? { filter: "invert(1) hue-rotate(180deg) brightness(0.95)" } : undefined}
            >
              {tilesFor(view, view.zoom, size.w, size.h).map((tile) => (
                <img
                  key={tile.key}
                  src={tile.url}
                  alt=""
                  draggable={false}
                  className="absolute size-64 max-w-none"
                  style={{ left: tile.left, top: tile.top }}
                />
              ))}
            </div>
            {me && (
              <i
                className="absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-[#3584e4] shadow"
                style={onScreen(me)}
                aria-label="Your location"
              />
            )}
            {place && (
              <MapMarker
                className="absolute size-9 -translate-x-1/2 -translate-y-full text-[#c01c28] drop-shadow"
                style={onScreen(place)}
              />
            )}
          </div>
          <div className="absolute bottom-8 right-3 flex flex-col overflow-hidden rounded-lg shadow-lg">
            <button
              aria-label="Zoom In"
              className={round}
              disabled={view.zoom === MAX_ZOOM}
              onClick={() => zoomTo(view.zoom + 1)}
            >
              <Plus />
            </button>
            <button
              aria-label="Zoom Out"
              className={round}
              disabled={view.zoom === MIN_ZOOM}
              onClick={() => zoomTo(view.zoom - 1)}
            >
              <Minus />
            </button>
          </div>
          <div className="pointer-events-none absolute bottom-2 left-3 text-xs font-medium text-black">
            <span className="rounded bg-white/80 px-1">{scale.label}</span>
            <div
              className="mt-0.5 h-1.5 border-2 border-t-0 border-black/70 bg-white/50"
              style={{ width: scale.width }}
            />
          </div>
          <a
            href="https://www.openstreetmap.org/copyright"
            target="_blank"
            rel="noreferrer"
            className="absolute bottom-0 right-0 rounded-tl bg-white/85 px-1.5 py-0.5 text-xs text-[#1a5fb4] underline"
          >
            © OpenStreetMap contributors
          </a>
          {place && (
            <section
              aria-label="Place"
              className="anim-pop absolute left-1/2 top-3 flex max-w-[90%] -translate-x-1/2 items-center gap-1 rounded-xl bg-popover py-2 pl-4 pr-2 shadow-xl"
            >
              <span className="mr-3 min-w-0">
                <b className="block truncate text-sm">{place.name}</b>
                <span className="block truncate text-xs text-fg-dim">{place.detail}</span>
              </span>
              <HeaderButton label={isFavorite ? "Remove from Favorites" : "Add to Favorites"} onClick={toggleFavorite}>
                {isFavorite ? <StarFilled className="text-accent" /> : <Star />}
              </HeaderButton>
              <HeaderButton
                label="Copy Location"
                onClick={() => {
                  void navigator.clipboard.writeText(`${place.lat}, ${place.lon}`);
                  toast(windowId, "Location copied to clipboard");
                }}
              >
                <Copy />
              </HeaderButton>
            </section>
          )}
          {list && <PlaceList kind={list} favorites={favorites} onPick={goTo} onClose={() => setList(null)} />}
        </>
      )}
    </div>
  );
}

function PlaceList({
  kind,
  favorites,
  onPick,
  onClose,
}: {
  kind: "search" | "favorites";
  favorites: MapPlace[];
  onPick: (place: MapPlace) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [found, setFound] = useState<MapPlace[]>([]);
  const [message, setMessage] = useState("");
  const look = async () => {
    if (text.trim().length < 2) return;
    setMessage("Searching…");
    const results = await searchPlaces(text.trim());
    setFound((results ?? []).map(({ name, country, lat, lon }) => ({ name, detail: country, lat, lon })));
    setMessage(!results ? "The search did not work" : results.length ? "" : "No results found");
  };
  const listed = kind === "favorites" ? favorites : found;
  return (
    <div
      role="dialog"
      aria-label={kind === "search" ? "Search" : "Favorites"}
      className="anim-pop absolute left-2 top-2 w-80 rounded-xl border border-line bg-popover p-2 text-sm shadow-2xl"
      onKeyDown={(event) => event.key === "Escape" && onClose()}
    >
      {kind === "search" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void look();
          }}
        >
          <input
            autoFocus
            className="field w-full"
            placeholder="Search for a city and press Enter"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </form>
      )}
      {message && <p className="px-2 py-3 text-center text-fg-dim">{message}</p>}
      {kind === "favorites" && !favorites.length && (
        <p className="px-2 py-3 text-center text-fg-dim">Star a place to find it here again</p>
      )}
      <ul className="max-h-72 overflow-y-auto">
        {listed.map((item) => (
          <li key={`${item.lat},${item.lon}`}>
            <button className="w-full rounded-md px-2 py-1.5 text-left hover:bg-hover" onClick={() => onPick(item)}>
              <span className="block truncate">{item.name}</span>
              <span className="block truncate text-xs text-fg-dim">{item.detail}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
