// Firefox 146 as Ubuntu ships it: tabs in the title bar (drag to reorder, Ctrl+Shift+T reopens a closed one),
// a navigation toolbar with the identity box (lock / Not Secure), page zoom badge, bookmark star and the ☰
// application menu, and a bookmarks toolbar that shows on new tabs. Each tab keeps its own history; content
// is an <iframe>, and hosts known to forbid framing get a Firefox-style error page. Private windows
// (Ctrl+Shift+P) get the purple private-browsing new tab page.
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Globe,
  Lock,
  LockOpen,
  RotateCw,
  Search,
  Star,
  VenetianMask,
  X,
} from "lucide-react";
import { HeaderSlot, reorder, TabStrip } from "../../shell/chrome";
import { MainMenu } from "../../shell/adw";
import { ICONS } from "../../os/icons";
import { useOS } from "../../os/store";
import type { AppProps } from "../registry";
import {
  displayUrl,
  EMBEDDABLE,
  HOME_URL,
  hostOf,
  isBlocked,
  normalizeUrl,
  securityOf,
  zoomStep,
  type Bookmark,
} from "./url";

type Tab = { id: number; stack: string[]; index: number; reload: number; loading: boolean; zoom: number };
let tabCounter = 0;
const newTab = (url = HOME_URL): Tab => ({
  id: ++tabCounter,
  stack: [url],
  index: 0,
  reload: 0,
  loading: url !== HOME_URL,
  zoom: 1,
});
const urlOf = (tab: Tab) => tab.stack[tab.index]!;
const titleOf = (url: string) => (url === HOME_URL ? "New Tab" : hostOf(url));
export const PRIVATE_FLAG = "--private-window";

/** The site's own favicon, falling back to a globe when it has none. */
/** The site's favicon once it has loaded; a globe while it loads or when the site has none. */
function Favicon({ url }: { url: string }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  useEffect(() => {
    setState("loading");
  }, [url]);
  if (url === HOME_URL || url.startsWith("about:")) return <img src={ICONS.firefox} alt="" className="size-4" />;
  return (
    <>
      {state !== "loaded" && <Globe className="size-4 shrink-0 opacity-70" />}
      {state !== "failed" && (
        <img
          src={`https://${hostOf(url)}/favicon.ico`}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
          className={`size-4 shrink-0 ${state === "loaded" ? "" : "hidden"}`}
        />
      )}
    </>
  );
}

function SearchBox({ onGo, dark }: { onGo: (text: string) => void; dark?: boolean }) {
  return (
    <form
      className={`mt-8 flex w-[min(600px,90%)] items-center gap-3 rounded-lg px-4 shadow-md ${dark ? "bg-[#42414d] text-white" : "bg-white dark:bg-[#42414d]"}`}
      onSubmit={(e) => {
        e.preventDefault();
        onGo(new FormData(e.currentTarget).get("q")?.toString() ?? "");
      }}
    >
      <Search className="size-4 opacity-60" />
      <input
        name="q"
        autoFocus
        aria-label="Search"
        placeholder="Search with DuckDuckGo or enter address"
        className="h-12 flex-1 bg-transparent outline-none"
      />
    </form>
  );
}

