// Weather's reading of the forecast, Maps' projection, and the tags of music files.
import { expect, test } from "bun:test";
import { formatPosition, scaleBar, tilesFor, toLatLon, toPixels } from "../src/lib/mercator";
import { readTags, tagsFromName } from "../src/lib/tags";
import { degrees, forecastUrl, nextHours, readForecast, searchUrl, skyOf } from "../src/lib/weather";

const HOURS = Array.from(
  { length: 48 },
  (_, hour) => `2026-12-${23 + Math.floor(hour / 24)}T${String(hour % 24).padStart(2, "0")}:00`,
);
const answer = {
  timezone: "Europe/Istanbul",
  current: { time: "2026-12-23T18:30", temperature_2m: 11.4, apparent_temperature: 9, relative_humidity_2m: 80, is_day: 0, weather_code: 3, surface_pressure: 1015, wind_speed_10m: 7 }, // prettier-ignore
  hourly: { time: HOURS, temperature_2m: HOURS.map((_, i) => i), weather_code: HOURS.map(() => 61), is_day: HOURS.map(() => 1), precipitation_probability: HOURS.map(() => 40) }, // prettier-ignore
  daily: { time: ["2026-12-23", "2026-12-24"], weather_code: [3, 71], temperature_2m_max: [12, 5], temperature_2m_min: [8, -2], precipitation_probability_max: [15, 60], sunrise: ["2026-12-23T08:26", "2026-12-24T08:26"], wind_speed_10m_max: [14, 22], sunset: ["2026-12-23T17:40", "2026-12-24T17:41"] }, // prettier-ignore
};

test("a forecast starts with the running hour", () => {
  const forecast = readForecast(answer as never);
  const hours = nextHours(forecast);
  expect(hours[0]!.time).toBe("2026-12-23T18:00");
  expect(hours).toHaveLength(24);
  expect(forecast.days.map(({ low }) => low)).toEqual([8, -2]);
  expect(skyOf(71).sky).toBe("snow");
  expect(skyOf(12345).text).toBe("Unknown");
  expect([degrees(11.4, false), degrees(0, true)]).toEqual(["11°", "32°"]);
});

test("requests carry the place and nothing else", () => {
  expect(new URL(forecastUrl({ name: "X", country: "", lat: 41, lon: 29 })).searchParams.get("latitude")).toBe("41");
  expect(new URL(searchUrl("Şile & Ağva")).searchParams.get("name")).toBe("Şile & Ağva");
});

test("positions survive the projection, and tiles cover the view", () => {
  const ankara = { lat: 39.92, lon: 32.85 };
  const { x, y } = toPixels(ankara, 12);
  const back = toLatLon(x, y, 12);
  expect(back.lat).toBeCloseTo(ankara.lat, 6);
  expect(back.lon).toBeCloseTo(ankara.lon, 6);
  const tiles = tilesFor(ankara, 12, 800, 500);
  expect(tiles.length).toBeLessThanOrEqual(5 * 4);
  expect(Math.min(...tiles.map(({ left }) => left))).toBeLessThanOrEqual(0);
  expect(Math.max(...tiles.map(({ left }) => left + 256))).toBeGreaterThanOrEqual(800);
  expect(tiles[0]!.url).toMatch(/^https:\/\/tile\.openstreetmap\.org\/12\/\d+\/\d+\.png$/);
  // West of the date line comes the far east again.
  expect(tilesFor({ lat: 0, lon: -179.9 }, 3, 600, 256).some(({ url }) => url.includes("/3/7/"))).toBe(true);
  expect(formatPosition({ lat: -33.8688, lon: 151.2093 })).toBe("33.8688° S, 151.2093° E");
  expect(scaleBar({ lat: 0, lon: 0 }, 3).label).toMatch(/ km$/);
});

test("ID3 tags are read, and file names help out", () => {
  const frame = (id: string, text: string) => [
    ...Buffer.from(id),
    0,
    0,
    0,
    text.length + 1,
    0,
    0,
    3,
    ...Buffer.from(text),
  ];
  const frames = [...frame("TIT2", "Song"), ...frame("TPE1", "Band"), ...frame("TRCK", "4/12")];
  const file = Uint8Array.from([...Buffer.from("ID3"), 3, 0, 0, 0, 0, 0, frames.length, ...frames, 0xff, 0xfb]);
  expect(readTags(file)).toEqual({ title: "Song", artist: "Band", track: 4 });
  expect(readTags(new Uint8Array(3))).toEqual({});
  expect(tagsFromName("03 The_Band - First Song.mp3")).toMatchObject({
    track: 3,
    artist: "The Band",
    title: "First Song",
  });
  expect(tagsFromName("noise.wav")).toMatchObject({ title: "noise" });
});
