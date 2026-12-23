// LibreOffice Writer 24.2: an A4 page that is edited in place, with LibreOffice's menus and toolbars. The browser does
// the typing; undo, paging, tables and the .odt format are ours (dom.ts, lib/odt.ts).
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { fontStack, INDENT, PARAGRAPHS, paragraph, plainText, readOdt, toHtml, writeOdt, type Align, type Block, type ParagraphTag, type Run } from "../../lib/odt"; // prettier-ignore
import { ODT_MIME } from "../../lib/odf";
import { contentBlob } from "../../os/blobs";
import { basename, HOME } from "../../os/fs";
import { printPage } from "../../os/print";
import { useOS, type MenuItem } from "../../os/store";
import { Copy, FolderOpen, Grid2x2, Print, Save } from "../../os/symbolic";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, BulletList, CheckSpelling, ClearFormat, Cut, FindReplace, IndentLess, IndentMore, InsertImage, InsertLink, Italic, NumberedList, Paste, Redo, Strikethrough, Underline, Undo } from "../../os/symbolic-apps"; // prettier-ignore
import type { ShortcutGroup } from "../../shell/adw";
import { Dialog } from "../../shell/chrome";
import { FilePicker } from "../../shell/FilePicker";
import type { AppProps } from "../registry";
import { ColorTool, fileKeys, fileMenu, FindBar, Gap, MenuBar, Pick, StatusBar, Tool, Toolbar, useOfficeFile, ZOOMS } from "../office/office"; // prettier-ignore
import { around, editTable, findAll, insertBlocks, keepingCursor, nextCell, PAGE, paginate, readBlocks, restoreSelection, saveSelection, selectedParagraphs, straighten, type Span, type TableCommand } from "./dom"; // prettier-ignore

const FONTS = ["Liberation Serif", "Liberation Sans", "Liberation Mono", "Ubuntu Sans", "DejaVu Sans", "DejaVu Serif", "Carlito", "Caladea", "Noto Serif", "OpenSymbol"]; // prettier-ignore
const SIZES = [6, 7, 8, 9, 10, 10.5, 11, 12, 13, 14, 15, 16, 18, 20, 22, 24, 26, 28, 32, 36, 40, 48, 54, 60, 72, 96];
const TAGS = Object.keys(PARAGRAPHS) as ParagraphTag[];
const CHARACTERS = "© ® ™ § ¶ † ‡ • … – — « » “ ” ‘ ’ ¡ ¿ € £ ¥ ¢ ₺ ° ± × ÷ ≈ ≠ ≤ ≥ ∞ √ ∑ ∏ ∫ µ π Ω α β γ δ λ ← ↑ → ↓ ↔ ½ ¼ ¾ ¹ ² ³ ✓ ✗ ★ ☆ ♥ ☐ ☑".split(" "); // prettier-ignore
/** Typing goes into one undo step until there is a pause this long. */
const UNDO_PAUSE = 900;
const HISTORY = 200;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Document",
    shortcuts: [
      ["Ctrl+S", "Save"],
      ["Ctrl+Shift+S", "Save as"],
      ["Ctrl+O", "Open"],
      ["Ctrl+N", "New document"],
      ["Ctrl+P", "Print"],
    ],
  },
  {
    title: "Editing",
    shortcuts: [
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Y", "Redo"],
      ["Ctrl+F", "Find"],
      ["Ctrl+H", "Find and replace"],
      ["Ctrl+K", "Insert hyperlink"],
      ["Ctrl+Enter", "Page break"],
      ["Tab", "Next cell in a table"],
    ],
  },
  {
    title: "Formatting",
    shortcuts: [
      ["Ctrl+B", "Bold"],
      ["Ctrl+I", "Italic"],
      ["Ctrl+U", "Underline"],
      ["Ctrl+L", "Align left"],
      ["Ctrl+E", "Center"],
      ["Ctrl+R", "Align right"],
      ["Ctrl+J", "Justify"],
      ["Ctrl+1…3", "Heading 1 to 3"],
      ["Ctrl+0", "Default paragraph style"],
      ["Ctrl+M", "Clear direct formatting"],
      ["F12", "Numbered list"],
      ["Shift+F12", "Bulleted list"],
    ],
  },
];

