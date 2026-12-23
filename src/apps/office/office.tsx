// What Writer and Calc share: LibreOffice's menu bar, toolbars, color palette and status bar, and the life of a
// document — opening, saving through the file chooser, the title, and asking before unsaved work is lost.
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { contentBlob, storeBlob } from "../../os/blobs";
import { basename, dirname, extension, HOME, mimeOf, write, writeBlob } from "../../os/fs";
import { tryFs, useOS, type MenuItem } from "../../os/store";
import { ChevronDown, ChevronUp, Search, X, ZoomIn, ZoomOut } from "../../os/symbolic";
import { AboutDialog, ShortcutsWindow, type ShortcutGroup } from "../../shell/adw";
import { Dialog, saveHandlers } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";

/* ---------- Document ---------- */

let untitled = 0;

type FileOptions = {
  windowId: string;
  filePath?: string;
  appId: string;
  /** "LibreOffice Writer", shown after the document's name. */
  appName: string;
  /** The extension given to a new document. */
  type: string;
  accept: (mime: string) => boolean;
  /** Shows the file's content; rejects when it cannot be read. */
  load: (blob: Blob, path: string) => Promise<void>;
  serialize: (path: string) => Promise<Blob>;
};

export function useOfficeFile(options: FileOptions) {
  const { windowId, filePath, appId, appName, type } = options;
  const [path, setPath] = useState<string | null>(null);
  const [number] = useState(() => ++untitled);
  const [dirty, setDirty] = useState(false);
  const [picker, setPicker] = useState<{ mode: "open" | "save"; closing?: boolean } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(!!filePath);
  /** Counts changes, so that typing while a file is being written keeps the document unsaved. */
  const changes = useRef(0);
  const name = path ? basename(path) : `Untitled ${number}`;

  const load = async (target: string) => {
    const node = useOS.getState().fs[target];
    try {
      if (node?.type !== "file") throw new Error("The file does not exist");
      await options.load(await contentBlob(node.content ?? "", node.mime ?? ""), target);
      setPath(target);
      setDirty(false);
    } catch (error) {
      setProblem(`“${basename(target)}” could not be opened. ${(error as Error).message}.`);
    }
    setLoading(false);
  };
  const onFile = useEffectEvent(load);
  useEffect(() => {
    if (filePath) void onFile(filePath);
  }, [filePath]);
  useEffect(() => {
    useOS.getState().patchWindow(windowId, { title: `${name} — ${appName}`, dirty });
  }, [windowId, name, appName, dirty]);

  async function writeTo(target: string, closing?: boolean): Promise<void> {
    const before = changes.current;
    try {
      const blob = await options.serialize(target);
      const isText = mimeOf(target).startsWith("text/");
      const content = isText ? await blob.text() : await storeBlob(blob);
      const change = (fs: ReturnType<typeof useOS.getState>["fs"]) =>
        isText ? write(fs, target, content) : writeBlob(fs, target, content, blob.type, blob.size);
      if (!tryFs(change, "Save")) return;
    } catch (error) {
      return setProblem(`“${basename(target)}” could not be saved. ${(error as Error).message}.`);
    }
    setPath(target);
    if (before === changes.current) setDirty(false);
    if (closing) useOS.getState().closeWindow(windowId);
  }
  const save = (closing?: boolean) => {
    if (path) void writeTo(path, closing);
    else setPicker({ mode: "save", closing });
  };
  const onSave = useEffectEvent(() => {
    useOS.getState().patchWindow(windowId, { confirmClose: false });
    // Packing takes a moment: the window closes itself afterwards.
    save(true);
    return false;
  });
  useEffect(() => {
    saveHandlers.set(windowId, () => onSave());
    return () => void saveHandlers.delete(windowId);
  }, [windowId]);
  useEffect(() => {
    if (!dirty) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [dirty]);

  const dialogs = (
    <>
      {picker && (
        <FilePicker
          mode={picker.mode}
          title={picker.mode === "open" ? "Open" : "Save As"}
          initialDir={path ? dirname(path) : `${HOME}/Documents`}
          initialName={picker.mode === "save" ? (path ? basename(path) : `${name}.${type}`) : undefined}
          accept={options.accept}
          onCancel={() => setPicker(null)}
          onPick={(target) => {
            setPicker(null);
            if (picker.mode === "save") {
              const known = options.accept(mimeOf(target)) && extension(target);
              void writeTo(known ? target : `${target}.${type}`, picker.closing);
            } else if (path || dirty) useOS.getState().openApp(appId, { filePath: target, newWindow: true });
            else void load(target);
          }}
        />
      )}
      {problem && <Dialog title={appName} body={problem} onCancel={() => setProblem(null)} actions={[]} />}
      {loading && <p className="absolute inset-0 z-30 grid place-items-center bg-window/70 text-fg-dim">Loading…</p>}
    </>
  );
  return {
    path,
    name,
    dirty,
    /** Call after every change of the document. */
    touch: () => {
      changes.current++;
      setDirty(true);
    },
    save: () => save(),
    saveAs: () => setPicker({ mode: "save" }),
    open: () => setPicker({ mode: "open" }),
    create: () => useOS.getState().openApp(appId, { newWindow: true }),
    dialogs,
  };
}

/* ---------- Menu bar and toolbars ---------- */

export type OfficeMenu = [label: string, items: () => MenuItem[]];

/** LibreOffice keeps a classic menu bar. "Help" is added at the end. */
export function MenuBar({
  appId,
  menus,
  shortcuts,
}: {
  appId: string;
  menus: OfficeMenu[];
  shortcuts: ShortcutGroup[];
}) {
  const [sheet, setSheet] = useState<"about" | "shortcuts" | null>(null);
  const all: OfficeMenu[] = [
    ...menus,
    [
      "Help",
      () => [
        { label: "Keyboard Shortcuts", action: () => setSheet("shortcuts") },
        { label: "About LibreOffice", action: () => setSheet("about") },
      ],
    ],
  ];
  return (
    <>
      <nav
        aria-label="Menu bar"
        role="menubar"
        className="flex shrink-0 flex-wrap border-b border-line bg-window px-1 text-[13px]"
      >
        {all.map(([label, items]) => (
          <button
            key={label}
            role="menuitem"
            aria-haspopup="menu"
            className="rounded px-2 py-1 hover:bg-hover"
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              const { left, bottom } = event.currentTarget.getBoundingClientRect();
              useOS
                .getState()
                .openMenu({ clientX: left, clientY: bottom + 2, preventDefault: () => undefined }, items());
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {sheet === "about" && <AboutDialog appId={appId} onClose={() => setSheet(null)} />}
      {sheet === "shortcuts" && <ShortcutsWindow groups={shortcuts} onClose={() => setSheet(null)} />}
    </>
  );
}

export const Toolbar = ({ label, children }: { label: string; children: ReactNode }) => (
  <div
    role="toolbar"
    aria-label={label}
    className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-line bg-window px-1.5 py-1"
  >
    {children}
  </div>
);
export const Gap = () => <span role="separator" className="mx-1 h-5 w-px bg-line" />;

/** A toolbar button. Pressing it leaves the selection in the document alone. */
export function Tool({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: {
  label: string;
  shortcut?: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      aria-label={label}
      title={shortcut ? `${label} (${shortcut})` : label}
      aria-pressed={active}
      disabled={disabled}
      className={`grid h-7 min-w-7 place-items-center rounded px-1.5 text-sm disabled:opacity-35 [&>svg]:size-4 ${active ? "bg-accent/25" : "enabled:hover:bg-hover"}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

export function Pick<T extends string>({
  label,
  value,
  options,
  className,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  className: string;
  onChange: (value: T) => void;
}) {
  return (
    <select
      aria-label={label}
      title={label}
      className={`h-7 rounded border border-line bg-view px-1 text-[13px] ${className}`}
      value={value}
      onChange={(event) => onChange(event.target.value as T)}
    >
      {!options.some(([id]) => id === value) && <option value={value}>{value}</option>}
      {options.map(([id, name]) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </select>
  );
}

/** A small panel below its button; a press anywhere else in the window closes it. */
export function Popup({ children, onClose }: { children: ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-30" onPointerDown={onClose} />
      <div
        className="anim-pop absolute left-0 top-full z-40 mt-1 rounded-lg border border-line bg-popover p-2 shadow-2xl"
        onMouseDown={(event) => event.preventDefault()}
        onKeyDown={(event) => event.key === "Escape" && onClose()}
      >
        {children}
      </div>
    </>
  );
}

/** LibreOffice's standard palette, a row of 12 per line. */
const PALETTE = `000000 111111 1c1c1c 333333 666666 808080 999999 b2b2b2 cccccc dddddd eeeeee ffffff
ffff00 ffbf00 ff8000 ff4000 ff0000 bf0041 800080 55308d 2a6099 158466 00a933 81d41a
ffffd7 fff5ce ffdbb6 ffd8ce ffd7d7 f7d1d5 e0c2cd dedce6 dee6ef dee7e5 dde8cb f6f9d4
ffffa6 ffe994 ffb66c ffaa95 ffa6a6 ec9ba4 bf819e b7b3ca b4c7dc b3cac7 afd095 e8f2a1
ffff38 ffd428 ff860d ff5429 ff3838 d62e4e 8d1d75 6b5e9b 5983b0 50938a 3faf46 bbe33d
e6e905 e8a202 ea7500 ed4c05 f10d0c a7074b 780373 5b277d 3465a4 168253 069a2e 5eb91e
706e0c 784b04 7b3d00 813709 8d281e 611729 4e102d 481d32 383d3c 28471f 224b12 395511`.split(/\s+/);

/** Applies the last color again, or opens the palette with its arrow. */
export function ColorTool({
  label,
  none,
  initial,
  onPick,
  children,
}: {
  label: string;
  /** The button that takes the color away: "Automatic" or "No Fill". */
  none: string;
  initial: string;
  onPick: (color: string | null) => void;
  children: ReactNode;
}) {
  const [last, setLast] = useState<string | null>(initial);
  const [open, setOpen] = useState(false);
  const pick = (color: string | null) => {
    setLast(color);
    setOpen(false);
    onPick(color);
  };
  return (
    <span className="relative flex">
      <Tool label={label} onClick={() => onPick(last)}>
        <span className="flex flex-col items-center leading-none [&>svg]:size-3.5">
          {children}
          <i className="mt-px h-1 w-4 rounded-sm ring-1 ring-line" style={{ background: last ?? "transparent" }} />
        </span>
      </Tool>
      <button
        aria-label={`${label} palette`}
        aria-expanded={open}
        className="grid h-7 w-4 place-items-center rounded hover:bg-hover"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown className="size-3" />
      </button>
      {open && (
        <Popup onClose={() => setOpen(false)}>
          <button
            className="mb-2 w-full rounded border border-line px-2 py-1 text-left text-xs hover:bg-hover"
            onClick={() => pick(null)}
          >
            {none}
          </button>
          <div className="grid w-max grid-cols-12 gap-0.5">
            {PALETTE.map((color) => (
              <button
                key={color}
                aria-label={`#${color}`}
                className="size-4 rounded-sm ring-1 ring-black/15 hover:scale-125"
                style={{ background: `#${color}` }}
                onClick={() => pick(`#${color}`)}
              />
            ))}
          </div>
        </Popup>
      )}
    </span>
  );
}

/** The find toolbar at the bottom, with the replace field beside it when asked for. Both callbacks answer with a message. */
export function FindBar({
  initial,
  replacing,
  onClose,
  onFind,
  onReplace,
}: {
  initial: string;
  replacing: boolean;
  onClose: () => void;
  /** `step` is 0 while typing, 1 and -1 for the next and the previous match. */
  onFind: (query: string, matchCase: boolean, step: number) => string;
  onReplace: (query: string, text: string, matchCase: boolean, all: boolean) => string;
}) {
  const [query, setQuery] = useState(initial);
  const [text, setText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [result, setResult] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <div
      role="search"
      className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-line bg-window px-2 py-1 text-[13px]"
      onKeyDown={(event) => event.key !== "Escape" && !event.ctrlKey && event.stopPropagation()}
    >
      <Tool label="Close Find Bar" onClick={onClose}>
        <X />
      </Tool>
      <Search className="size-4 text-fg-dim" />
      <input
        ref={input}
        autoFocus
        aria-label="Find"
        placeholder="Find"
        className="field !h-7 w-48"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setResult(onFind(event.target.value, matchCase, 0));
        }}
        onKeyDown={(event) => event.key === "Enter" && setResult(onFind(query, matchCase, event.shiftKey ? -1 : 1))}
      />
      <Tool label="Find Previous" onClick={() => setResult(onFind(query, matchCase, -1))}>
        <ChevronUp />
      </Tool>
      <Tool label="Find Next" onClick={() => setResult(onFind(query, matchCase, 1))}>
        <ChevronDown />
      </Tool>
      <label className="flex items-center gap-1.5 px-1">
        <input
          type="checkbox"
          className="accent-accent"
          checked={matchCase}
          onChange={(event) => {
            setMatchCase(event.target.checked);
            setResult(onFind(query, event.target.checked, 0));
          }}
        />
        Match case
      </label>
      {replacing && (
        <>
          <input
            aria-label="Replace"
            placeholder="Replace"
            className="field !h-7 w-48"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          {[false, true].map((all) => (
            <button
              key={String(all)}
              className="btn !h-7 !text-xs"
              disabled={!query}
              onClick={() => setResult(onReplace(query, text, matchCase, all))}
            >
              {all ? "Replace All" : "Replace"}
            </button>
          ))}
        </>
      )}
      <span role="status" className="text-fg-dim">
        {result}
      </span>
    </div>
  );
}