function HomePage({ onGo, isPrivate }: { onGo: (text: string) => void; isPrivate: boolean }) {
  if (isPrivate)
    return (
      <div className="flex h-full flex-col items-center overflow-auto bg-[#25003e] pt-16 text-white">
        <VenetianMask className="size-16 text-[#c689ff]" />
        <h1 className="mt-3 text-3xl font-medium">Private browsing</h1>
        <SearchBox onGo={onGo} dark />
        <div className="mt-10 max-w-lg rounded-lg bg-white/10 p-5 text-sm leading-relaxed">
          <b>You’re in a private window.</b> Firefox clears your search and browsing history when you close all private
          windows. This doesn’t make you anonymous.
        </div>
      </div>
    );
  return (
    <div className="flex h-full flex-col items-center overflow-auto bg-[#f9f9fb] pt-16 text-[#15141a] dark:bg-[#2b2a33] dark:text-white">
      <img src={ICONS.firefox} alt="" className="size-20" />
      <h1 className="mt-3 text-3xl font-medium">Firefox</h1>
      <SearchBox onGo={onGo} />
      <div className="mt-10 grid grid-cols-4 gap-4">
        {EMBEDDABLE.map((site) => (
          <button
            key={site.url}
            onClick={() => onGo(site.url)}
            className="flex w-24 flex-col items-center gap-2 rounded-lg p-2 text-xs hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span className="grid size-14 place-items-center rounded-xl bg-white text-xl font-bold text-[#E95420] shadow dark:bg-[#42414d]">
              {site.title[0]}
            </span>
            <span className="w-full truncate text-center">{site.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function BlockedPage({ url, onRetry }: { url: string; onRetry: () => void }) {
  return (
    <div className="flex h-full items-center justify-center bg-[#f9f9fb] p-8 text-[#15141a] dark:bg-[#2b2a33] dark:text-white">
      <div className="max-w-lg">
        <h1 className="text-2xl font-light">Hmm. This site can’t be shown here.</h1>
        <p className="mt-4 text-sm opacity-80">
          <b>{hostOf(url)}</b> sends a security header (X-Frame-Options or CSP frame-ancestors) that stops it from
          loading inside another page.
        </p>
        <div className="mt-6 flex gap-3">
          <a className="btn btn-accent" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            Open in New Tab
          </a>
          <button className="btn" onClick={onRetry}>
            Try Anyway
          </button>
        </div>
      </div>
    </div>
  );
}

const toolbarButton = "btn btn-flat disabled:opacity-40";

export default function Firefox({ windowId, args = [] }: AppProps) {
  const isPrivate = args.includes(PRIVATE_FLAG);
  const urlArg = args.find((arg) => !arg.startsWith("--"));
  const [tabs, setTabs] = useState<Tab[]>(() => [newTab(urlArg ? normalizeUrl(urlArg) : HOME_URL)]);
  const [activeId, setActiveId] = useState(tabs[0]!.id);
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [forced, setForced] = useState<string[]>([]);
  const [closed, setClosed] = useState<Tab[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const bookmarks = useOS((state) => state.settings.firefoxBookmarks);
  const addressInput = useRef<HTMLInputElement>(null);
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0]!;
  const url = urlOf(active);
  const security = securityOf(url);
  const bookmarked = bookmarks.some((bookmark) => bookmark.url === url);

  const update = (patch: (tab: Tab) => Partial<Tab>, id = active.id) =>
    setTabs((all) => all.map((tab) => (tab.id === id ? { ...tab, ...patch(tab) } : tab)));
  const navigate = (text: string) => {
    const next = normalizeUrl(text);
    setEditing(false);
    update((tab) => ({
      stack: [...tab.stack.slice(0, tab.index + 1), next],
      index: tab.index + 1,
      loading: next !== HOME_URL,
    }));
  };
  const go = (step: number) => {
    const target = active.index + step;
    if (target < 0 || target >= active.stack.length) return;
    update((tab) => ({ index: target, loading: urlOf({ ...tab, index: target }) !== HOME_URL }));
  };
  const reload = () => update((tab) => ({ reload: tab.reload + 1, loading: urlOf(tab) !== HOME_URL }));
  const closeTab = (id: number) => {
    const tab = tabs.find((candidate) => candidate.id === id);
    const rest = tabs.filter((candidate) => candidate.id !== id);
    if (tab) setClosed((stack) => [...stack.slice(-9), tab]);
    if (!rest.length) return useOS.getState().closeWindow(windowId);
    setTabs(rest);
    if (id === activeId) setActiveId(rest[Math.min(tabs.indexOf(tab!), rest.length - 1)]!.id);
  };
  const addTab = (tab = newTab()) => {
    setTabs((all) => [...all, tab]);
    setActiveId(tab.id);
    if (urlOf(tab) === HOME_URL) requestAnimationFrame(() => addressInput.current?.focus());
  };
  const reopenTab = () => {
    const tab = closed.at(-1);
    if (!tab) return;
    setClosed((stack) => stack.slice(0, -1));
    addTab({ ...tab, id: ++tabCounter, loading: urlOf(tab) !== HOME_URL });
  };
  const selectTab = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (tab) setActiveId(tab.id);
  };
  const toggleBookmark = () => {
    if (url === HOME_URL) return;
    const { setSetting } = useOS.getState();
    if (bookmarked)
      setSetting(
        "firefoxBookmarks",
        bookmarks.filter((bookmark) => bookmark.url !== url),
      );
    else setSetting("firefoxBookmarks", [...bookmarks, { title: titleOf(url), url }]);
    setHint(bookmarked ? "Bookmark removed" : "Saved to bookmarks");
  };
  const setZoom = (zoom: number) => update(() => ({ zoom }));
  const openWindow = (privateWindow: boolean) =>
    useOS.getState().openApp("firefox", { newWindow: true, args: privateWindow ? [PRIVATE_FLAG] : [] });

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(null), 1500);
    return () => clearTimeout(timer);
  }, [hint]);
  useEffect(() => {
    if (!editing) setAddress(displayUrl(url));
  }, [url, editing]);
  useEffect(() => {
    useOS.getState().patchWindow(windowId, {
      title: `${titleOf(url)} — ${isPrivate ? "Mozilla Firefox Private Browsing" : "Mozilla Firefox"}`,
    });
  }, [url, windowId, isPrivate]);
  useEffect(() => {
    if (urlArg && normalizeUrl(urlArg) !== url) navigate(urlArg);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when another app hands us a new URL
  }, [urlArg]);

  function onKeyDown(event: React.KeyboardEvent) {
    const ctrl = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const shortcuts: [boolean, () => void][] = [
      [ctrl && event.shiftKey && key === "t", reopenTab],
      [ctrl && event.shiftKey && key === "p", () => openWindow(true)],
      [ctrl && !event.shiftKey && key === "t", () => addTab()],
      [ctrl && !event.shiftKey && key === "n", () => openWindow(false)],
      [ctrl && key === "w", () => closeTab(active.id)],
      [
        (ctrl && key === "l") || (event.altKey && key === "d") || event.key === "F6",
        () => addressInput.current?.select(),
      ],
      [(ctrl && key === "r") || event.key === "F5", reload],
      [event.altKey && event.key === "ArrowLeft", () => go(-1)],
      [event.altKey && event.key === "ArrowRight", () => go(1)],
      [event.altKey && event.key === "Home", () => navigate(HOME_URL)],
      [ctrl && key === "d", toggleBookmark],
      [ctrl && (key === "=" || key === "+"), () => setZoom(zoomStep(active.zoom, 1))],
      [ctrl && key === "-", () => setZoom(zoomStep(active.zoom, -1))],
      [ctrl && key === "0", () => setZoom(1)],
      [
        ctrl && (event.key === "PageDown" || (event.key === "Tab" && !event.shiftKey)),
        () => selectTab(tabs.indexOf(active) + 1),
      ],
      [
        ctrl && (event.key === "PageUp" || (event.key === "Tab" && event.shiftKey)),
        () => selectTab(tabs.indexOf(active) - 1),
      ],
      [event.altKey && /^[1-8]$/.test(event.key), () => selectTab(Math.min(Number(event.key), tabs.length) - 1)],
      [event.altKey && event.key === "9", () => selectTab(tabs.length - 1)],
      [event.key === "Escape" && active.loading && !editing, () => update(() => ({ loading: false }))],
    ];
    const match = shortcuts.find(([matches]) => matches);
    if (!match) return;
    event.preventDefault();
    match[1]();
  }

  const content = (tab: Tab) => {
    const tabUrl = urlOf(tab);
    if (tabUrl === HOME_URL) return <HomePage onGo={navigate} isPrivate={isPrivate} />;
    if (isBlocked(tabUrl) && !forced.includes(tabUrl))
      return <BlockedPage url={tabUrl} onRetry={() => setForced([...forced, tabUrl])} />;
    return (
      <iframe
        key={`${tab.index}-${tab.reload}`}
        src={tabUrl}
        title={titleOf(tabUrl)}
        className="border-0"
        // Page zoom: a scaled iframe laid out at the unscaled size.
        style={{
          width: `${100 / tab.zoom}%`,
          height: `${100 / tab.zoom}%`,
          transform: `scale(${tab.zoom})`,
          transformOrigin: "0 0",
        }}
        sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
        referrerPolicy="no-referrer"
        onLoad={() => update(() => ({ loading: false }), tab.id)}
      />
    );
  };

  const identity = {
    newtab: { icon: <Search className="size-4" />, label: "Search" },
    internal: { icon: <img src={ICONS.firefox} alt="" className="size-4" />, label: "Firefox" },
    secure: { icon: <Lock className="size-4" />, label: "Connection secure" },
    insecure: { icon: <LockOpen className="size-4 text-red-600" />, label: "Connection not secure" },
  }[security];

  return (
    <div
      onKeyDown={onKeyDown}
      className="flex h-full flex-col bg-[#f0f0f4] text-[#15141a] dark:bg-[#1c1b22] dark:text-white"
    >
      <HeaderSlot windowId={windowId}>
        <TabStrip
          tabs={tabs}
          active={active.id}
          onSelect={setActiveId}
          onClose={closeTab}
          onAdd={() => addTab()}
          onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
          className="flex-1 [&>[role=tab]]:justify-start"
          title={(tab) => <span className="block text-left font-normal">{titleOf(urlOf(tab))}</span>}
          icon={(tab) =>
            tab.loading ? <RotateCw className="size-3.5 shrink-0 animate-spin" /> : <Favicon url={urlOf(tab)} />
          }
        />
      </HeaderSlot>

      <div
        role="toolbar"
        aria-label="Navigation"
        className="flex items-center gap-1 bg-white px-2 py-1.5 dark:bg-[#2b2a33]"
      >
        <button
          aria-label="Back"
          title="Back (Alt+←)"
          className={toolbarButton}
          disabled={active.index === 0}
          onClick={() => go(-1)}
        >
          <ArrowLeft className="size-4" />
        </button>
        <button
          aria-label="Forward"
          title="Forward (Alt+→)"
          className={toolbarButton}
          disabled={active.index === active.stack.length - 1}
          onClick={() => go(1)}
        >
          <ArrowRight className="size-4" />
        </button>
        {active.loading ? (
          <button
            aria-label="Stop"
            title="Stop (Esc)"
            className={toolbarButton}
            onClick={() => update(() => ({ loading: false }))}
          >
            <X className="size-4" />
          </button>
        ) : (
          <button aria-label="Reload" title="Reload (Ctrl+R)" className={toolbarButton} onClick={reload}>
            <RotateCw className="size-4" />
          </button>
        )}

        <form
          className="relative mx-1 flex h-8 flex-1 items-center gap-1 rounded-md bg-[#f0f0f4] px-1 focus-within:ring-2 focus-within:ring-[#0061e0] dark:bg-[#1c1b22]"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(address);
            addressInput.current?.blur();
          }}
        >
          <span
            aria-label={identity.label}
            title={identity.label}
            className={`grid h-6 shrink-0 place-items-center rounded px-1.5 opacity-80 ${security === "insecure" ? "text-xs" : ""}`}
          >
            {identity.icon}
          </span>
          {security === "insecure" && !editing && (
            <span className="-ml-1 shrink-0 text-xs text-fg-dim">Not Secure</span>
          )}
          <input
            ref={addressInput}
            aria-label="Address"
            value={address}
            spellCheck={false}
            placeholder="Search with DuckDuckGo or enter address"
            onChange={(e) => setAddress(e.target.value)}
            onFocus={(e) => {
              setEditing(true);
              setAddress(url === HOME_URL ? "" : url);
              requestAnimationFrame(() => e.target.select());
            }}
            onBlur={() => setEditing(false)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setAddress(url === HOME_URL ? "" : url);
                e.currentTarget.blur();
              }
            }}
            className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          />
          {active.zoom !== 1 && (
            <button
              type="button"
              title="Reset zoom (Ctrl+0)"
              onClick={() => setZoom(1)}
              className="shrink-0 rounded-full bg-black/10 px-2 py-0.5 text-xs hover:bg-black/15 dark:bg-white/15"
            >
              {Math.round(active.zoom * 100)}%
            </button>
          )}
          {url !== HOME_URL && (
            <button
              type="button"
              aria-label={bookmarked ? "Edit bookmark for this page" : "Bookmark this page"}
              aria-pressed={bookmarked}
              title={bookmarked ? "Edit bookmark (Ctrl+D)" : "Bookmark this page (Ctrl+D)"}
              onClick={toggleBookmark}
              className="grid size-6 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10"
            >
              <Star className={`size-4 ${bookmarked ? "fill-[#0061e0] text-[#0061e0]" : ""}`} />
            </button>
          )}
          {hint && (
            <span
              role="status"
              className="anim-pop absolute right-0 top-9 z-20 rounded-md bg-[#0061e0] px-3 py-1.5 text-sm text-white shadow-lg"
            >
              {hint}
            </span>
          )}
        </form>

        {isPrivate && (
          <span title="Private browsing" className="grid size-8 place-items-center text-[#8000d7] dark:text-[#c689ff]">
            <VenetianMask className="size-5" />
          </span>
        )}
        <MainMenu
          windowId={windowId}
          appId="firefox"
          side="inline"
          items={[
            { label: "New tab", shortcut: "Ctrl+T", action: () => addTab() },
            { label: "New window", shortcut: "Ctrl+N", action: () => openWindow(false) },
            { label: "New private window", shortcut: "Ctrl+Shift+P", action: () => openWindow(true) },
            { label: "Reopen closed tab", shortcut: "Ctrl+Shift+T", disabled: !closed.length, action: reopenTab },
            "separator",
            {
              label: bookmarked ? "Edit bookmark…" : "Bookmark current tab…",
              shortcut: "Ctrl+D",
              disabled: url === HOME_URL,
              action: toggleBookmark,
            },
            "separator",
            { label: "Zoom in", shortcut: "Ctrl++", action: () => setZoom(zoomStep(active.zoom, 1)) },
            { label: "Zoom out", shortcut: "Ctrl+-", action: () => setZoom(zoomStep(active.zoom, -1)) },
            { label: `Reset zoom (${Math.round(active.zoom * 100)}%)`, shortcut: "Ctrl+0", action: () => setZoom(1) },
          ]}
        />
      </div>

      {url === HOME_URL && bookmarks.length > 0 && (
        <BookmarksToolbar
          bookmarks={bookmarks}
          onOpen={navigate}
          onOpenInTab={(target) => addTab(newTab(normalizeUrl(target)))}
        />
      )}

      <div className="relative min-h-0 flex-1 overflow-hidden border-t border-black/10 bg-white">
        {/* Rendered in a stable order: moving an iframe in the DOM would reload it when tabs are reordered. */}
        {[...tabs]
          .sort((a, b) => a.id - b.id)
          .map((tab) => (
            <div
              key={tab.id}
              className="absolute inset-0"
              style={{ visibility: tab.id === active.id ? "visible" : "hidden" }}
            >
              {content(tab)}
            </div>
          ))}
      </div>
    </div>
  );
}