/** The look of the styles, for the page on screen and on paper. */
const pageCss = (scope: string) =>
  [
    `${scope}{font:12pt/1.2 ${fontStack("Liberation Serif")};color:#000;white-space:pre-wrap;overflow-wrap:break-word;tab-size:${INDENT}px}`,
    `${scope} p,${scope} pre{margin:0}`,
    ...TAGS.map((tag) => `${scope} ${tag}{font-family:${fontStack(PARAGRAPHS[tag].font)};font-size:${PARAGRAPHS[tag].size}pt;font-weight:${PARAGRAPHS[tag].bold ? 700 : 400}}`), // prettier-ignore
    `${scope} :is(h1,h2,h3,h4,h5){margin:16px 0 8px}${scope} :is(h1,h2){text-align:center}`,
    `${scope} blockquote{margin:0 38px 19px}${scope} pre{white-space:pre-wrap}`,
    `${scope} :is(ul,ol){margin:0;padding-left:48px}${scope} ul{list-style:disc}${scope} ol{list-style:decimal}${scope} ul ul{list-style:circle}`,
    `${scope} table{width:100%;border-collapse:collapse;table-layout:fixed;margin:4px 0}${scope} td{border:1px solid #000;padding:4px;vertical-align:top}`,
    `${scope} a{color:#000080;text-decoration:underline}${scope} img{display:inline-block;max-width:100%;height:auto;vertical-align:baseline}`,
  ].join("");

type State = {
  tag: ParagraphTag;
  font: string;
  size: number;
  align: Align;
  on: Record<string, boolean>;
  table: boolean;
};
const START: State = { tag: "p", font: "Liberation Serif", size: 12, align: "left", on: {}, table: false };
const TOGGLES = ["bold", "italic", "underline", "strikeThrough", "subscript", "superscript", "insertOrderedList", "insertUnorderedList"]; // prettier-ignore

// Chrome forgets a style that was just turned off once the paragraph changes: bold text, Ctrl+B, Enter is bold again.
const stylesOff = () => TOGGLES.slice(0, 6).filter((name) => !document.queryCommandState(name));
const turnOff = (names: string[]) => {
  if (!getSelection()!.isCollapsed) return;
  for (const name of names) if (document.queryCommandState(name)) document.execCommand(name);
};

const wordsIn = (text: string) => text.match(/\S+/g)?.length ?? 0;
const dataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("The image could not be read"));
    reader.readAsDataURL(blob);
  });

