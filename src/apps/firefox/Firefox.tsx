// Firefox 146 as Ubuntu ships it: tabs in the title bar (drag to reorder, right-click for more, Ctrl+Shift+T reopens a
// closed one), a navigation toolbar with the address bar (AddressBar.tsx), a bookmarks toolbar that shows on new tabs
// and the History and Bookmarks sidebar (Library.tsx). Each tab keeps its own history. Sites are shown in an <iframe>;
// Firefox's own pages and files of this computer come from pages.tsx. Private windows (Ctrl+Shift+P) remember nothing.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Refresh, VenetianMask, X } from "../../os/symbolic";
import { HeaderSlot, reorder, TabStrip } from "../../shell/chrome";
import { MainMenu, type ShortcutGroup } from "../../shell/adw";
import { isOnline } from "../../os/settings";
import { useOS, type MenuItem } from "../../os/store";
import type { AppProps } from "../registry";
import { AddressBar } from "./AddressBar";
import { Favicon } from "./Favicon";
import { Library, type Side } from "./Library";
import { BlockedPage, HomePage, LocalPage, OfflinePage, PreferencesPage } from "./pages";
import { fileUrl, HOME_URL, hostOf, isBlocked, normalizeUrl, PREFERENCES_URL, zoomStep, type Bookmark } from "./url";

type Tab = {
  id: number;
  stack: string[];
  index: number;
  reload: number;
  loading: boolean;
  zoom: number;
  /** Titles of the local pages in this tab, by address; a site keeps its title to itself. */
  titles: Record<string, string>;
};
let tabCounter = 0;
/** Only sites report when they have loaded. */
const loads = (url: string) => /^https?:/.test(url);
const newTab = (url = HOME_URL): Tab => ({
  id: ++tabCounter,
  stack: [url],
  index: 0,
  reload: 0,
  loading: loads(url),
  zoom: 1,
  titles: {},
});
const urlOf = (tab: Tab) => tab.stack[tab.index]!;
const NAMES: Record<string, string> = {
  [HOME_URL]: "New Tab",
  [PREFERENCES_URL]: "Settings",
  "about:blank": "New Tab",
};
const titleOf = (url: string) => NAMES[url] ?? hostOf(url);
const tabTitle = (tab: Tab) => tab.titles[urlOf(tab)] ?? titleOf(urlOf(tab));
export const PRIVATE_FLAG = "--private-window";
const HISTORY_LIMIT = 200;

/** Puts a visited page at the top of the history. */
function remember(url: string, title = titleOf(url)) {
  if (url.startsWith("about:")) return;
  const { settings, setSetting } = useOS.getState();
  const others = settings.firefoxHistory.filter((entry) => entry.url !== url);
  setSetting("firefoxHistory", [{ url, title, time: Date.now() }, ...others].slice(0, HISTORY_LIMIT));
}

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Tabs and Windows",
    shortcuts: [
      ["Ctrl+T", "New tab"],
      ["Ctrl+W", "Close tab"],
      ["Ctrl+Shift+T", "Reopen closed tab"],
      ["Ctrl+N", "New window"],
      ["Ctrl+Shift+P", "New private window"],
      ["Alt+1…8", "Go to tab"],
    ],
  },
  {
    title: "Pages",
    shortcuts: [
      ["Ctrl+L", "Address bar"],
      ["Alt+←", "Back"],
      ["Alt+→", "Forward"],
      ["Alt+Home", "Homepage"],
      ["Ctrl+R", "Reload"],
      ["Ctrl+D", "Bookmark page"],
      ["Ctrl+H", "History"],
      ["Ctrl+B", "Bookmarks"],
      ["Ctrl++", "Zoom in"],
      ["Ctrl+-", "Zoom out"],
    ],
  },
];

const toolbarButton = "btn btn-flat disabled:opacity-40";

