// Text Editor (GNOME Text Editor 46): one CodeMirror view per tab, all kept mounted so undo history survives.
// A tab is dirty while its doc differs from the last saved Text; the title shows "•" and closing asks first
// (saveHandlers). Clean tabs reload when their file changes on disk (e.g. from Terminal). The header has the
// "Open" popover with recent documents, a title with the folder as subtitle, "Save" and the ☰ menu with
// Save As, Discard Changes and a Preferences sheet (line numbers, current line, wrapping, right margin).
import { useEffect, useRef, useState } from "react";
import type { EditorView } from "@codemirror/view";
import type { Text } from "@codemirror/state";
import { ChevronDown, Plus, X } from "lucide-react";
import { basename, dirname, read, write, HOME } from "../../os/fs";
import { tryFs, useOS } from "../../os/store";
import { FilePicker } from "../../shell/FilePicker";
import { Dialog, HeaderSlot, saveHandlers, reorder, TabStrip } from "../../shell/chrome";
import type { Fs } from "../../os/fs";
import type { AppProps } from "../registry";
import { createEditor, languageName, prefsFor, prefsSlot, themeFor, themeSlot, type EditorPrefs } from "./cm";
import { MainMenu, PrefGroup, PrefRow, toast, type ShortcutGroup } from "../../shell/adw";
import { Switch } from "../../shell/chrome";

type Tab = { id: number; path: string | null; dirty: boolean };
type Doc = { view: EditorView; saved: Text };
let tabCounter = 0;
const RECENT_LIMIT = 8;

/** Recently modified text files in the home folder, newest first (the "Open" popover). */
export const recentDocuments = (fs: Fs) =>
  Object.entries(fs)
    .filter(
      ([path, node]) =>
        node.type === "file" &&
        path.startsWith(`${HOME}/`) &&
        !path.includes("/.") &&
        (node.mime?.startsWith("text/") || node.mime === "application/json"),
    )
    .sort(([, a], [, b]) => b.mtime - a.mtime)
    .slice(0, RECENT_LIMIT)
    .map(([path]) => path);

const PREF_KEYS = {
  lineNumbers: "editorLineNumbers",
  highlightLine: "editorHighlightLine",
  wrap: "editorWrap",
  rightMargin: "editorRightMargin",
} as const;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Documents",
    shortcuts: [
      ["Ctrl+O", "Open"],
      ["Ctrl+T", "New tab"],
      ["Ctrl+W", "Close tab"],
      ["Ctrl+S", "Save"],
      ["Ctrl+Shift+S", "Save as"],
      ["Ctrl+,", "Preferences"],
    ],
  },
  {
    title: "Editing",
    shortcuts: [
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+F", "Find"],
      ["Ctrl+H", "Find and replace"],
    ],
  },
];

