// Address-bar logic, pure: turn typed text into a URL (or a search), and know which hosts refuse to be
// framed. Both lists were verified against real X-Frame-Options / CSP frame-ancestors headers.

export const HOME_URL = "about:home";
export const PREFERENCES_URL = "about:preferences";
/** Search engines that let their results page be shown inside this browser. */
export const ENGINES: Record<string, { name: string; url: string }> = {
  duckduckgo: { name: "DuckDuckGo", url: "https://html.duckduckgo.com/html/?q=" },
  wikipedia: { name: "Wikipedia (en)", url: "https://en.wikipedia.org/w/index.php?search=" },
  archive: { name: "Internet Archive", url: "https://archive.org/search?query=" },
};
export const engineOf = (id: string) => ENGINES[id] ?? ENGINES.duckduckgo!;

/** Sites that load inside an <iframe> (no X-Frame-Options / frame-ancestors). */
export const EMBEDDABLE = [
  { title: "Wikipedia", url: "https://en.wikipedia.org/wiki/Ubuntu" },
  {
    title: "OpenStreetMap",
    url: "https://www.openstreetmap.org/export/embed.html?bbox=28.9,41.0,29.1,41.1&layer=mapnik",
  },
  { title: "DuckDuckGo", url: "https://html.duckduckgo.com/html/" },
  { title: "Ubuntu Wiki", url: "https://wiki.ubuntu.com" },
  { title: "Internet Archive", url: "https://archive.org" },
  { title: "Hacker News", url: "https://news.ycombinator.com" },
  { title: "First Website", url: "https://info.cern.ch" },
  { title: "Example", url: "https://example.com" },
];

const BLOCKED_HOSTS = [
  "google.",
  "github.com",
  "kernel.org",
  "developer.mozilla.org",
  "gnu.org",
  "ubuntu.com",
  "duckduckgo.com",
  "neal.fun",
  "youtube.com",
  "facebook.com",
  "x.com",
  "twitter.com",
  "instagram.com",
  "reddit.com",
  "stackoverflow.com",
  "amazon.",
  "linkedin.com",
];

export function normalizeUrl(input: string, engine = "duckduckgo"): string {
  const text = input.trim();
  if (!text || text === "about:newtab") return HOME_URL;
  if (/^(https?:|about:|file:)/i.test(text)) return text;
  if (/^[/~]/.test(text)) return fileUrl(text.replace(/^~/, "/home/ubuntu"));
  const looksLikeHost =
    !/\s/.test(text) && (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(text) || /^localhost(:\d+)?/.test(text));
  return looksLikeHost ? `https://${text}` : engineOf(engine).url + encodeURIComponent(text);
}

/** True for hosts known to send X-Frame-Options/CSP that forbid framing (the html. DDG mirror is allowed). */
export function isBlocked(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  if (host === "html.duckduckgo.com" || host.endsWith("wikipedia.org")) return false;
  return BLOCKED_HOSTS.some((blocked) =>
    blocked.endsWith(".") ? host.includes(blocked) : host === blocked || host.endsWith(`.${blocked}`),
  );
}

/** Files of this computer, as Firefox addresses them. */
export const fileUrl = (path: string) => `file://${encodeURI(path)}`;
export const filePathOf = (url: string): string | null => {
  if (!url.startsWith("file://")) return null;
  try {
    return decodeURI(url.slice(7).replace(/[?#].*$/, "")).replace(/(.)\/+$/, "$1") || "/";
  } catch {
    return null;
  }
};

export const hostOf = (url: string) => {
  try {
    const path = filePathOf(url);
    return path === null ? new URL(url).hostname : path.slice(path.lastIndexOf("/") + 1) || url;
  } catch {
    return url;
  }
};

/** What the identity box at the start of the address bar shows. */
export type Security = "newtab" | "internal" | "local" | "secure" | "insecure";
export function securityOf(url: string): Security {
  if (url === HOME_URL) return "newtab";
  if (url.startsWith("about:")) return "internal";
  if (url.startsWith("file:")) return "local";
  return url.startsWith("https:") ? "secure" : "insecure";
}

/** Firefox trims "http(s)://" (and a lone trailing slash) from the address bar while it is not focused. */
export const displayUrl = (url: string) =>
  url === HOME_URL ? "" : url.replace(/^https?:\/\//, "").replace(/^([^/]+)\/$/, "$1");

/** Firefox's zoom steps (Ctrl+= / Ctrl+-). */
export const ZOOM_STEPS = [0.3, 0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.2, 1.33, 1.5, 1.7, 2, 2.4, 3];
export function zoomStep(current: number, direction: 1 | -1): number {
  const index = ZOOM_STEPS.findIndex((step) => step >= current - 0.001);
  const at = index < 0 ? ZOOM_STEPS.length - 1 : index;
  const exact = Math.abs(ZOOM_STEPS[at]! - current) < 0.001;
  const next = direction > 0 ? (exact ? at + 1 : at) : at - 1;
  return ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, next))]!;
}

/** A row under the address bar: what is typed (a search or an address), an open tab, a bookmark or a visited page. */
export type Suggestion = {
  kind: "search" | "visit" | "tab" | "bookmark" | "history";
  title: string;
  url: string;
  tab?: number;
};
export function suggest(
  typed: string,
  { tabs, bookmarks, history, engine }: { tabs: { id: number; url: string; title: string }[]; bookmarks: Bookmark[]; history: Bookmark[]; engine: string }, // prettier-ignore
  limit = 8,
): Suggestion[] {
  const query = typed.trim().toLowerCase();
  const words = query.split(/\s+/);
  const matches = ({ title, url }: Bookmark) => {
    const text = `${title} ${displayUrl(url)}`.toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const target = normalizeUrl(typed, engine);
  const first: Suggestion[] = !query
    ? []
    : target.startsWith(engineOf(engine).url)
      ? [{ kind: "search", title: typed.trim(), url: target }]
      : [{ kind: "visit", title: displayUrl(target), url: target }];
  const found: Suggestion[] = [
    ...(query ? tabs.filter(matches).map(({ id, ...tab }) => ({ kind: "tab" as const, ...tab, tab: id })) : []),
    ...(query ? bookmarks.filter(matches).map((item) => ({ kind: "bookmark" as const, ...item })) : []),
    ...history.filter(matches).map(({ title, url }) => ({ kind: "history" as const, title, url })),
  ];
  const seen = new Set<string>();
  const unique = found.filter(({ url }) => url !== HOME_URL && !seen.has(url) && seen.add(url));
  return [...first, ...unique].slice(0, limit);
}

export type Bookmark = { title: string; url: string };
export const DEFAULT_BOOKMARKS: Bookmark[] = EMBEDDABLE.slice(0, 6);
