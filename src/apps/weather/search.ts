// Asking Open-Meteo: JSON from its services, and places by name (also used by Maps).
import { searchUrl, type Place } from "../../lib/weather";

/** Null when the network or the service does not answer. */
export async function ask<T>(url: string): Promise<T | null> {
  try {
    const response = await fetch(url);
    return response.ok ? ((await response.json()) as T) : null;
  } catch {
    return null;
  }
}

type Found = {
  results?: {
    name: string;
    country?: string;
    admin1?: string;
    latitude: number;
    longitude: number;
    timezone?: string;
  }[];
};
export async function searchPlaces(name: string): Promise<Place[] | null> {
  const found = await ask<Found>(searchUrl(name));
  if (!found) return null;
  return (found.results ?? []).map((item) => ({
    name: item.name,
    country: [item.admin1 !== item.name && item.admin1, item.country].filter(Boolean).join(", "),
    lat: item.latitude,
    lon: item.longitude,
    zone: item.timezone,
  }));
}
