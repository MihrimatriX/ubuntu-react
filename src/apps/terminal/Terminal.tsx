// GNOME Terminal 3.52: one TermSession per tab (Ctrl+Shift+T / +, Ctrl+Shift+W closes). Sessions live in a
// ref, so minimizing or switching tabs never loses scrollback; a ResizeObserver refits the active tab. The
// header has Find (Ctrl+Shift+F) and the ☰ menu (zoom, Read-Only, Preferences); the profile — color scheme,
// font size, cursor shape and blinking — is persisted and applied to every open tab at once.
import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Plus, Search, X } from "lucide-react";
import "@xterm/xterm/css/xterm.css";
import { HOME } from "../../os/fs";
import { useOS, type MenuItem } from "../../os/store";
import { HeaderSlot, reorder, TabStrip } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { SCHEMES, TermSession, type SchemeId, type TermPrefs } from "./session";
import { MainMenu, PrefGroup, PrefRow, type ShortcutGroup } from "../../shell/adw";
import { Switch } from "../../shell/chrome";

let tabCounter = 0;
const FONT = '15px "Ubuntu Mono"';
const MIN_FONT = 8;
const MAX_FONT = 36;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Tabs and Windows",
    shortcuts: [
      ["Ctrl+Shift+T", "New tab"],
      ["Ctrl+Shift+W", "Close tab"],
      ["Ctrl+Shift+N", "New window"],
      ["Ctrl+PageUp", "Previous tab"],
      ["Ctrl+PageDown", "Next tab"],
    ],
  },
  {
    title: "View",
    shortcuts: [
      ["Ctrl+Shift+F", "Find"],
      ["Ctrl++", "Zoom in"],
      ["Ctrl+-", "Zoom out"],
      ["Ctrl+0", "Normal size"],
    ],
  },
  {
    title: "Shell",
    shortcuts: [
      ["Ctrl+Shift+C", "Copy selection"],
      ["Ctrl+Shift+V", "Paste"],
      ["Ctrl+C", "Interrupt"],
      ["Ctrl+L", "Clear screen"],
      ["Ctrl+U", "Delete to start of line"],
      ["Tab", "Complete"],
      ["↑", "Previous command"],
    ],
  },
];

