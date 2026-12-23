// Everything around the text in GNOME Text Editor: the Open popover with its recent documents, the status bar with the
// document type, indentation and Go to Line, Document Statistics and Preferences.
import type { EditorView } from "@codemirror/view";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { basename, dirname, HOME } from "../../os/fs";
import { fileIcon } from "../../os/icons";
import type { Settings } from "../../os/settings";
import { useOS } from "../../os/store";
import { ChevronDown, FolderOpen } from "../../os/symbolic";
import { PreferencesDialog, PrefGroup, PrefRow } from "../../shell/adw";
import { Dialog, Switch } from "../../shell/chrome";
import { recentDocuments, statisticsOf, type Statistics } from "./documents";
import { LANGUAGES } from "./languages";

/** A floating card inside the window; clicking elsewhere or Escape closes it. */
function Popup({ className, onClose, children }: { className: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-40" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        role="dialog"
        className={`anim-pop absolute rounded-xl border border-line bg-popover p-2 text-fg shadow-xl ${className}`}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          e.stopPropagation();
          onClose();
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function OpenPopover({
  onOpen,
  onBrowse,
  onClose,
}: {
  onOpen: (path: string) => void;
  onBrowse: () => void;
  onClose: () => void;
}) {
  const fs = useOS((state) => state.fs);
  const remember = useOS((state) => state.settings.rememberRecent);
  const [query, setQuery] = useState("");
  const recent = (remember ? recentDocuments(fs) : []).filter((path) =>
    path.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <Popup
      className="left-2 top-1 flex max-h-[calc(100%-16px)] w-[360px] max-w-[calc(100%-16px)] flex-col"
      onClose={onClose}
    >
      <div className="flex shrink-0 gap-1.5 pb-2">
        <input
          autoFocus
          aria-label="Search documents"
          placeholder="Search documents"
          value={query}
          className="field min-w-0 flex-1"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && recent[0] && onOpen(recent[0])}
        />
        <button aria-label="Browse Files…" title="Open New Document (Ctrl+O)" className="btn" onClick={onBrowse}>
          <FolderOpen className="size-4" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto">
        {recent.map((path) => (
          <button
            key={path}
            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-hover"
            onClick={() => onOpen(path)}
          >
            <img src={fileIcon(path, fs[path]!)} alt="" className="size-8" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-bold">{basename(path)}</span>
              <span className="block truncate text-xs text-fg-dim">{dirname(path).replace(HOME, "~")}</span>
            </span>
          </button>
        ))}
        {!recent.length && (
          <p className="px-2 py-6 text-center text-sm text-fg-dim">
            {query ? "No results found" : "No recent documents"}
          </p>
        )}
      </div>
    </Popup>
  );
}

const INDENTS = [2, 4, 8];

export function StatusBar({
  language,
  onLanguage,
  cursor,
  onPosition,
}: {
  language: string;
  onLanguage: (label: string) => void;
  cursor: { line: number; col: number };
  onPosition: () => void;
}) {
  const { editorTabs: tabs, editorIndent: indent } = useOS((state) => state.settings);
  const { setSetting, openPopover } = useOS.getState();
  const button = "flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-hover hover:text-fg";
  return (
    <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-line bg-window px-2 py-0.5 text-xs text-fg-dim">
      <button
        aria-label="Document Type"
        className={button}
        onClick={(e) =>
          openPopover(
            e.currentTarget,
            LANGUAGES.map(({ label }) => ({ label, checked: label === language, action: () => onLanguage(label) })),
          )
        }
      >
        {language}
        <ChevronDown className="size-3" />
      </button>
      <button
        aria-label="Indentation"
        className={button}
        onClick={(e) =>
          openPopover(e.currentTarget, [
            { label: "Indentation", heading: true },
            { label: "Tabs", checked: tabs, action: () => setSetting("editorTabs", true) },
            { label: "Spaces", checked: !tabs, action: () => setSetting("editorTabs", false) },
            "separator",
            ...INDENTS.map((size) => ({
              label: `${size}`,
              checked: size === indent,
              action: () => setSetting("editorIndent", size),
            })),
          ])
        }
      >
        {tabs ? "Tab Width" : "Spaces"}: {indent}
        <ChevronDown className="size-3" />
      </button>
      <button aria-label="Go to Line" title="Go to Line (Ctrl+I)" className={button} onClick={onPosition}>
        Ln {cursor.line}, Col {cursor.col}
      </button>
    </footer>
  );
}

export function GoToLine({ view, onClose }: { view: EditorView; onClose: () => void }) {
  const { doc, selection } = view.state;
  const field = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(String(doc.lineAt(selection.main.head).number));
  useEffect(() => field.current?.select(), []);
  const go = () => {
    const [line = 1, column = 1] = value.split(/[:,\s]+/).map((part) => Math.max(1, Number(part) || 1));
    const target = doc.line(Math.min(line, doc.lines));
    const anchor = Math.min(target.from + column - 1, target.to);
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
    onClose();
    view.focus();
  };
  return (
    <Popup className="bottom-8 right-2 flex w-60 gap-1.5" onClose={onClose}>
      <input
        ref={field}
        autoFocus
        aria-label="Line number"
        placeholder="Line, column"
        value={value}
        className="field min-w-0 flex-1"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          // Without this the key would end up in the document, which has the focus by then.
          e.preventDefault();
          go();
        }}
      />
      <button className="btn btn-accent" onClick={go}>
        Go
      </button>
    </Popup>
  );
}