export default function TextEditor({ windowId, filePath }: AppProps) {
  const dark = useOS((state) => state.settings.theme === "dark");
  const settings = useOS((state) => state.settings);
  const prefs: EditorPrefs = {
    lineNumbers: settings.editorLineNumbers,
    highlightLine: settings.editorHighlightLine,
    wrap: settings.editorWrap,
    rightMargin: settings.editorRightMargin,
  };
  const prefsKey = JSON.stringify(prefs);
  const [showPrefs, setShowPrefs] = useState(false);
  const fs = useOS((state) => state.fs);
  const [tabs, setTabs] = useState<Tab[]>(() => [{ id: ++tabCounter, path: filePath ?? null, dirty: false }]);
  const [active, setActive] = useState(tabs[0]!.id);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [picker, setPicker] = useState<null | { mode: "open" | "save"; tab?: number }>(null);
  const [closing, setClosing] = useState<Tab | null>(null);
  const docs = useRef(new Map<number, Doc>());
  const hosts = useRef(new Map<number, HTMLDivElement>());
  const commands = useRef<Record<string, () => boolean>>({});
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0]!;

  const patchTab = (id: number, patch: Partial<Tab>) =>
    setTabs((all) => all.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)));
  const openTab = (path: string | null) => {
    const existing = tabs.find((tab) => tab.path && tab.path === path);
    if (existing) return setActive(existing.id);
    const id = ++tabCounter;
    setTabs((all) => [...all, { id, path, dirty: false }]);
    setActive(id);
  };
  const closeTab = (id: number, force = false) => {
    const tab = tabs.find((candidate) => candidate.id === id);
    if (tab?.dirty && !force) return setClosing(tab);
    docs.current.get(id)?.view.destroy();
    docs.current.delete(id);
    const rest = tabs.filter((candidate) => candidate.id !== id);
    if (!rest.length) return useOS.getState().closeWindow(windowId);
    setTabs(rest);
    if (id === active) setActive(rest.at(-1)!.id);
  };

  /** Saves a tab to `path` (or its own path); untitled tabs open the Save As picker and report false. */
  function save(id: number, path = tabs.find((tab) => tab.id === id)?.path): boolean {
    const doc = docs.current.get(id);
    if (!doc) return false;
    if (!path) {
      setPicker({ mode: "save", tab: id });
      return false;
    }
    if (!tryFs((next) => write(next, path, doc.view.state.doc.toString()), "Save")) return false;
    doc.saved = doc.view.state.doc;
    patchTab(id, { path, dirty: false });
    return true;
  }

  const handled = (action: () => void) => () => {
    action();
    return true;
  };
  commands.current = {
    "Mod-s": () => save(active),
    "Mod-Shift-s": handled(() => setPicker({ mode: "save", tab: active })),
    "Mod-o": handled(() => setPicker({ mode: "open" })),
    "Mod-t": handled(() => openTab(null)),
    "Mod-w": handled(() => closeTab(active)),
    "Mod-,": handled(() => setShowPrefs(true)),
  };

  /** Throws away unsaved edits in the active tab (reloads the saved text). */
  const discardChanges = () => {
    const doc = docs.current.get(active);
    if (!doc || !current.dirty) return;
    doc.view.dispatch({ changes: { from: 0, to: doc.view.state.doc.length, insert: doc.saved.toString() } });
    patchTab(active, { dirty: false });
    toast(windowId, "Changes discarded");
  };

  // Mount a CodeMirror view for each new tab.
  useEffect(() => {
    for (const tab of tabs) {
      const host = hosts.current.get(tab.id);
      if (!host || docs.current.has(tab.id)) continue;
      const text = tab.path && useOS.getState().fs[tab.path] ? read(useOS.getState().fs, tab.path) : "";
      const view = createEditor(host, text, tab.path, dark, prefs, {
        commands: Object.fromEntries(Object.keys(commands.current).map((key) => [key, () => commands.current[key]!()])),
        onUpdate: (updated) => {
          const doc = docs.current.get(tab.id);
          const head = updated.state.selection.main.head;
          const line = updated.state.doc.lineAt(head);
          setCursor({ line: line.number, col: head - line.from + 1 });
          if (doc) patchTab(tab.id, { dirty: !updated.state.doc.eq(doc.saved) });
        },
      });
      docs.current.set(tab.id, { view, saved: view.state.doc });
    }
  });

  useEffect(() => {
    docs.current.forEach(({ view }) => view.dispatch({ effects: themeSlot.reconfigure(themeFor(dark)) }));
  }, [dark]);
  useEffect(() => {
    docs.current.forEach(({ view }) => view.dispatch({ effects: prefsSlot.reconfigure(prefsFor(prefs)) }));
  }, [prefsKey]);
  useEffect(() => {
    docs.current.get(active)?.view.focus();
  }, [active]);
  useEffect(() => () => docs.current.forEach(({ view }) => view.destroy()), []);
  useEffect(() => {
    if (filePath) openTab(filePath);
  }, [filePath]);

  // Reload clean tabs whose file changed elsewhere.
  useEffect(() => {
    for (const tab of tabs) {
      const doc = docs.current.get(tab.id);
      const node = tab.path ? fs[tab.path] : undefined;
      if (!doc || tab.dirty || node?.type !== "file" || node.content === doc.view.state.doc.toString()) continue;
      doc.view.dispatch({ changes: { from: 0, to: doc.view.state.doc.length, insert: node.content ?? "" } });
      doc.saved = doc.view.state.doc;
      patchTab(tab.id, { dirty: false });
    }
  }, [fs]);

  const anyDirty = tabs.some((tab) => tab.dirty);
  useEffect(() => {
    useOS
      .getState()
      .patchWindow(windowId, { title: current.path ? basename(current.path) : "New Document", dirty: anyDirty });
    saveHandlers.set(windowId, () => tabs.every((tab) => !tab.dirty || save(tab.id)));
    return () => void saveHandlers.delete(windowId);
  }, [current.path, anyDirty, windowId, tabs]);

  const pickerDir = current.path ? dirname(current.path) : `${HOME}/Documents`;
  return (
    <div className="flex h-full flex-col bg-view">
      <HeaderSlot windowId={windowId}>
        <button
          className="btn"
          title="Open a File (Ctrl+O)"
          onClick={(e) =>
            useOS.getState().openPopover(
              e.currentTarget,
              [
                ...recentDocuments(fs).map((path) => ({
                  label: `${basename(path)}  —  ${dirname(path).replace(HOME, "~")}`,
                  action: () => openTab(path),
                })),
                ...(recentDocuments(fs).length ? (["separator"] as const) : []),
                { label: "Browse Files…", shortcut: "Ctrl+O", action: () => setPicker({ mode: "open" }) },
              ],
              "start",
            )
          }
        >
          Open
          <ChevronDown className="size-4" />
        </button>
        <button aria-label="New Tab" title="New Tab (Ctrl+T)" className="btn btn-flat" onClick={() => openTab(null)}>
          <Plus className="size-4" />
        </button>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="center">
        <div className="pointer-events-none flex min-w-0 flex-col items-center leading-tight">
          <span className="max-w-full truncate text-sm font-bold">
            {current.dirty ? "• " : ""}
            {current.path ? basename(current.path) : "New Document"}
          </span>
          <span className="max-w-full truncate text-xs text-fg-dim">
            {current.path ? dirname(current.path).replace(HOME, "~") : "Draft"}
          </span>
        </div>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <button className="btn" title="Save (Ctrl+S)" onClick={() => save(active)}>
          Save
        </button>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="text-editor"
        shortcuts={SHORTCUTS}
        items={[
          {
            label: "New Window",
            action: () => useOS.getState().openApp("text-editor", { newWindow: true }),
          },
          "separator",
          { label: "Save As…", shortcut: "Ctrl+Shift+S", action: () => setPicker({ mode: "save", tab: active }) },
          { label: "Discard Changes", disabled: !current.dirty, action: discardChanges },
          "separator",
          { label: "Preferences", shortcut: "Ctrl+,", action: () => setShowPrefs(true) },
        ]}
      />
      {tabs.length > 1 && (
        <TabStrip
          tabs={tabs}
          active={active}
          onSelect={setActive}
          onClose={closeTab}
          onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
          className="border-b border-line bg-header p-1 [&>[role=tab]]:max-w-none"
          title={(tab) => `${tab.dirty ? "• " : ""}${tab.path ? basename(tab.path) : "New Document"}`}
        />
      )}
      <div className="relative min-h-0 flex-1">
        {[...tabs]
          .sort((a, b) => a.id - b.id)
          .map((tab) => (
            <div
              key={tab.id}
              ref={(el) => {
                if (el) hosts.current.set(tab.id, el);
              }}
              className="absolute inset-0"
              style={{ display: tab.id === active ? "block" : "none" }}
            />
          ))}
      </div>
      <footer className="flex justify-end gap-6 border-t border-line bg-window px-3 py-1 text-xs text-fg-dim">
        <span>{languageName(current.path)}</span>
        <span>
          Ln {cursor.line}, Col {cursor.col}
        </span>
      </footer>
      {showPrefs && <Preferences prefs={prefs} onClose={() => setShowPrefs(false)} />}
      {closing && (
        <Dialog
          title="Save Changes?"
          body={`“${closing.path ? basename(closing.path) : "New Document"}” contains unsaved changes. Changes which are not saved will be permanently lost.`}
          onCancel={() => setClosing(null)}
          actions={[
            {
              label: "Discard",
              style: "danger",
              run: () => {
                setClosing(null);
                closeTab(closing.id, true);
              },
            },
            {
              label: "Save",
              style: "accent",
              run: () => {
                setClosing(null);
                if (save(closing.id)) closeTab(closing.id, true);
              },
            },
          ]}
        />
      )}
      {picker && (
        <FilePicker
          mode={picker.mode}
          title={picker.mode === "open" ? "Open File" : "Save As"}
          initialDir={pickerDir}
          initialName={current.path ? basename(current.path) : "Untitled Document.txt"}
          accept={(mime) => mime.startsWith("text/") || mime === "application/json"}
          onCancel={() => setPicker(null)}
          onPick={(path) => {
            setPicker(null);
            if (picker.mode === "open") openTab(path);
            else save(picker.tab ?? active, path);
          }}
        />
      )}
    </div>
  );
}