export const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
export function StatusBar({
  zoom,
  onZoom,
  children,
}: {
  zoom: number;
  onZoom: (zoom: number) => void;
  children: ReactNode;
}) {
  const step = (by: 1 | -1) => onZoom(Math.min(3, Math.max(0.5, Math.round((zoom + by * 0.1) * 10) / 10)));
  return (
    <footer className="flex h-7 shrink-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-line bg-window px-2 text-xs text-fg-dim">
      {children}
      <span className="ml-auto flex items-center gap-1">
        <button aria-label="Zoom out" onClick={() => step(-1)}>
          <ZoomOut className="size-3.5" />
        </button>
        <input
          type="range"
          aria-label="Zoom"
          min={50}
          max={300}
          step={5}
          value={zoom * 100}
          className="range w-24"
          style={{ "--fill": `${((zoom - 0.5) / 2.5) * 100}%` } as React.CSSProperties}
          onChange={(event) => onZoom(event.target.valueAsNumber / 100)}
        />
        <button aria-label="Zoom in" onClick={() => step(1)}>
          <ZoomIn className="size-3.5" />
        </button>
        <button className="w-10 text-right" title="Back to 100 %" onClick={() => onZoom(1)}>
          {Math.round(zoom * 100)}%
        </button>
      </span>
    </footer>
  );
}