function BookmarksToolbar({
  bookmarks,
  onOpen,
  onOpenInTab,
}: {
  bookmarks: Bookmark[];
  onOpen: (url: string) => void;
  onOpenInTab: (url: string) => void;
}) {
  return (
    <nav
      aria-label="Bookmarks Toolbar"
      className="flex gap-1 overflow-hidden bg-white px-2 pb-1 text-xs dark:bg-[#2b2a33]"
    >
      {bookmarks.map((bookmark) => (
        <button
          key={bookmark.url}
          title={`${bookmark.title}\n${bookmark.url}`}
          className="flex max-w-40 shrink-0 items-center gap-1.5 truncate rounded px-2 py-1 hover:bg-black/5 dark:hover:bg-white/10"
          onClick={() => onOpen(bookmark.url)}
          onAuxClick={(event) => event.button === 1 && onOpenInTab(bookmark.url)}
          onContextMenu={(event) =>
            useOS.getState().openMenu(event, [
              { label: "Open in New Tab", action: () => onOpenInTab(bookmark.url) },
              "separator",
              {
                label: "Delete Bookmark",
                action: () => {
                  const { settings, setSetting } = useOS.getState();
                  setSetting(
                    "firefoxBookmarks",
                    settings.firefoxBookmarks.filter((other) => other.url !== bookmark.url),
                  );
                },
              },
            ])
          }
        >
          <Favicon url={bookmark.url} />
          <span className="truncate">{bookmark.title}</span>
        </button>
      ))}
    </nav>
  );
}