/** GNOME Text Editor's Preferences, as a sheet over the window; every switch applies at once and persists. */
function Preferences({ prefs, onClose }: { prefs: EditorPrefs; onClose: () => void }) {
  const theme = useOS((state) => state.settings.theme);
  const rows: [keyof EditorPrefs, string, string][] = [
    ["lineNumbers", "Display Line Numbers", "Show line numbers next to each line"],
    ["highlightLine", "Highlight Current Line", "Make the current line stand out"],
    ["rightMargin", "Display Right Margin", "Show a margin at 80 characters"],
    ["wrap", "Text Wrapping", "Wrap long lines to fit the window"],
  ];
  return (
    <div
      className="absolute inset-0 z-50 grid place-items-center bg-black/40 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        role="dialog"
        aria-label="Preferences"
        className="anim-pop flex max-h-full w-full max-w-[480px] flex-col overflow-hidden rounded-xl bg-window text-fg shadow-2xl"
      >
        <header className="relative flex h-[46px] shrink-0 items-center border-b border-line bg-header px-2">
          <span className="flex-1 text-center text-sm font-bold">Preferences</span>
          <button autoFocus aria-label="Close" className="btn btn-flat absolute right-2" onClick={onClose}>
            <X className="size-4" />
          </button>
        </header>
        <div className="overflow-y-auto p-6">
          <PrefGroup title="Appearance">
            <PrefRow title="Style" subtitle="Follows the system’s Dark Style">
              <span className="text-sm capitalize text-fg-dim">{theme}</span>
            </PrefRow>
          </PrefGroup>
          <PrefGroup title="View">
            {rows.map(([key, title, subtitle]) => (
              <PrefRow key={key} title={title} subtitle={subtitle}>
                <Switch
                  label={title}
                  checked={prefs[key]}
                  onChange={(value) => useOS.getState().setSetting(PREF_KEYS[key], value)}
                />
              </PrefRow>
            ))}
          </PrefGroup>
        </div>
      </div>
    </div>
  );
}