export default function Firefox({ windowId, filePath, args = [] }: AppProps) {
  const isPrivate = args.includes(PRIVATE_FLAG);
  const wanted = filePath ? fileUrl(filePath) : args.find((arg) => !arg.startsWith("--"));
  const settings = useOS((state) => state.settings);
  const { firefoxBookmarks: bookmarks, firefoxEngine: engine } = settings;
  const homepage = isPrivate ? HOME_URL : normalizeUrl(settings.firefoxHome);
  const [tabs, setTabs] = useState<Tab[]>(() => [newTab(wanted ? normalizeUrl(wanted, engine) : homepage)]);
  const [activeId, setActiveId] = useState(tabs[0]!.id);
  const [forced, setForced] = useState<string[]>([]);
  const [closed, setClosed] = useState<Tab[]>([]);
  const [side, setSide] = useState<Side | null>(null);
  const [editingBookmark, setEditingBookmark] = useState(false);
  const addressInput = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const active = tabs.find((tab) => tab.id === activeId) ?? tabs[0]!;
  const url = urlOf(active);
  const bookmarked = bookmarks.some((bookmark) => bookmark.url === url);
  const online = isOnline(settings);

  const update = (patch: (tab: Tab) => Partial<Tab>, id = active.id) =>
    setTabs((all) => all.map((tab) => (tab.id === id ? { ...tab, ...patch(tab) } : tab)));
  const visited = (next: string) => !isPrivate && remember(next);
  const navigate = (text: string, id = active.id) => {
    const next = normalizeUrl(text, engine);
    visited(next);
    update(
      (tab) => ({ stack: [...tab.stack.slice(0, tab.index + 1), next], index: tab.index + 1, loading: loads(next) }),
      id,
    );
  };
  const go = (step: number) => {
    const target = active.index + step;
    if (target < 0 || target >= active.stack.length) return;
    update((tab) => ({ index: target, loading: loads(urlOf({ ...tab, index: target })) }));
  };
  const reload = () => update((tab) => ({ reload: tab.reload + 1, loading: loads(urlOf(tab)) }));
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
    addTab({ ...tab, id: ++tabCounter, loading: loads(urlOf(tab)) });
  };
  const openIn = (target: string, inTab: boolean) => {
    if (!inTab) return navigate(target);
    const next = normalizeUrl(target, engine);
    visited(next);
    addTab(newTab(next));
  };
  const selectTab = (index: number) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    if (tab) setActiveId(tab.id);
  };
  const openSettings = () => {
    const existing = tabs.find((tab) => urlOf(tab) === PREFERENCES_URL);
    if (existing) setActiveId(existing.id);
    else openIn(PREFERENCES_URL, true);
  };
  const toggleSide = (next: Side) => setSide(side === next ? null : next);
  const editBookmark = () => url !== HOME_URL && setEditingBookmark(true);
  const setZoom = (zoom: number) => update(() => ({ zoom }));
  const openWindow = (privateWindow: boolean) =>
    useOS.getState().openApp("firefox", { newWindow: true, args: privateWindow ? [PRIVATE_FLAG] : [] });

  useEffect(() => {
    useOS.getState().patchWindow(windowId, {
      title: `${tabTitle(active)} — ${isPrivate ? "Mozilla Firefox Private Browsing" : "Mozilla Firefox"}`,
    });
  }, [active, windowId, isPrivate]);
  // Another app handed us a page: the first one is already open, later ones get their own tab.
  const receive = useEffectEvent((next: string) => {
    const target = normalizeUrl(next, engine);
    if (target === url) visited(target);
    else openIn(target, true);
  });
  useEffect(() => {
    if (wanted) receive(wanted);
  }, [wanted]);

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
      [event.altKey && event.key === "Home", () => navigate(homepage)],
      [ctrl && key === "d", editBookmark],
      [ctrl && key === "h", () => toggleSide("history")],
      [ctrl && key === "b", () => toggleSide("bookmarks")],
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
      [event.key === "Escape" && active.loading, () => update(() => ({ loading: false }))],
    ];
    const match = shortcuts.find(([matches]) => matches);
    if (!match || event.defaultPrevented) return;
    event.preventDefault();
    match[1]();
  }

  function tabMenu(tab: Tab): MenuItem[] {
    const index = tabs.indexOf(tab);
    const target = urlOf(tab);
    const known = bookmarks.some((bookmark) => bookmark.url === target);
    const keep = (kept: (other: Tab, at: number) => boolean) => () => {
      const gone = tabs.filter((other, at) => !kept(other, at));
      setClosed((stack) => [...stack, ...gone].slice(-10));
      setTabs(tabs.filter(kept));
      setActiveId(tab.id);
    };
    return [
      { label: "New Tab", action: () => addTab() },
      "separator",
      {
        label: "Reload Tab",
        action: () => update((current) => ({ reload: current.reload + 1, loading: loads(target) }), tab.id),
      },
      { label: "Duplicate Tab", action: () => addTab({ ...tab, id: ++tabCounter, loading: loads(target) }) },
      "separator",
      {
        label: "Bookmark Tab…",
        disabled: target === HOME_URL || known,
        action: () =>
          useOS.getState().setSetting("firefoxBookmarks", [...bookmarks, { title: tabTitle(tab), url: target }]),
      },
      {
        label: "Move Tab to New Window",
        disabled: tabs.length < 2,
        action: () => {
          closeTab(tab.id);
          const flags = isPrivate ? [PRIVATE_FLAG] : [];
          useOS.getState().openApp("firefox", { newWindow: true, args: [...flags, target] });
        },
      },
      "separator",
      { label: "Close Tab", action: () => closeTab(tab.id) },
      { label: "Close Tabs to Right", disabled: index === tabs.length - 1, action: keep((_, at) => at <= index) },
      { label: "Close Other Tabs", disabled: tabs.length < 2, action: keep((other) => other.id === tab.id) },
      { label: "Reopen Closed Tab", disabled: !closed.length, action: reopenTab },
    ];
  }

  const content = (tab: Tab) => {
    const tabUrl = urlOf(tab);
    if (tabUrl === HOME_URL) return <HomePage onGo={navigate} isPrivate={isPrivate} />;
    if (tabUrl === PREFERENCES_URL) return <PreferencesPage />;
    if (tabUrl.startsWith("about:")) return null;
    if (tabUrl.startsWith("file:"))
      return (
        <LocalPage
          key={`${tabUrl}-${tab.reload}`}
          url={tabUrl}
          onOpen={openIn}
          onTitle={(title) => {
            update((current) => ({ titles: { ...current.titles, [tabUrl]: title } }), tab.id);
            if (!isPrivate) remember(tabUrl, title);
          }}
        />
      );
    if (!online && tab.loading) return <OfflinePage url={tabUrl} onRetry={reload} />;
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

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="flex h-full flex-col bg-[#f0f0f4] text-[#15141a] outline-none dark:bg-[#1c1b22] dark:text-white"
    >
      <HeaderSlot windowId={windowId}>
        <TabStrip
          tabs={tabs}
          active={active.id}
          onSelect={setActiveId}
          onClose={closeTab}
          onAdd={() => addTab()}
          onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
          className="flex-1 pr-10 [&>[role=tab]]:justify-start"
          menu={tabMenu}
          title={(tab) => <span className="block truncate text-left font-normal">{tabTitle(tab)}</span>}
          icon={(tab) =>
            tab.loading && online ? (
              <Refresh className="size-3.5 shrink-0 animate-spin" />
            ) : (
              <Favicon url={urlOf(tab)} />
            )
          }
        />
      </HeaderSlot>

      <div
        role="toolbar"
        aria-label="Navigation"
        data-grip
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
            <Refresh className="size-4" />
          </button>
        )}

        <AddressBar
          url={url}
          title={tabTitle(active)}
          tabs={tabs
            .filter((tab) => tab.id !== active.id)
            .map((tab) => ({ id: tab.id, url: urlOf(tab), title: tabTitle(tab) }))}
          zoom={active.zoom}
          isPrivate={isPrivate}
          inputRef={addressInput}
          editingBookmark={editingBookmark}
          setEditingBookmark={setEditingBookmark}
          onLeave={() => root.current?.focus()}
          onGo={navigate}
          onSwitch={setActiveId}
          onResetZoom={() => setZoom(1)}
        />

        {isPrivate && (
          <span title="Private browsing" className="grid size-8 place-items-center text-[#8000d7] dark:text-[#c689ff]">
            <VenetianMask className="size-5" />
          </span>
        )}
        <MainMenu
          windowId={windowId}
          appId="firefox"
          side="inline"
          shortcuts={SHORTCUTS}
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
              action: editBookmark,
            },
            {
              label: "Bookmarks",
              shortcut: "Ctrl+B",
              checked: side === "bookmarks",
              action: () => toggleSide("bookmarks"),
            },
            { label: "History", shortcut: "Ctrl+H", checked: side === "history", action: () => toggleSide("history") },
            "separator",
            { label: "Zoom in", shortcut: "Ctrl++", action: () => setZoom(zoomStep(active.zoom, 1)) },
            { label: "Zoom out", shortcut: "Ctrl+-", action: () => setZoom(zoomStep(active.zoom, -1)) },
            { label: `Reset zoom (${Math.round(active.zoom * 100)}%)`, shortcut: "Ctrl+0", action: () => setZoom(1) },
            "separator",
            { label: "Settings", action: openSettings },
          ]}
        />
      </div>

      {url === HOME_URL && bookmarks.length > 0 && (
        <BookmarksToolbar bookmarks={bookmarks} onOpen={navigate} onOpenInTab={(target) => openIn(target, true)} />
      )}

      <div className="flex min-h-0 flex-1 border-t border-black/10">
        {side && <Library side={side} setSide={setSide} onOpen={openIn} />}
        <div className="relative min-w-0 flex-1 overflow-hidden bg-white">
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
