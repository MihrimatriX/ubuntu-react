// Text Editor (GNOME Text Editor 46): one CodeMirror view per tab, all kept mounted so undo history survives.
// A tab is dirty while its text differs from the last saved one; the title shows "•" and closing asks first
// (saveHandlers), and unsaved text comes back after a page reload (documents.ts). Clean tabs follow their file when it
// changes on disk, dirty ones offer to reload it.
import type { Text } from "@codemirror/state";
import { Transaction } from "@codemirror/state";
import { redo, selectAll, undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { basename, dirname, HOME, write } from "../../os/fs";
import { tryFs, useOS, type MenuItem } from "../../os/store";
import { ChevronDown, Plus } from "../../os/symbolic";
import { MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot, reorder, saveHandlers, TabStrip } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";
import type { AppProps } from "../registry";
import { createEditor, languageSlot, prefsFor, prefsSlot, themeFor, themeSlot, type EditorPrefs } from "./cm";
import { isText, keepDrafts, loadText, printText, takeDrafts } from "./documents";
import { languageName, languageOf } from "./languages";
import { Minimap } from "./Minimap";
import { DEFAULT_FONT, GoToLine, MAX_FONT, MIN_FONT, OpenPopover, Preferences, StatisticsDialog, StatusBar } from "./panels"; // prettier-ignore
import { SearchBar } from "./SearchBar";

type Tab = {
  id: number;
  path: string | null;
  dirty: boolean;
  /** The type chosen in the status bar; otherwise the file name decides. */
  language?: string;
  /** Unsaved text recovered from an earlier session. */
  draft?: string;
  /** The file is not text. */
  refused?: boolean;
  /** The file changed on disk while this tab had unsaved changes. */
  changed?: boolean;
};
/** `source` is the file content (or blob reference) the text came from. */
type Doc = { view: EditorView; saved: Text; source?: string };
let tabCounter = 0;
const newTab = (path: string | null, draft?: string): Tab => ({ id: ++tabCounter, path, dirty: false, draft });

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Documents",
    shortcuts: [
      ["Ctrl+O", "Open"],
      ["Ctrl+T", "New tab"],
      ["Ctrl+W", "Close tab"],
      ["Ctrl+S", "Save"],
      ["Ctrl+Shift+S", "Save as"],
      ["Ctrl+P", "Print"],
      ["Alt+1…9", "Go to tab"],
      ["Ctrl+,", "Preferences"],
    ],
  },
  {
    title: "Editing",
    shortcuts: [
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+D", "Delete line"],
      ["Alt+↑", "Move line up"],
      ["Alt+↓", "Move line down"],
      ["Tab", "Indent selection"],
      ["Shift+Tab", "Unindent selection"],
    ],
  },
  {
    title: "Finding",
    shortcuts: [
      ["Ctrl+F", "Find"],
      ["Ctrl+H", "Find and replace"],
      ["Ctrl+G", "Next match"],
      ["Ctrl+Shift+G", "Previous match"],
      ["Ctrl+I", "Go to line"],
    ],
  },
  {
    title: "View",
    shortcuts: [
      ["Ctrl++", "Zoom in"],
      ["Ctrl+-", "Zoom out"],
      ["Ctrl+0", "Normal size"],
    ],
  },
];