export default function TerminalApp({ windowId, args }: AppProps) {
  const host = useOS((state) => state.settings.deviceName);
  const settings = useOS((state) => state.settings);
  const prefs: TermPrefs = {
    scheme: (settings.termScheme in SCHEMES ? settings.termScheme : "yaru") as SchemeId,
    fontSize: settings.termFontSize,
    cursor: settings.termCursor,
    blink: settings.termBlink,
  };
  const prefsKey = JSON.stringify(prefs);
  const [tabs, setTabs] = useState(() => [{ id: ++tabCounter, title: `ubuntu@${host}: ~` }]);
  const [search, setSearch] = useState<{ query: string; matchCase: boolean; missing: boolean } | null>(null);
  const [readOnly, setReadOnly] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [active, setActive] = useState(tabs[0]!.id);
  // xterm measures the cell size once; opening it before Ubuntu Mono has loaded misaligns every column.
  const [fontReady, setFontReady] = useState(() => document.fonts.check(FONT));
  useEffect(() => {
    if (!fontReady)
      Promise.all([document.fonts.load(FONT), document.fonts.load(`bold ${FONT}`)]).finally(() => setFontReady(true));
  }, [fontReady]);
  const sessions = useRef(new Map<number, TermSession>());
  const hosts = useRef(new Map<number, HTMLDivElement>());
  const container = useRef<HTMLDivElement>(null);

  const addTab = () => {
    const id = ++tabCounter;
    setTabs((current) => [...current, { id, title: `ubuntu@${host}: ~` }]);
    setActive(id);
  };
  const closeTab = (id: number) => {
    sessions.current.get(id)?.dispose();
    sessions.current.delete(id);
    setTabs((current) => {
      const rest = current.filter((tab) => tab.id !== id);
      if (!rest.length) useOS.getState().closeWindow(windowId);
      else setActive((current) => (current === id ? rest.at(-1)!.id : current));
      return rest;
    });
  };

  // Create a session for every tab host that does not have one yet.
  useEffect(() => {
    if (!fontReady) return;
    for (const tab of tabs) {
      const element = hosts.current.get(tab.id);
      if (!element || sessions.current.has(tab.id)) continue;
      const session = new TermSession(
        element,
        args?.[0] ?? HOME,
        {
          onTitle: (title) => setTabs((current) => current.map((t) => (t.id === tab.id ? { ...t, title } : t))),
          onExit: () => closeTab(tab.id),
        },
        prefs,
      );
      session.term.options.disableStdin = readOnly;
      session.term.attachCustomKeyEventHandler((event) => (event.type === "keydown" ? !keys.current(event) : true));
      sessions.current.set(tab.id, session);
    }
  });

  useEffect(() => {
    const session = sessions.current.get(active);
    session?.resize();
    session?.term.focus();
    useOS.getState().patchWindow(windowId, { title: tabs.find((tab) => tab.id === active)?.title ?? "Terminal" });
  }, [active, tabs, windowId]);

  useEffect(() => {
    const observer = new ResizeObserver(() => sessions.current.get(active)?.resize());
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, [active]);

  useEffect(() => () => sessions.current.forEach((session) => session.dispose()), []);

  const activeSession = () => sessions.current.get(active);
  const paste = () =>
    navigator.clipboard
      ?.readText()
      .then((text) => activeSession()?.term.paste(text))
      .catch(() => undefined);
  const zoom = (step: number) => {
    const size = step ? Math.min(Math.max(prefs.fontSize + step, MIN_FONT), MAX_FONT) : 15;
    useOS.getState().setSetting("termFontSize", size);
  };
  const cycleTab = (step: number) => {
    const index = tabs.findIndex((tab) => tab.id === active);
    setActive(tabs[(index + step + tabs.length) % tabs.length]!.id);
  };
  const find = (query: string, backwards = false, matchCase = search?.matchCase ?? false) => {
    const found = activeSession()?.find(query, { backwards, matchCase }) ?? false;
    setSearch({ query, matchCase, missing: !!query && !found });
  };
  const closeSearch = () => {
    activeSession()?.resetFind();
    setSearch(null);
    activeSession()?.term.focus();
  };

  /** GNOME Terminal's keybindings; returns true when the key was handled (xterm then ignores it). */
  const keys = useRef<(event: KeyboardEvent) => boolean>(() => false);
  keys.current = (event) => {
    if (!event.ctrlKey || event.altKey) return false;
    const shift: Record<string, () => void> = {
      KeyT: addTab,
      KeyW: () => closeTab(active),
      KeyN: () => useOS.getState().openApp("terminal", { newWindow: true }),
      KeyC: () => navigator.clipboard?.writeText(activeSession()?.term.getSelection() ?? ""),
      KeyV: paste,
      KeyF: () => setSearch({ query: search?.query ?? "", matchCase: search?.matchCase ?? false, missing: false }),
    };
    const plain: Record<string, () => void> = {
      Equal: () => zoom(1),
      NumpadAdd: () => zoom(1),
      Minus: () => zoom(-1),
      NumpadSubtract: () => zoom(-1),
      Digit0: () => zoom(0),
      PageUp: () => cycleTab(-1),
      PageDown: () => cycleTab(1),
    };
    const action = event.shiftKey
      ? (shift[event.code] ?? (event.code === "Equal" ? plain.Equal : undefined))
      : plain[event.code];
    if (!action) return false;
    event.preventDefault();
    action();
    return true;
  };

  useEffect(() => {
    sessions.current.forEach((session) => session.applyPrefs(prefs));
  }, [prefsKey]);
  useEffect(() => {
    sessions.current.forEach((session) => (session.term.options.disableStdin = readOnly));
  }, [readOnly]);

  function terminalMenu(): MenuItem[] {
    const term = sessions.current.get(active)?.term;
    const selection = term?.getSelection() ?? "";
    return [
      {
        label: "Copy",
        shortcut: "Shift+Ctrl+C",
        disabled: !selection,
        action: () => navigator.clipboard?.writeText(selection),
      },
      { label: "Paste", shortcut: "Shift+Ctrl+V", disabled: readOnly, action: paste },
      { label: "Select All", action: () => term?.selectAll() },
      "separator",
      { label: "New Tab", shortcut: "Shift+Ctrl+T", action: addTab },
      {
        label: "New Window",
        shortcut: "Shift+Ctrl+N",
        action: () => useOS.getState().openApp("terminal", { newWindow: true }),
      },
      "separator",
      { label: "Read-Only", checked: readOnly, action: () => setReadOnly(!readOnly) },
      { label: "Preferences", action: () => setShowPrefs(true) },
    ];
  }

  return (
    <div className="relative flex h-full flex-col" style={{ background: SCHEMES[prefs.scheme].background }}>
      <HeaderSlot windowId={windowId}>
        <button aria-label="New Tab" title="New Tab (Ctrl+Shift+T)" className="btn btn-flat" onClick={addTab}>
          <Plus className="size-4" />
        </button>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <button
          aria-label="Find"
          title="Find (Ctrl+Shift+F)"
          aria-pressed={search !== null}
          className={`btn btn-flat ${search ? "!bg-hover" : ""}`}
          onClick={() => (search ? closeSearch() : setSearch({ query: "", matchCase: false, missing: false }))}
        >
          <Search className="size-4" />
        </button>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="terminal"
        shortcuts={SHORTCUTS}
        items={[
          {
            label: "New Window",
            shortcut: "Shift+Ctrl+N",
            action: () => useOS.getState().openApp("terminal", { newWindow: true }),
          },
          "separator",
          { label: "Zoom In", shortcut: "Ctrl++", action: () => zoom(1) },
          {
            label: `Normal Size (${Math.round((prefs.fontSize / 15) * 100)}%)`,
            shortcut: "Ctrl+0",
            action: () => zoom(0),
          },
          { label: "Zoom Out", shortcut: "Ctrl+-", action: () => zoom(-1) },
          "separator",
          {
            label: "Find…",
            shortcut: "Shift+Ctrl+F",
            action: () => setSearch({ query: "", matchCase: false, missing: false }),
          },
          { label: "Read-Only", checked: readOnly, action: () => setReadOnly(!readOnly) },
          "separator",
          { label: "Preferences", action: () => setShowPrefs(true) },
        ]}
      />
      {tabs.length > 1 && (
        <TabStrip
          tabs={tabs}
          active={active}
          title={(tab) => tab.title}
          onSelect={setActive}
          onClose={closeTab}
          onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
          className="bg-header p-1 text-fg [&>[role=tab]]:max-w-none"
        />
      )}
      {search && (
        <div className="flex shrink-0 items-center justify-center gap-1 border-b border-line bg-header px-2 py-1.5 text-fg">
          <input
            autoFocus
            aria-label="Find"
            placeholder="Find"
            value={search.query}
            className={`field w-72 ${search.missing ? "ring-2 ring-[#c01c28]" : ""}`}
            onChange={(e) => find(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") find(search.query, e.shiftKey);
              if (e.key === "Escape") closeSearch();
            }}
          />
          <button
            aria-label="Find Previous"
            title="Find Previous (Shift+Enter)"
            className="btn btn-flat"
            onClick={() => find(search.query, true)}
          >
            <ChevronUp className="size-4" />
          </button>
          <button
            aria-label="Find Next"
            title="Find Next (Enter)"
            className="btn btn-flat"
            onClick={() => find(search.query)}
          >
            <ChevronDown className="size-4" />
          </button>
          <label className="ml-2 flex items-center gap-1.5 text-sm">
            <input
              type="checkbox"
              className="accent-accent"
              checked={search.matchCase}
              onChange={(e) => find(search.query, false, e.target.checked)}
            />
            Match Case
          </label>
          <button aria-label="Close Find" className="btn btn-flat ml-auto" onClick={closeSearch}>
            <X className="size-4" />
          </button>
        </div>
      )}
      <div
        ref={container}
        onPointerDown={() => setTimeout(() => sessions.current.get(active)?.term.focus())}
        className="relative min-h-0 flex-1"
        onContextMenu={(e) => useOS.getState().openMenu(e, terminalMenu())}
      >
        {/* Stable order, so reordering tabs never moves a live terminal in the DOM. */}
        {[...tabs]
          .sort((a, b) => a.id - b.id)
          .map((tab) => (
            <div
              key={tab.id}
              ref={(el) => {
                if (el) hosts.current.set(tab.id, el);
              }}
              className="absolute inset-0 py-1 pl-2"
              style={{ visibility: tab.id === active ? "visible" : "hidden" }}
            />
          ))}
      </div>
      {showPrefs && <Preferences prefs={prefs} onClose={() => setShowPrefs(false)} />}
    </div>
  );
}

const CURSORS: [TermPrefs["cursor"], string][] = [
  ["block", "Block"],
  ["bar", "I-Beam"],
  ["underline", "Underline"],
];

/** GNOME Terminal's profile preferences: Text (font size, cursor) and Colors (built-in schemes). */
function Preferences({ prefs, onClose }: { prefs: TermPrefs; onClose: () => void }) {
  const set = useOS.getState().setSetting;
  return (
    <div
      className="absolute inset-0 z-50 grid place-items-center bg-black/40 p-4 text-fg"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        role="dialog"
        aria-label="Preferences"
        className="anim-pop flex max-h-full w-full max-w-[520px] flex-col overflow-hidden rounded-xl bg-window shadow-2xl"
      >
        <header className="relative flex h-[46px] shrink-0 items-center justify-center border-b border-line bg-header">
          <span className="text-sm font-bold">Preferences — Unnamed</span>
          <button autoFocus aria-label="Close" className="btn btn-flat absolute right-2" onClick={onClose}>
            <X className="size-4" />
          </button>
        </header>
        <div className="overflow-y-auto p-6">
          <PrefGroup title="Text">
            <PrefRow title="Font Size" subtitle="Ubuntu Mono">
              <input
                type="number"
                aria-label="Font Size"
                min={MIN_FONT}
                max={MAX_FONT}
                value={prefs.fontSize}
                className="field w-20"
                onChange={(e) => {
                  const size = Number(e.target.value);
                  if (size >= MIN_FONT && size <= MAX_FONT) set("termFontSize", size);
                }}
              />
            </PrefRow>
            <PrefRow title="Cursor Shape">
              <select
                aria-label="Cursor Shape"
                className="field"
                value={prefs.cursor}
                onChange={(e) => set("termCursor", e.target.value as TermPrefs["cursor"])}
              >
                {CURSORS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </PrefRow>
            <PrefRow title="Cursor Blinking">
              <Switch label="Cursor Blinking" checked={prefs.blink} onChange={(value) => set("termBlink", value)} />
            </PrefRow>
          </PrefGroup>
          <PrefGroup title="Colors" description="Built-in schemes">
            {(Object.keys(SCHEMES) as SchemeId[]).map((id) => (
              <PrefRow
                key={id}
                title={SCHEMES[id].label}
                onActivate={() => set("termScheme", id)}
                prefix={
                  <span
                    className="grid size-8 place-items-center rounded-md border border-line font-mono text-xs"
                    style={{ background: SCHEMES[id].background, color: SCHEMES[id].foreground }}
                  >
                    $_
                  </span>
                }
                suffix={prefs.scheme === id ? <span className="text-sm font-bold text-accent">✓</span> : undefined}
              />
            ))}
          </PrefGroup>
        </div>
      </div>
    </div>
  );
}