export default function Writer({ windowId, filePath }: AppProps) {
  const page = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const breaks = useRef<HTMLStyleElement>(null);
  const id = `writer${useId().replace(/\W/g, "")}`;
  const history = useRef<{ entries: { html: string; span: Span | null }[]; at: number; time: number }>({ entries: [], at: -1, time: 0 }); // prettier-ignore
  /** Where the selection was when the page lost it to a field or a dialog. */
  const span = useRef<Span | null>(null);
  const size = useRef(12);
  /** Which match of the search is the current one. */
  const match = useRef(0);
  const [state, setState] = useState(START);
  const [stats, setStats] = useState({
    words: 0,
    characters: 0,
    selected: 0,
    pages: 1,
    page: 1,
    undo: false,
    redo: false,
  });
  const [zoom, setZoom] = useState(1);
  const [spelling, setSpelling] = useState(false);
  const [dialog, setDialog] = useState<"table" | "link" | "image" | "characters" | null>(null);
  const [find, setFind] = useState<null | { replacing: boolean; request: number }>(null);

  const file = useOfficeFile({
    windowId,
    filePath,
    appId: "libreoffice-writer",
    appName: "LibreOffice Writer",
    type: "odt",
    accept: (mime) => mime === ODT_MIME || mime === "text/plain",
    load: async (blob, path) =>
      reset(
        path.endsWith(".odt") ? await readOdt(blob) : (await blob.text()).split(/\r?\n/).map((line) => paragraph(line)),
      ),
    serialize: (path) => {
      const blocks = readBlocks(page.current!);
      return path.endsWith(".odt") ? writeOdt(blocks) : Promise.resolve(new Blob([`${plainText(blocks)}\n`]));
    },
  });

  const measure = () => {
    if (!page.current || !breaks.current) return;
    const pages = paginate(page.current, breaks.current, `#${id}`);
    const text = page.current.innerText.replaceAll("\u200b", "");
    const { entries, at } = history.current;
    setStats((old) => ({ ...old, pages, words: wordsIn(text), characters: text.replace(/\n/g, "").length, undo: at > 0, redo: at < entries.length - 1 })); // prettier-ignore
  };
  /** Shows a document as a new start: nothing to undo, nothing to save. */
  const reset = (blocks: Block[]) => {
    page.current!.innerHTML = toHtml(blocks);
    history.current = { entries: [{ html: page.current!.innerHTML, span: null }], at: 0, time: 0 };
    measure();
  };
  /** Takes note of a change. `typing` joins it with the typing just before. */
  const commit = (typing = false) => {
    const root = page.current!;
    if (!root.firstElementChild) {
      root.innerHTML = "<p><br></p>";
      getSelection()?.collapse(root.firstChild, 0);
    }
    applySize(root, size.current);
    straighten(root);
    const past = history.current;
    const entry = { html: root.innerHTML, span: saveSelection(root) };
    if (entry.html === past.entries[past.at]?.html) return;
    const now = Date.now();
    const joins = typing && past.at > 0 && now - past.time < UNDO_PAUSE && past.at === past.entries.length - 1;
    past.entries = [...past.entries.slice(joins ? 0 : -HISTORY, joins ? past.at : past.at + 1), entry];
    past.at = past.entries.length - 1;
    past.time = typing ? now : 0;
    file.touch();
    measure();
    look();
  };
  const travel = (by: 1 | -1) => {
    const past = history.current;
    const entry = past.entries[past.at + by];
    if (!entry) return;
    past.at += by;
    past.time = 0;
    page.current!.innerHTML = entry.html;
    page.current!.focus({ preventScroll: true });
    if (entry.span) restoreSelection(page.current!, entry.span);
    file.touch();
    measure();
  };

  /** Reads the formatting at the cursor for the toolbar. */
  const look = () => {
    const root = page.current;
    const selection = getSelection();
    if (!root || !selection?.anchorNode || !root.contains(selection.anchorNode)) return;
    span.current = saveSelection(root);
    const block = around(root, TAGS.join());
    const tag = (block?.tagName.toLowerCase() as ParagraphTag | undefined) ?? "p";
    const styled = around(root, "[style*='font-family']");
    const sized = around(root, "[style*='font-size']");
    const inline = sized && block?.contains(sized) ? parseFloat(sized.style.fontSize) * (sized.style.fontSize.endsWith("px") ? 0.75 : 1) : 0; // prettier-ignore
    setState({
      tag,
      font: styled?.style.fontFamily.split(",")[0]!.replace(/["']/g, "") ?? PARAGRAPHS[tag].font,
      size: inline || PARAGRAPHS[tag].size,
      align: (["center", "right", "justify"] as const).find((align) => block?.style.textAlign === align) ?? (tag === "h1" || tag === "h2" ? "center" : "left"), // prettier-ignore
      on: Object.fromEntries(TOGGLES.map((name) => [name, document.queryCommandState(name)])),
      table: !!around(root, "td"),
    });
    const text = selection.toString();
    setStats((old) => (old.selected === wordsIn(text) ? old : { ...old, selected: wordsIn(text) }));
  };
  const onSelection = useEffectEvent(look);
  useEffect(() => {
    const listen = () => onSelection();
    document.addEventListener("selectionchange", listen);
    return () => document.removeEventListener("selectionchange", listen);
  }, []);
  const start = useEffectEvent(() => {
    document.execCommand("defaultParagraphSeparator", false, "p");
    if (!filePath) reset([paragraph()]);
    page.current!.focus();
  });
  useEffect(() => start(), []);

  /** Puts the cursor back where it was before running `action` on the page. */
  const edit = (action: () => void) => {
    const root = page.current!;
    if (document.activeElement !== root) {
      root.focus({ preventScroll: true });
      if (span.current) restoreSelection(root, span.current);
    }
    action();
    commit();
  };
  const command = (name: string, value?: string, css = false) =>
    edit(() => {
      const off = stylesOff();
      document.execCommand("styleWithCSS", false, String(css));
      const run = () => document.execCommand(name, false, value);
      // Changing the kind of paragraph moves the cursor to its start in Chrome.
      if (/List$|dent$|Block$/.test(name)) keepingCursor(run);
      else run();
      if (/List$|dent$/.test(name)) {
        straighten(page.current!);
        turnOff(off);
      }
    });
  const setStyle = (tag: ParagraphTag) => command("formatBlock", tag);
  const setSize = (points: number) => {
    size.current = points;
    command("fontSize", "7");
  };
  const setAlign = (align: Align) => edit(() => selectedParagraphs(page.current!).forEach((block) => (block.style.textAlign = align))); // prettier-ignore
  const setIndent = (by: 1 | -1) => {
    if (state.on.insertOrderedList || state.on.insertUnorderedList) return command(by > 0 ? "indent" : "outdent");
    edit(() =>
      selectedParagraphs(page.current!).forEach((block) => {
        const next = Math.max(0, Math.round(parseFloat(block.style.marginLeft || "0") / INDENT) + by);
        block.style.marginLeft = next ? `${next * INDENT}px` : "";
      }),
    );
  };
  /** Text and pictures go into the line, blocks between the paragraphs. */
  const insertRuns = (runs: Run[]) =>
    command("insertHTML", toHtml([{ kind: "p", tag: "p", runs }]).replace(/^<p>|<\/p>$/g, ""));
  const insert = (blocks: Block[]) => edit(() => insertBlocks(page.current!, toHtml(blocks)));
  const pageBreak = () =>
    edit(() => {
      document.execCommand("insertParagraph");
      const block = around(page.current!, TAGS.join());
      if (block) block.style.breakBefore = "page";
    });
  const clear = () =>
    edit(() => {
      document.execCommand("removeFormat");
      selectedParagraphs(page.current!).forEach((block) => block.removeAttribute("style"));
    });
  const insertImage = async (blob: Blob) => {
    const url = await dataUrl(blob);
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => undefined);
    const width = Math.min(image.naturalWidth || 320, PAGE.width - 2 * PAGE.margin);
    const height = Math.round((width * (image.naturalHeight || 240)) / (image.naturalWidth || 320));
    insertRuns([{ image: url, width, height }]);
  };

  const print = () =>
    printPage(file.name, (paper) => {
      const style = paper.createElement("style");
      style.textContent = `@page{size:A4;margin:2cm}body{margin:0}${pageCss("main")}`;
      const main = paper.createElement("main");
      main.innerHTML = toHtml(readBlocks(page.current!));
      main.prepend(style);
      return main;
    });
  const clipboard = (name: "cut" | "copy") => {
    page.current!.focus();
    document.execCommand(name);
  };
  const paste = () =>
    void navigator.clipboard
      .readText()
      .then((text) => insertText(text))
      .catch(() => undefined);
  const insertText = (text: string) => {
    const lines = text.replace(/\r\n?/g, "\n").split("\n");
    if (lines.length === 1) command("insertText", text);
    else insert(lines.map((line) => paragraph(line)));
  };
  function onPaste(event: React.ClipboardEvent) {
    event.preventDefault();
    const image = [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
    const html = event.clipboardData.getData("text/html");
    if (html) {
      // Through the document model: scripts, foreign styles and remote pictures do not get in.
      const blocks = readBlocks(new DOMParser().parseFromString(html, "text/html").body);
      const [first] = blocks;
      if (blocks.length === 1 && first?.kind === "p") insertRuns(first.runs);
      else if (first) insert(blocks);
    } else if (image) void insertImage(image);
    else insertText(event.clipboardData.getData("text/plain"));
  }

  const tableItems = (["rowAbove", "Insert Row Above", "rowBelow", "Insert Row Below", "columnBefore", "Insert Column Before", "columnAfter", "Insert Column After", "deleteRow", "Delete Row", "deleteColumn", "Delete Column", "deleteTable", "Delete Table"] as const) // prettier-ignore
    .reduce<[TableCommand, string][]>((all, name, index, list) => (index % 2 ? all : [...all, [name as TableCommand, list[index + 1]!]]), []) // prettier-ignore
    .map(([name, label]): MenuItem => ({ label, disabled: !state.table, action: () => edit(() => editTable(page.current!, name)) })); // prettier-ignore
  const editItems: MenuItem[] = [
    { label: "Cut", shortcut: "Ctrl+X", action: () => clipboard("cut") },
    { label: "Copy", shortcut: "Ctrl+C", action: () => clipboard("copy") },
    { label: "Paste", shortcut: "Ctrl+V", action: paste },
  ];
  const openFind = (replacing: boolean) => setFind((old) => ({ replacing, request: (old?.request ?? 0) + 1 }));

  const closeFind = () => {
    CSS.highlights?.delete("writer-find");
    CSS.highlights?.delete("writer-current");
    setFind(null);
  };
  /** Colors every match and scrolls to the next one; the find field keeps the focus. */
  const search = (query: string, matchCase: boolean, step: number) => {
    const found = findAll(page.current!, query, matchCase);
    CSS.highlights?.set("writer-find", new Highlight(...found));
    if (!found.length) {
      CSS.highlights?.delete("writer-current");
      return query ? "Search key not found" : "";
    }
    match.current = step ? (match.current + step + found.length) % found.length : 0;
    const range = found[match.current]!;
    CSS.highlights?.set("writer-current", new Highlight(range));
    range.startContainer.parentElement?.scrollIntoView({ block: "center" });
    return `${match.current + 1} of ${found.length}`;
  };
  const replace = (query: string, text: string, matchCase: boolean, all: boolean) => {
    const found = findAll(page.current!, query, matchCase);
    const at = Math.min(match.current, found.length - 1);
    // From the end, so that earlier matches stay where they were found.
    const targets = all ? found.toReversed() : found.slice(Math.max(0, at), at + 1);
    edit(() => {
      for (const range of targets) {
        getSelection()?.removeAllRanges();
        getSelection()?.addRange(range);
        document.execCommand(text ? "insertText" : "delete", false, text);
      }
    });
    if (all) return found.length ? `Search key replaced ${found.length} times` : "Search key not found";
    match.current = Math.max(0, at - 1);
    return search(query, matchCase, at ? 1 : 0);
  };

  function contextMenu(event: React.MouseEvent) {
    const image = event.target instanceof HTMLImageElement ? event.target : null;
    const link = (event.target as HTMLElement).closest("a");
    const resize = (share: number) => () => {
      const width = Math.round((PAGE.width - 2 * PAGE.margin) * share);
      const ratio = image!.naturalHeight / (image!.naturalWidth || 1);
      image!.width = share ? width : Math.min(image!.naturalWidth, PAGE.width - 2 * PAGE.margin);
      image!.height = Math.round(image!.width * ratio);
      commit();
    };
    useOS.getState().openMenu(event, [
      ...(image
        ? [
            { label: "Original Size", action: resize(0) },
            ...[0.25, 0.5, 0.75, 1].map((share) => ({
              label: `${share * 100}% of the Page Width`,
              action: resize(share),
            })),
            {
              label: "Delete Image",
              action: () => {
                image.remove();
                commit();
              },
            },
            "separator" as const,
          ]
        : []),
      ...(link
        ? [
            { label: "Open Hyperlink", action: () => useOS.getState().openApp("firefox", { args: [link.href] }) },
            { label: "Remove Hyperlink", action: () => edit(() => link.replaceWith(...link.childNodes)) },
            "separator" as const,
          ]
        : []),
      ...editItems,
      "separator",
      { label: "Clear Direct Formatting", shortcut: "Ctrl+M", action: clear },
      { label: "Paragraph Style", items: TAGS.map((tag) => ({ label: PARAGRAPHS[tag].name, checked: tag === state.tag, action: () => setStyle(tag) })) }, // prettier-ignore
      ...(state.table ? (["separator", ...tableItems] as MenuItem[]) : []),
    ]);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.defaultPrevented) return;
    const key = event.key.toLowerCase();
    if (event.key === "Escape" && find) {
      closeFind();
      return page.current!.focus();
    }
    if (fileKeys(event, file, windowId, print)) return;
    if (event.key === "F12") command(event.shiftKey ? "insertUnorderedList" : "insertOrderedList");
    else if (!event.ctrlKey || event.altKey) return;
    else if (key === "f") openFind(false);
    else if (key === "h") openFind(true);
    else if (event.target !== page.current) return;
    else if (key === "z") travel(event.shiftKey ? 1 : -1);
    else if (key === "y") travel(1);
    else if (key === "b") command("bold");
    else if (key === "i") command("italic");
    else if (key === "u") command("underline");
    else if (key === "l") setAlign("left");
    else if (key === "e") setAlign("center");
    else if (key === "r") setAlign("right");
    else if (key === "j") setAlign("justify");
    else if (key === "k") setDialog("link");
    else if (key === "m") clear();
    else if (key === "0") setStyle("p");
    else if (/^[123]$/.test(key)) setStyle(`h${Number(key) + 2}` as ParagraphTag);
    else if (key === "enter") pageBreak();
    else return;
    event.preventDefault();
  }
  const plain = useRef<string[]>([]);
  function onInput(event: React.InputEvent) {
    if (event.nativeEvent.inputType === "insertParagraph") turnOff(plain.current);
    commit(true);
  }
  function onPageKeyDown(event: React.KeyboardEvent) {
    if (event.key === "Enter") plain.current = stylesOff();
    if (event.key !== "Tab" || event.ctrlKey) return;
    event.preventDefault();
    if (state.table) nextCell(page.current!, event.shiftKey);
    else if (state.on.insertOrderedList || state.on.insertUnorderedList) setIndent(event.shiftKey ? -1 : 1);
    else if (!event.shiftKey) command("insertText", "\t");
  }

  const toggle = (label: string, name: string, icon: React.ReactNode, shortcut?: string) => (
    <Tool label={label} shortcut={shortcut} active={state.on[name]} onClick={() => command(name)}>
      {icon}
    </Tool>
  );
  const alignTool = (label: string, align: Align, icon: React.ReactNode, shortcut: string) => (
    <Tool label={label} shortcut={shortcut} active={state.align === align} onClick={() => setAlign(align)}>
      {icon}
    </Tool>
  );
  const formatItem = (label: string, name: string, shortcut?: string): MenuItem => ({
    label,
    shortcut,
    checked: !!state.on[name],
    action: () => command(name),
  });
  return (
    <div className="relative flex h-full flex-col bg-window" onKeyDown={onKeyDown}>
      <MenuBar
        appId="libreoffice-writer"
        shortcuts={SHORTCUTS}
        menus={[
          ["File", () => fileMenu(file, windowId, "Text Document", print)],
          [
            "Edit",
            () => [
              { label: "Undo", shortcut: "Ctrl+Z", disabled: !stats.undo, action: () => travel(-1) },
              { label: "Redo", shortcut: "Ctrl+Y", disabled: !stats.redo, action: () => travel(1) },
              "separator",
              ...editItems,
              { label: "Select All", shortcut: "Ctrl+A", action: () => edit(() => document.execCommand("selectAll")) },
              "separator",
              { label: "Find…", shortcut: "Ctrl+F", action: () => openFind(false) },
              { label: "Find and Replace…", shortcut: "Ctrl+H", action: () => openFind(true) },
            ],
          ],
          [
            "View",
            () => [
              { label: "Zoom", items: ZOOMS.map((value) => ({ label: `${value * 100}%`, checked: zoom === value, action: () => setZoom(value) })) }, // prettier-ignore
              {
                label: "Full Screen",
                shortcut: "F11",
                action: () => useOS.getState().patchWindow(windowId, { full: true }),
              },
            ],
          ],
          [
            "Insert",
            () => [
              { label: "Page Break", shortcut: "Ctrl+Enter", action: pageBreak },
              { label: "Image…", action: () => setDialog("image") },
              { label: "Table…", action: () => setDialog("table") },
              { label: "Hyperlink…", shortcut: "Ctrl+K", action: () => setDialog("link") },
              { label: "Special Character…", action: () => setDialog("characters") },
              "separator",
              { label: "Date", action: () => command("insertText", new Date().toLocaleDateString("en-US")) },
              { label: "Time", action: () => command("insertText", new Date().toLocaleTimeString("en-US")) },
            ],
          ],
          [
            "Format",
            () => [
              formatItem("Bold", "bold", "Ctrl+B"),
              formatItem("Italic", "italic", "Ctrl+I"),
              formatItem("Underline", "underline", "Ctrl+U"),
              formatItem("Strikethrough", "strikeThrough"),
              formatItem("Superscript", "superscript"),
              formatItem("Subscript", "subscript"),
              "separator",
              formatItem("Bulleted List", "insertUnorderedList", "Shift+F12"),
              formatItem("Numbered List", "insertOrderedList", "F12"),
              "separator",
              { label: "Align", items: (["left", "center", "right", "justify"] as const).map((align) => ({ label: { left: "Left", center: "Centered", right: "Right", justify: "Justified" }[align], checked: state.align === align, action: () => setAlign(align) })) }, // prettier-ignore
              { label: "Clear Direct Formatting", shortcut: "Ctrl+M", action: clear },
            ],
          ],
          [
            "Styles",
            () =>
              TAGS.map((tag) => ({
                label: PARAGRAPHS[tag].name,
                checked: tag === state.tag,
                action: () => setStyle(tag),
              })),
          ],
          ["Table", () => [{ label: "Insert Table…", action: () => setDialog("table") }, "separator", ...tableItems]],
          [
            "Tools",
            () => [{ label: "Automatic Spell Checking", checked: spelling, action: () => setSpelling(!spelling) }],
          ],
        ]}
      />
      <Toolbar label="Standard">
        <Tool label="Open" shortcut="Ctrl+O" onClick={file.open}>
          <FolderOpen />
        </Tool>
        <Tool label="Save" shortcut="Ctrl+S" onClick={file.save}>
          <Save />
        </Tool>
        <Tool label="Print" shortcut="Ctrl+P" onClick={print}>
          <Print />
        </Tool>
        <Gap />
        <Tool label="Cut" shortcut="Ctrl+X" onClick={() => clipboard("cut")}>
          <Cut />
        </Tool>
        <Tool label="Copy" shortcut="Ctrl+C" onClick={() => clipboard("copy")}>
          <Copy />
        </Tool>
        <Tool label="Paste" shortcut="Ctrl+V" onClick={paste}>
          <Paste />
        </Tool>
        <Gap />
        <Tool label="Undo" shortcut="Ctrl+Z" disabled={!stats.undo} onClick={() => travel(-1)}>
          <Undo />
        </Tool>
        <Tool label="Redo" shortcut="Ctrl+Y" disabled={!stats.redo} onClick={() => travel(1)}>
          <Redo />
        </Tool>
        <Gap />
        <Tool
          label="Find and Replace"
          shortcut="Ctrl+H"
          active={!!find}
          onClick={() => (find ? closeFind() : openFind(true))}
        >
          <FindReplace />
        </Tool>
        <Tool label="Automatic Spell Checking" active={spelling} onClick={() => setSpelling(!spelling)}>
          <CheckSpelling />
        </Tool>
        <Gap />
        <Tool label="Insert Table" onClick={() => setDialog("table")}>
          <Grid2x2 />
        </Tool>
        <Tool label="Insert Image" onClick={() => setDialog("image")}>
          <InsertImage />
        </Tool>
        <Tool label="Insert Hyperlink" shortcut="Ctrl+K" onClick={() => setDialog("link")}>
          <InsertLink />
        </Tool>
        <Tool label="Special Character" onClick={() => setDialog("characters")}>
          Ω
        </Tool>
      </Toolbar>
      <Toolbar label="Formatting">
        <Pick
          label="Paragraph Style"
          className="w-44"
          value={state.tag}
          options={TAGS.map((tag) => [tag, PARAGRAPHS[tag].name] as const)}
          onChange={setStyle}
        />
        <Pick
          label="Font Name"
          className="w-36"
          value={state.font}
          options={FONTS.map((font) => [font, font] as const)}
          onChange={(font) => command("fontName", fontStack(font), true)}
        />
        <Pick
          label="Font Size"
          className="w-20"
          value={String(state.size)}
          options={SIZES.map((value) => [String(value), `${value} pt`] as const)}
          onChange={(value) => setSize(Number(value))}
        />
        <Gap />
        {toggle("Bold", "bold", <Bold />, "Ctrl+B")}
        {toggle("Italic", "italic", <Italic />, "Ctrl+I")}
        {toggle("Underline", "underline", <Underline />, "Ctrl+U")}
        {toggle("Strikethrough", "strikeThrough", <Strikethrough />)}
        {toggle("Superscript", "superscript", <span>x²</span>)}
        {toggle("Subscript", "subscript", <span>x₂</span>)}
        <Tool label="Clear Direct Formatting" shortcut="Ctrl+M" onClick={clear}>
          <ClearFormat />
        </Tool>
        <Gap />
        <ColorTool
          label="Font Color"
          none="Automatic"
          initial="#c9211e"
          onPick={(color) => command("foreColor", color ?? "#000000", true)}
        >
          <b className="text-[13px] leading-[14px]">A</b>
        </ColorTool>
        <ColorTool
          label="Highlighting Color"
          none="No Fill"
          initial="#ffff00"
          onPick={(color) => command("hiliteColor", color ?? "transparent", true)}
        >
          <span className="rounded-sm bg-[#ffff00] px-0.5 text-[11px] leading-[14px] text-black">ab</span>
        </ColorTool>
        <Gap />
        {alignTool("Align Left", "left", <AlignLeft />, "Ctrl+L")}
        {alignTool("Align Center", "center", <AlignCenter />, "Ctrl+E")}
        {alignTool("Align Right", "right", <AlignRight />, "Ctrl+R")}
        {alignTool("Justified", "justify", <AlignJustify />, "Ctrl+J")}
        <Gap />
        {toggle("Bulleted List", "insertUnorderedList", <BulletList />, "Shift+F12")}
        {toggle("Numbered List", "insertOrderedList", <NumberedList />, "F12")}
        <Tool label="Decrease Indent" onClick={() => setIndent(-1)}>
          <IndentLess />
        </Tool>
        <Tool label="Increase Indent" onClick={() => setIndent(1)}>
          <IndentMore />
        </Tool>
      </Toolbar>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto bg-[#dfdfdf] dark:bg-[#1a1a1a]"
        onScroll={(event) => {
          const current =
            Math.floor((event.currentTarget.scrollTop / zoom + PAGE.height / 2) / (PAGE.height + PAGE.gap)) + 1;
          if (current !== stats.page) setStats((old) => ({ ...old, page: current }));
        }}
      >
        <style>{pageCss(`#${id}`)}</style>
        <style>{"::highlight(writer-find){background:#ffe58a}::highlight(writer-current){background:#ff9f4a}"}</style>
        <style ref={breaks} />
        <div
          className="relative mx-auto my-5"
          style={{ zoom, width: PAGE.width, height: stats.pages * (PAGE.height + PAGE.gap) - PAGE.gap }}
        >
          {Array.from({ length: stats.pages }, (_, index) => (
            <div
              key={index}
              className="absolute inset-x-0 bg-white shadow-[0_1px_6px_rgb(0_0_0/0.35)]"
              style={{ top: index * (PAGE.height + PAGE.gap), height: PAGE.height }}
            />
          ))}
          {/* The browser owns what is inside: React renders it empty once and never again. */}
          <div
            ref={page}
            id={id}
            role="textbox"
            aria-multiline
            aria-label="Document"
            contentEditable
            suppressContentEditableWarning
            spellCheck={spelling}
            lang="en"
            className="absolute select-text outline-none [color-scheme:light]"
            style={{
              top: PAGE.margin,
              left: PAGE.margin,
              width: PAGE.width - 2 * PAGE.margin,
              minHeight: PAGE.height - 2 * PAGE.margin,
            }}
            onInput={onInput}
            onPaste={onPaste}
            onKeyDown={onPageKeyDown}
            onContextMenu={contextMenu}
            onDrop={(event) => event.dataTransfer.files.length && event.preventDefault()}
            onClick={(event) => {
              const link = (event.target as HTMLElement).closest("a");
              if (link && event.ctrlKey) useOS.getState().openApp("firefox", { args: [link.href] });
            }}
          />
        </div>
      </div>
      {find && (
        <FindBar
          key={find.request}
          initial={getSelection()?.toString().split("\n")[0] ?? ""}
          replacing={find.replacing}
          onClose={closeFind}
          onFind={search}
          onReplace={replace}
        />
      )}
      <StatusBar zoom={zoom} onZoom={setZoom}>
        <span>
          Page {Math.min(stats.page, stats.pages)} of {stats.pages}
        </span>
        <span>
          {stats.selected
            ? `Selected: ${stats.selected} words`
            : `${stats.words.toLocaleString("en-US")} words, ${stats.characters.toLocaleString("en-US")} characters`}
        </span>
        <span>Default Page Style</span>
        <span>English (USA)</span>
      </StatusBar>
      {dialog === "table" && (
        <TableDialog
          onClose={() => setDialog(null)}
          onInsert={(rows, columns) => {
            setDialog(null);
            const row = Array.from({ length: columns }, () => [paragraph()]);
            insert([{ kind: "table", rows: Array.from({ length: rows }, () => row) }, paragraph()]);
          }}
        />
      )}
      {dialog === "link" && (
        <LinkDialog
          initial={getSelection()?.toString() ?? ""}
          onClose={() => setDialog(null)}
          onInsert={(link, text) => {
            setDialog(null);
            insertRuns([{ text: text || link, link }]);
          }}
        />
      )}
      {dialog === "characters" && (
        <Dialog title="Special Characters" onCancel={() => setDialog(null)} cancelLabel="Close" actions={[]}>
          <div className="grid grid-cols-10 gap-1">
            {CHARACTERS.map((char) => (
              <button
                key={char}
                className="grid aspect-square place-items-center rounded bg-hover text-lg hover:bg-accent hover:text-white"
                onClick={() => command("insertText", char)}
              >
                {char}
              </button>
            ))}
          </div>
        </Dialog>
      )}
      {dialog === "image" && (
        <FilePicker
          mode="open"
          title="Insert Image"
          initialDir={`${HOME}/Pictures`}
          accept={(mime) => mime.startsWith("image/")}
          confirmLabel="Insert"
          onCancel={() => setDialog(null)}
          onPick={(path) => {
            setDialog(null);
            const node = useOS.getState().fs[path];
            if (node)
              void contentBlob(node.content ?? "", node.mime ?? "").then((blob) => insertImage(blob.type ? blob : new Blob([blob], { type: node.mime }))); // prettier-ignore
            else console.warn(`No such image: ${basename(path)}`);
          }}
        />
      )}
      {file.dialogs}
    </div>
  );
}

/** The browser only knows sizes 1 to 7; what it marks as 7 becomes the size that was chosen. */
function applySize(root: HTMLElement, points: number) {
  const marked = [...root.querySelectorAll<HTMLElement>("font[size='7']")];
  if (!marked.length) return;
  keepingCursor(() => {
    for (const font of marked) {
      const style = document.createElement("span");
      style.style.fontSize = `${points}pt`;
      style.append(...font.childNodes);
      style.querySelectorAll<HTMLElement>("[style*='font-size']").forEach((inner) => (inner.style.fontSize = ""));
      font.replaceWith(style);
    }
  });
}

function TableDialog({
  onClose,
  onInsert,
}: {
  onClose: () => void;
  onInsert: (rows: number, columns: number) => void;
}) {
  const [rows, setRows] = useState(3);
  const [columns, setColumns] = useState(3);
  const field = (label: string, value: number, max: number, onChange: (value: number) => void) => (
    <label className="flex items-center justify-between py-1.5 text-sm">
      {label}
      <input
        type="number"
        className="field w-24"
        min={1}
        max={max}
        value={value || ""}
        onChange={(event) => onChange(Math.min(max, Math.max(0, event.target.valueAsNumber || 0)))}
      />
    </label>
  );
  return (
    <Dialog
      title="Insert Table"
      onCancel={onClose}
      actions={[{ label: "Insert", style: "accent", disabled: !rows || !columns, run: () => onInsert(rows, columns) }]}
    >
      {field("Columns", columns, 12, setColumns)}
      {field("Rows", rows, 100, setRows)}
    </Dialog>
  );
}

function LinkDialog({
  initial,
  onClose,
  onInsert,
}: {
  initial: string;
  onClose: () => void;
  onInsert: (link: string, text: string) => void;
}) {
  const [link, setLink] = useState("https://");
  const [text, setText] = useState(initial);
  return (
    <Dialog
      title="Hyperlink"
      onCancel={onClose}
      actions={[
        {
          label: "Insert",
          style: "accent",
          disabled: !/^(https?:\/\/)?\S+\.\S+/.test(link),
          run: () => onInsert(link, text),
        },
      ]}
    >
      <label className="block pb-3 text-sm">
        URL
        <input autoFocus className="field mt-1 w-full" value={link} onChange={(event) => setLink(event.target.value)} />
      </label>
      <label className="block text-sm">
        Text
        <input className="field mt-1 w-full" value={text} onChange={(event) => setText(event.target.value)} />
      </label>
    </Dialog>
  );
}
