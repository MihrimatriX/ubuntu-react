// Forecasts from Open-Meteo (open-meteo.com, no key needed): the request, what its WMO weather codes mean, and the
// answer in the shape the Weather app shows.
export type Place = { name: string; country: string; lat: number; lon: number; zone?: string };
export type Sky = "clear" | "few-clouds" | "overcast" | "fog" | "drizzle" | "showers" | "snow" | "storm";

const CODES: [codes: number[], text: string, sky: Sky][] = [
  [[0], "Clear sky", "clear"],
  [[1], "Mainly clear", "few-clouds"],
  [[2], "Partly cloudy", "few-clouds"],
  [[3], "Overcast", "overcast"],
  [[45, 48], "Fog", "fog"],
  [[51, 53, 55], "Drizzle", "drizzle"],
  [[56, 57], "Freezing drizzle", "drizzle"],
  [[61], "Light rain", "showers"],
  [[63], "Rain", "showers"],
  [[65], "Heavy rain", "showers"],
  [[66, 67], "Freezing rain", "showers"],
  [[71], "Light snow", "snow"],
  [[73], "Snow", "snow"],
  [[75], "Heavy snow", "snow"],
  [[77], "Snow grains", "snow"],
  [[80, 81, 82], "Rain showers", "showers"],
  [[85, 86], "Snow showers", "snow"],
  [[95, 96, 97, 99], "Thunderstorm", "storm"],
];
export function skyOf(code: number): { text: string; sky: Sky } {
  const [, text, sky] = CODES.find(([codes]) => codes.includes(code)) ?? [[], "Unknown", "overcast" as const];
  return { text, sky };
}

type Columns = Record<string, (number | string)[]>;
type Answer = {
  timezone: string;
  current: Record<string, number | string>;
  hourly: Columns;
  daily: Columns;
};
export type Hour = { time: string; temperature: number; code: number; day: boolean; rain: number };
export type Day = {
  date: string;
  code: number;
  low: number;
  high: number;
  rain: number;
  wind: number;
  sunrise: string;
  sunset: string;
};
export type Forecast = {
  zone: string;
  now: {
    time: string;
    temperature: number;
    feels: number;
    humidity: number;
    pressure: number;
    wind: number;
    code: number;
    day: boolean;
  };
  hours: Hour[];
  days: Day[];
};

export const forecastUrl = ({ lat, lon }: Place) =>
  `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=10` +
  "&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,surface_pressure,wind_speed_10m" +
  "&hourly=temperature_2m,weather_code,is_day,precipitation_probability" +
  "&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,wind_speed_10m_max";
export const searchUrl = (name: string) =>
  `https://geocoding-api.open-meteo.com/v1/search?count=8&language=en&format=json&name=${encodeURIComponent(name)}`;

/** Times are the place's own wall clock ("2026-12-23T18:30"), so they compare as text. */
export function readForecast({ timezone, current, hourly, daily }: Answer): Forecast {
  const number = (value: number | string | null | undefined) => Number(value ?? 0);
  const time = String(current.time);
  return {
    zone: timezone,
    now: {
      time,
      temperature: number(current.temperature_2m),
      feels: number(current.apparent_temperature),
      humidity: number(current.relative_humidity_2m),
      pressure: number(current.surface_pressure),
      wind: number(current.wind_speed_10m),
      code: number(current.weather_code),
      day: !!current.is_day,
    },
    hours: hourly.time!.map((at, i) => ({
      time: String(at),
      temperature: number(hourly.temperature_2m![i]),
      code: number(hourly.weather_code![i]),
      day: !!hourly.is_day![i],
      rain: number(hourly.precipitation_probability![i]),
    })),
    days: daily.time!.map((date, i) => ({
      date: String(date),
      code: number(daily.weather_code![i]),
      low: number(daily.temperature_2m_min![i]),
      high: number(daily.temperature_2m_max![i]),
      rain: number(daily.precipitation_probability_max![i]),
      wind: number(daily.wind_speed_10m_max![i]),
      sunrise: String(daily.sunrise![i]),
      sunset: String(daily.sunset![i]),
    })),
  };
}

/** The 24 hours from the current one on. */
export const nextHours = ({ now, hours }: Forecast) => {
  const from = hours.findIndex(({ time }) => time.slice(0, 13) >= now.time.slice(0, 13));
  return hours.slice(Math.max(0, from), Math.max(0, from) + 24);
};

export const degrees = (celsius: number, fahrenheit: boolean) =>
  `${Math.round(fahrenheit ? celsius * 1.8 + 32 : celsius)}°`;