const ROWS: [keyof Statistics, string][] = [
  ["lines", "Lines"],
  ["words", "Words"],
  ["characters", "Characters"],
  ["letters", "Characters (No Spaces)"],
];
export function StatisticsDialog({ view, onClose }: { view: EditorView; onClose: () => void }) {
  const { doc, selection } = view.state;
  const all = statisticsOf(doc.toString());
  const { from, to } = selection.main;
  const selected = from === to ? null : statisticsOf(view.state.sliceDoc(from, to));
  return (
    <Dialog title="Document Statistics" onCancel={onClose} actions={[]}>
      <table className="w-full text-sm [&_td]:py-1.5 [&_td]:tabular-nums">
        {selected && (
          <thead className="text-xs text-fg-dim">
            <tr>
              <td />
              <td className="text-right">Document</td>
              <td className="text-right">Selection</td>
            </tr>
          </thead>
        )}
        <tbody>
          {ROWS.map(([key, label]) => (
            <tr key={key} className="border-t border-line first:border-0">
              <td>{label}</td>
              <td className="text-right font-bold">{all[key].toLocaleString("en-US")}</td>
              {selected && <td className="text-right font-bold">{selected[key].toLocaleString("en-US")}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
const TOGGLES: [title: string, rows: [Toggle, string, string?][]][] = [
  [
    "Appearance",
    [
      ["editorLineNumbers", "Display Line Numbers"],
      ["editorHighlightLine", "Highlight Current Line"],
      ["editorRightMargin", "Display Right Margin", "Shows a line at 80 characters"],
      ["editorMap", "Display Overview Map", "Shows the whole document beside the text"],
    ],
  ],
  [
    "Behavior",
    [
      ["editorWrap", "Wrap Text"],
      ["editorSpelling", "Check Spelling", "Uses the browser’s dictionaries"],
    ],
  ],
];

/** GNOME Text Editor's Preferences, as a sheet over the window; everything applies at once and persists. */
export function Preferences({ onClose }: { onClose: () => void }) {
  const settings = useOS((state) => state.settings);
  const { setSetting } = useOS.getState();
  return (
    <PreferencesDialog onClose={onClose}>
      <PrefGroup title="Font">
        <PrefRow title="Font Size" subtitle="Ubuntu Sans Mono">
          <input
            type="number"
            aria-label="Font Size"
            min={MIN_FONT}
            max={MAX_FONT}
            value={settings.editorFontSize}
            className="field w-20"
            onChange={(e) => {
              const size = Number(e.target.value);
              if (size >= MIN_FONT && size <= MAX_FONT) setSetting("editorFontSize", size);
            }}
          />
        </PrefRow>
      </PrefGroup>
      {TOGGLES.map(([title, rows]) => (
        <PrefGroup key={title} title={title}>
          {rows.map(([key, label, subtitle]) => (
            <PrefRow key={key} title={label} subtitle={subtitle}>
              <Switch label={label} checked={settings[key]} onChange={(value) => setSetting(key, value)} />
            </PrefRow>
          ))}
        </PrefGroup>
      ))}
    </PreferencesDialog>
  );
}

export const DEFAULT_FONT = 14;
export const MIN_FONT = 6;
export const MAX_FONT = 48;
