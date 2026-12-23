// The Activities search: apps by name and keywords, files by name, and the results other apps contribute (Settings
// panels, a sum worked out by Calculator, the time in a city, characters). Settings › Search switches them off.
import { CATEGORIES } from "../apps/characters/data";
import { allZones, cityOf, formatTime, relativeLabel } from "../apps/clocks/model";
import type { AppDef } from "../apps/registry";
import { PANEL_INDEX } from "../apps/settings/panels";
import { evaluate, formatNumber } from "../lib/calc";
import { convert, parseConversion } from "../lib/convert";
import { HOME, basename, type Fs } from "./fs";
import { notify, useOS } from "./store";
import type { Settings } from "./settings";

/** Apps that add results, in the order GNOME lists them. */
export const SEARCH_PROVIDERS = ["settings", "files", "calculator", "clocks", "characters"];

const RESULT_LIMIT = 8;
const PROVIDER_LIMIT = 3;

/** Names that start with the text come first, then those with a word that does; keyword matches come last. */
const nameRank = (name: string, needle: string) => {
  const at = ` ${name.toLowerCase()}`.indexOf(` ${needle}`);
  return at === 0 ? 0 : at > 0 ? 1 : name.toLowerCase().includes(needle) ? 2 : 3;
};

export function searchAll(query: string, apps: AppDef[], fs: Fs): { apps: AppDef[]; files: string[] } {
  const needle = query.trim().toLowerCase();
  if (!needle) return { apps: [], files: [] };
  return {
    apps: apps
      .filter((app) => `${app.name} ${app.description} ${app.keywords ?? ""}`.toLowerCase().includes(needle))
      .sort((a, b) => nameRank(a.name, needle) - nameRank(b.name, needle)),
    files: Object.keys(fs)
      .filter(
        (path) => path.startsWith(`${HOME}/`) && !path.includes("/.") && basename(path).toLowerCase().includes(needle),
      )
      .sort((a, b) => a.length - b.length)
      .slice(0, RESULT_LIMIT),
  };
}

export type ProviderResult = { app: string; title: string; detail?: string; run: () => void };

/** A sum such as "12*3.5", "sqrt(2)" or "5 km in mi" worked out, or null when the text is not one. */
function calculation(query: string): string | null {
  const conversion = parseConversion(query);
  if (!/\d/.test(query) || (!conversion && !/[-+*/^×÷−%!(]/.test(query))) return null;
  try {
    if (conversion) {
      const { value, from, to } = conversion;
      return `${formatNumber(convert(evaluate(value), from, to))} ${to.symbol}`;
    }
    return formatNumber(evaluate(query.replace(/=\s*$/, "")));
  } catch {
    return null;
  }
}

/** What Settings, Calculator, Clocks and Characters find for `query`. */
export function providerResults(query: string, now = Date.now()): ProviderResult[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return [];
  const { openApp, settings } = useOS.getState();
  const panels = PANEL_INDEX.filter(({ label, aliases }) => `${label} ${aliases ?? ""}`.toLowerCase().includes(needle))
    .slice(0, PROVIDER_LIMIT)
    .map(({ id, label }) => ({ app: "settings", title: label, run: () => void openApp("settings", { args: [id] }) }));
  const sum = calculation(query.trim());
  const zones = allZones().filter((zone) => cityOf(zone).toLowerCase().startsWith(needle));
  const characters = CATEGORIES.flatMap(({ chars }) => chars).filter(([, name]) => name.toLowerCase().includes(needle));
  return [
    ...panels,
    ...(sum === null
      ? []
      : [
          {
            app: "calculator",
            title: `${query.trim()} = ${sum}`,
            run: () => void openApp("calculator", { args: [query] }),
          },
        ]),
    ...zones.slice(0, PROVIDER_LIMIT).map((zone) => {
      const local = new Date(new Date(now).toLocaleString("en-US", { timeZone: zone }));
      return {
        app: "clocks",
        title: `${cityOf(zone)}  ${formatTime(local.getHours(), local.getMinutes(), settings.clock24)}`,
        detail: relativeLabel(zone, now),
        run: () => void openApp("clocks"),
      };
    }),
    ...characters.slice(0, PROVIDER_LIMIT).map(([char, name]) => ({
      app: "characters",
      title: `${char}  ${name}`,
      detail: "Copy",
      run: () => {
        void navigator.clipboard?.writeText(char).catch(() => undefined);
        notify({ title: "Character Copied", body: `${char} ${name}` });
      },
    })),
  ];
}

/** The whole result list for the current settings; `apps` are the installed ones. */
export function searchDesktop(query: string, apps: AppDef[], fs: Fs, { searchApps, searchOff }: Settings) {
  const found = searchAll(query, apps, fs);
  // GNOME's master switch turns every provider off; launching apps by name always works.
  const allowed = (id: string) => searchApps && !searchOff.includes(id);
  return {
    apps: found.apps,
    files: allowed("files") ? found.files : [],
    more: searchApps ? providerResults(query).filter((result) => allowed(result.app)) : [],
  };
}