/** Items every document menu starts with. */
export const fileMenu = (
  file: ReturnType<typeof useOfficeFile>,
  windowId: string,
  kind: string,
  print: () => void,
): MenuItem[] => [
  { label: `New ${kind}`, shortcut: "Ctrl+N", action: file.create },
  { label: "Open…", shortcut: "Ctrl+O", action: file.open },
  "separator",
  { label: "Save", shortcut: "Ctrl+S", action: file.save },
  { label: "Save As…", shortcut: "Ctrl+Shift+S", action: file.saveAs },
  "separator",
  { label: "Print…", shortcut: "Ctrl+P", action: print },
  "separator",
  { label: "Close", shortcut: "Ctrl+W", action: () => useOS.getState().requestClose(windowId) },
];
/** Runs the document shortcuts; true when the key was one of them. */
export function fileKeys(
  event: React.KeyboardEvent,
  file: ReturnType<typeof useOfficeFile>,
  windowId: string,
  print: () => void,
) {
  if (!event.ctrlKey || event.altKey) return false;
  const key = event.key.toLowerCase();
  if (key === "s") (event.shiftKey ? file.saveAs : file.save)();
  else if (key === "o") file.open();
  else if (key === "n") file.create();
  else if (key === "p") print();
  else if (key === "w") useOS.getState().requestClose(windowId);
  else return false;
  event.preventDefault();
  return true;
}