export default function TextEditor({ windowId, filePath }: AppProps) {
  const settings = useOS((state) => state.settings);
  const { setSetting } = useOS.getState();
  const dark = settings.theme === "dark";
  const prefs: EditorPrefs = {
    lineNumbers: settings.editorLineNumbers,
    highlightLine: settings.editorHighlightLine,
    wrap: settings.editorWrap,
    rightMargin: settings.editorRightMargin,
    spelling: settings.editorSpelling,
    fontSize: settings.editorFontSize,
    tabs: settings.editorTabs,
    indent: settings.editorIndent,
  };
  const prefsKey = JSON.stringify(prefs);
  const fs = useOS((state) => state.fs);
  const [tabs, setTabs] = useState<Tab[]>(() => {
    const drafts = takeDrafts(windowId).map(({ path, text }) => newTab(path, text));
    const wanted = filePath && !drafts.some((tab) => tab.path === filePath) ? [newTab(filePath)] : [];
    return drafts.length || wanted.length ? [...drafts, ...wanted] : [newTab(null)];
  });
  const [active, setActive] = useState(() => (tabs.find((tab) => tab.path === filePath) ?? tabs.at(-1)!).id);
  const [views, setViews] = useState<Record<number, EditorView>>({});
  /** Counts edits and cursor moves, for the parts that show something about the text. */
  const [version, setVersion] = useState({ edits: 0, moves: 0 });
  const [picker, setPicker] = useState<null | { mode: "open" | "save"; tab?: number }>(null);
  const [closing, setClosing] = useState<Tab | null>(null);
  const [panel, setPanel] = useState<null | "open" | "line" | "statistics" | "preferences">(null);
  const [search, setSearch] = useState<null | { replacing: boolean; request: number }>(null);
  const docs = useRef(new Map<number, Doc>());
  const hosts = useRef(new Map<number, HTMLDivElement>());
  const commands = useRef<Record<string, () => boolean>>({});
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0]!;
  const view = views[current.id];
  const language = current.language ?? languageName(current.path);
  const cursor = view ? positionOf(view) : { line: 1, col: 1 };

  const patchTab = (id: number, patch: Partial<Tab>) =>
    setTabs((all) => all.map((tab) => (tab.id === id ? { ...tab, ...patch } : tab)));
  const openTab = (path: string | null) => {
    const existing = tabs.find((tab) => tab.path && tab.path === path);
    if (existing) return setActive(existing.id);
    const tab = newTab(path);
    // Opening a file reuses an untouched empty document, like GNOME does.
    const blank = path && !current.path && !current.dirty && !docs.current.get(active)?.view.state.doc.length;
    if (blank) release(active);
    setTabs((all) => [...(blank ? all.filter(({ id }) => id !== active) : all), tab]);
    setActive(tab.id);
  };
  const release = (id: number) => {
    docs.current.get(id)?.view.destroy();
    docs.current.delete(id);
    setViews((all) => Object.fromEntries(Object.entries(all).filter(([key]) => Number(key) !== id)));
  };
  const closeTab = (id: number, force = false) => {
    const tab = tabs.find((candidate) => candidate.id === id);
    if (tab?.dirty && !force) return setClosing(tab);
    const rest = tabs.filter((candidate) => candidate.id !== id);
    if (!rest.length) return useOS.getState().closeWindow(windowId);
    release(id);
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
    const text = doc.view.state.doc.toString();
    if (!tryFs((next) => write(next, path, text), "Save")) return false;
    Object.assign(doc, { saved: doc.view.state.doc, source: text });
    const tab = tabs.find((candidate) => candidate.id === id)!;
    if (!tab.language && languageName(path) !== languageName(tab.path))
      doc.view.dispatch({ effects: languageSlot.reconfigure(languageOf(languageName(path))) });
    patchTab(id, { path, dirty: false, changed: false });
    return true;
  }

  const handled = (action: () => void) => () => {
    action();
    return true;
  };
  const find = (replacing: boolean) => setSearch((last) => ({ replacing, request: (last?.request ?? 0) + 1 }));
  const zoom = (step: number) =>
    setSetting("editorFontSize", step ? Math.min(Math.max(prefs.fontSize + step, MIN_FONT), MAX_FONT) : DEFAULT_FONT);
  const print = () =>
    view && printText(current.path ? basename(current.path) : "New Document", view.state.doc.toString());
  commands.current = {
    "Mod-s": () => save(active),
    "Mod-Shift-s": handled(() => setPicker({ mode: "save", tab: active })),
    "Mod-o": handled(() => setPicker({ mode: "open" })),
    "Mod-k": handled(() => setPanel("open")),
    "Mod-t": handled(() => openTab(null)),
    "Mod-w": handled(() => closeTab(active)),
    "Mod-p": handled(print),
    "Mod-,": handled(() => setPanel("preferences")),
    "Mod-f": handled(() => find(false)),
    "Mod-h": handled(() => find(true)),
    "Mod-i": handled(() => setPanel("line")),
    "Mod-=": handled(() => zoom(1)),
    "Mod-+": handled(() => zoom(1)),
    "Mod--": handled(() => zoom(-1)),
    "Mod-0": handled(() => zoom(0)),
    ...Object.fromEntries(
      Array.from({ length: 9 }, (_, index) => [
        `Alt-${index + 1}`,
        handled(() => tabs[index] && setActive(tabs[index].id)),
      ]),
    ),
  };

  /** Replaces the whole text without making it an edit of the user's. */
  const setText = (doc: Doc, text: string, undoable: boolean) =>
    doc.view.dispatch({
      changes: { from: 0, to: doc.view.state.doc.length, insert: text },
      annotations: undoable ? [] : Transaction.addToHistory.of(false),
    });
  const discardChanges = () => {
    const doc = docs.current.get(active);
    if (!doc) return;
    const node = current.path ? fs[current.path] : undefined;
    void Promise.resolve(node ? loadText(node) : doc.saved.toString()).then((text) => {
      setText(doc, text ?? "", true);
      Object.assign(doc, { saved: doc.view.state.doc, source: node?.content });
      patchTab(active, { dirty: false, changed: false });
      toast(windowId, "Changes discarded");
    });
  };
  const chooseLanguage = (label: string) => {
    patchTab(active, { language: label });
    view?.dispatch({ effects: languageSlot.reconfigure(languageOf(label)) });
  };

  // Mount a CodeMirror view for each new tab, then fill it with its file.
  const mountTabs = useEffectEvent(() => {
    for (const tab of tabs) {
      const host = hosts.current.get(tab.id);
      if (!host || docs.current.has(tab.id) || tab.refused) continue;
      const keys = Object.keys(commands.current);
      const editor = createEditor(host, "", tab.language ?? languageName(tab.path), dark, prefs, {
        commands: Object.fromEntries(keys.map((key) => [key, () => commands.current[key]!()])),
        onUpdate: (updated, edited) => {
          setVersion(({ edits, moves }) => ({ edits: edits + Number(edited), moves: moves + 1 }));
          const doc = docs.current.get(tab.id);
          if (doc && edited) patchTab(tab.id, { dirty: !updated.state.doc.eq(doc.saved) });
        },
      });
      const node = tab.path ? useOS.getState().fs[tab.path] : undefined;
      const doc: Doc = { view: editor, saved: editor.state.doc, source: node?.content };
      docs.current.set(tab.id, doc);
      setViews((all) => ({ ...all, [tab.id]: editor }));
      const fill = (text: string | null) => {
        if (docs.current.get(tab.id) !== doc) return;
        if (text === null) {
          release(tab.id);
          return patchTab(tab.id, { refused: true });
        }
        doc.saved = editor.state.toText(text);
        setText(doc, tab.draft ?? text, false);
        patchTab(tab.id, { dirty: tab.draft !== undefined && tab.draft !== text, draft: undefined });
      };
      const loaded = node ? loadText(node) : "";
      if (loaded === null || typeof loaded === "string") fill(loaded);
      else void loaded.then(fill);
    }
  });
  useEffect(() => mountTabs(), [tabs]);

  useEffect(() => {
    docs.current.forEach(({ view }) => view.dispatch({ effects: themeSlot.reconfigure(themeFor(dark)) }));
  }, [dark]);
  const applyPrefs = useEffectEvent(() =>
    docs.current.forEach(({ view }) => view.dispatch({ effects: prefsSlot.reconfigure(prefsFor(prefs)) })),
  );
  useEffect(() => applyPrefs(), [prefsKey]);
  useEffect(() => {
    docs.current.get(active)?.view.focus();
  }, [active]);
  useEffect(() => () => docs.current.forEach(({ view }) => view.destroy()), []);
  const openFile = useEffectEvent(openTab);
  useEffect(() => {
    if (filePath) openFile(filePath);
  }, [filePath]);

  // Files that changed elsewhere (Terminal, another window): clean tabs follow, dirty ones ask.
  const followDisk = useEffectEvent(() => {
    for (const tab of tabs) {
      const doc = docs.current.get(tab.id);
      const node = tab.path ? fs[tab.path] : undefined;
      if (!doc || node?.type !== "file" || node.content === doc.source) continue;
      if (tab.dirty) {
        if (!tab.changed) patchTab(tab.id, { changed: true });
        continue;
      }
      doc.source = node.content;
      void Promise.resolve(loadText(node)).then((text) => {
        if (text === null || docs.current.get(tab.id) !== doc) return;
        doc.saved = doc.view.state.toText(text);
        setText(doc, text, true);
        patchTab(tab.id, { dirty: false });
      });
    }
  });
  useEffect(() => followDisk(), [fs]);

  const anyDirty = tabs.some((tab) => tab.dirty);
  const saveAll = useEffectEvent(() => tabs.every((tab) => !tab.dirty || save(tab.id)));
  useEffect(() => {
    useOS
      .getState()
      .patchWindow(windowId, { title: current.path ? basename(current.path) : "New Document", dirty: anyDirty });
    saveHandlers.set(windowId, () => saveAll());
    return () => void saveHandlers.delete(windowId);
  }, [current.path, anyDirty, windowId]);
  const storeDrafts = useEffectEvent(() =>
    keepDrafts(
      windowId,
      tabs
        .filter((tab) => tab.dirty && docs.current.has(tab.id))
        .map((tab) => ({ path: tab.path, text: docs.current.get(tab.id)!.view.state.doc.toString() })),
    ),
  );
  useEffect(() => storeDrafts(), [version.edits, tabs]);
  useEffect(() => () => keepDrafts(windowId, null), [windowId]);

  function textMenu(): MenuItem[] {
    if (!view) return [];
    const { main } = view.state.selection;
    const clipboard = (name: "cut" | "copy") => () => {
      view.focus();
      document.execCommand(name);
    };
    const change = (convert: (text: string) => string) => () =>
      view.dispatch({
        changes: { from: main.from, to: main.to, insert: convert(view.state.sliceDoc(main.from, main.to)) },
      });
    return [
      { label: "Undo", shortcut: "Ctrl+Z", action: () => void undo(view) },
      { label: "Redo", shortcut: "Shift+Ctrl+Z", action: () => void redo(view) },
      "separator",
      { label: "Cut", shortcut: "Ctrl+X", disabled: main.empty, action: clipboard("cut") },
      { label: "Copy", shortcut: "Ctrl+C", disabled: main.empty, action: clipboard("copy") },
      {
        label: "Paste",
        shortcut: "Ctrl+V",
        action: () =>
          void navigator.clipboard
            ?.readText()
            .then((text) => view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true }))
            .catch(() => undefined),
      },
      { label: "Delete", disabled: main.empty, action: () => view.dispatch(view.state.replaceSelection("")) },
      "separator",
      { label: "Select All", shortcut: "Ctrl+A", action: () => void selectAll(view) },
      { label: "Change to Upper Case", disabled: main.empty, action: change((text) => text.toLocaleUpperCase()) },
      { label: "Change to Lower Case", disabled: main.empty, action: change((text) => text.toLocaleLowerCase()) },
      "separator",
      {
        label: "Check Spelling",
        checked: prefs.spelling,
        action: () => setSetting("editorSpelling", !prefs.spelling),
      },
    ];
  }

  function tabMenu(tab: Tab): MenuItem[] {
    const index = tabs.findIndex((other) => other.id === tab.id);
    const move = (step: number) => setTabs((all) => reorder(all, tab.id, index + step));
    return [
      { label: "Move Left", disabled: !index, action: () => move(-1) },
      { label: "Move Right", disabled: index === tabs.length - 1, action: () => move(1) },
      {
        label: "Move to New Window",
        disabled: !tab.path || tab.dirty || tabs.length < 2,
        action: () => {
          closeTab(tab.id);
          useOS.getState().openApp("text-editor", { newWindow: true, filePath: tab.path! });
        },
      },
      "separator",
      {
        label: "Close Other Tabs",
        disabled: tabs.length < 2,
        action: () => {
          const others = tabs.filter((other) => other.id !== tab.id && !other.dirty);
          others.forEach((other) => release(other.id));
          setTabs((all) => all.filter((other) => !others.includes(other)));
          setActive(tab.id);
        },
      },
      { label: "Close", shortcut: "Ctrl+W", action: () => closeTab(tab.id) },
    ];
  }

  /** The same shortcuts while the focus is outside the text (the find bar, a button, a file that is not text). */
  function onKeyDown(e: React.KeyboardEvent) {
    if (e.defaultPrevented || !(e.ctrlKey || e.altKey)) return;
    const key = `${e.ctrlKey ? "Mod-" : "Alt-"}${e.shiftKey ? "Shift-" : ""}${e.key.toLowerCase()}`;
    const command = commands.current[key];
    if (!command) return;
    e.preventDefault();
    command();
  }

  const name = (tab: Tab) => (tab.path ? basename(tab.path) : "New Document");
  const percent = Math.round((prefs.fontSize / DEFAULT_FONT) * 100);
  return (
    <div className="relative flex h-full flex-col bg-view" onKeyDown={onKeyDown}>
      <HeaderSlot windowId={windowId}>
        <button className="btn" title="Open Recent Document (Ctrl+K)" onClick={() => setPanel(panel ? null : "open")}>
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
            {name(current)}
          </span>
          <span className="max-w-full truncate text-xs text-fg-dim">
            {current.path ? dirname(current.path).replace(HOME, "~") : "Draft"}
          </span>
        </div>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <button className="btn" title="Save (Ctrl+S)" disabled={!view} onClick={() => save(active)}>
          Save
        </button>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="text-editor"
        shortcuts={SHORTCUTS}
        items={[
          { label: "New Window", action: () => useOS.getState().openApp("text-editor", { newWindow: true }) },
          "separator",
          { label: "Zoom In", shortcut: "Ctrl++", action: () => zoom(1) },
          { label: `Normal Size (${percent}%)`, shortcut: "Ctrl+0", action: () => zoom(0) },
          { label: "Zoom Out", shortcut: "Ctrl+-", action: () => zoom(-1) },
          "separator",
          { label: "Save As…", shortcut: "Shift+Ctrl+S", action: () => setPicker({ mode: "save", tab: active }) },
          { label: "Discard Changes", disabled: !current.dirty, action: discardChanges },
          "separator",
          { label: "Find…", shortcut: "Ctrl+F", action: () => find(false) },
          { label: "Find and Replace…", shortcut: "Ctrl+H", action: () => find(true) },
          { label: "Go to Line…", shortcut: "Ctrl+I", action: () => setPanel("line") },
          "separator",
          { label: "Document Statistics", action: () => setPanel("statistics") },
          { label: "Print…", shortcut: "Ctrl+P", action: print },
          "separator",
          { label: "Preferences", shortcut: "Ctrl+,", action: () => setPanel("preferences") },
        ]}
      />
      {tabs.length > 1 && (
        <TabStrip
          tabs={tabs}
          active={active}
          onSelect={setActive}
          onClose={closeTab}
          onMove={(id, to) => setTabs((all) => reorder(all, id, to))}
          menu={tabMenu}
          className="border-b border-line bg-header p-1 [&>[role=tab]]:max-w-none"
          title={(tab) => `${tab.dirty ? "• " : ""}${name(tab)}`}
        />
      )}
      {current.changed && (
        <div role="alert" className="flex items-center gap-3 border-b border-line bg-hover px-4 py-2 text-sm">
          <span className="min-w-0 flex-1">
            <b className="block">File Has Changed on Disk</b>
            The file has been changed by another program.
          </span>
          <button className="btn" onClick={() => patchTab(active, { changed: false })}>
            Keep Mine
          </button>
          <button className="btn btn-danger" onClick={discardChanges}>
            Discard Changes and Reload
          </button>
        </div>
      )}
      <div className="relative flex min-h-0 flex-1">
        <div
          className="relative min-w-0 flex-1"
          onContextMenu={(e) => view && useOS.getState().openMenu(e, textMenu())}
          onWheel={(e) => e.ctrlKey && zoom(e.deltaY < 0 ? 1 : -1)}
        >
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
          {current.refused && (
            <StatusPage
              icon={<span className="text-5xl">⚠</span>}
              title="Could Not Open File"
              description={`“${name(current)}” is not a text document.`}
            />
          )}
          {search && view && (
            <SearchBar
              view={view}
              windowId={windowId}
              replacing={search.replacing}
              setReplacing={(replacing) => setSearch({ ...search, replacing })}
              request={search.request}
              version={`${version.edits}:${version.moves}`}
              onClose={() => setSearch(null)}
            />
          )}
        </div>
        {settings.editorMap && view && <Minimap view={view} version={`${version.edits}:${dark}`} />}
      </div>
      <StatusBar language={language} onLanguage={chooseLanguage} cursor={cursor} onPosition={() => setPanel("line")} />
      {panel === "open" && (
        <OpenPopover
          onOpen={(path) => {
            setPanel(null);
            openTab(path);
          }}
          onBrowse={() => {
            setPanel(null);
            setPicker({ mode: "open" });
          }}
          onClose={() => setPanel(null)}
        />
      )}
      {panel === "line" && view && <GoToLine view={view} onClose={() => setPanel(null)} />}
      {panel === "statistics" && view && <StatisticsDialog view={view} onClose={() => setPanel(null)} />}
      {panel === "preferences" && <Preferences onClose={() => setPanel(null)} />}
      {closing && (
        <Dialog
          title="Save Changes?"
          body={`“${name(closing)}” contains unsaved changes. Changes which are not saved will be permanently lost.`}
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
          initialDir={current.path ? dirname(current.path) : `${HOME}/Documents`}
          initialName={current.path ? basename(current.path) : "Untitled Document.txt"}
          accept={isText}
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

function positionOf(view: EditorView) {
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  return { line: line.number, col: head - line.from + 1 };
}
