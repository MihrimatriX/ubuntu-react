// LibreOffice Calc 24.2: sheets of cells with formulas (lib/sheet.ts), saved as .ods or .csv. Everything that changes
// the book goes through `change`, which keeps the undo history.
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { ODS_MIME } from "../../lib/odf";
import { readOds, writeOds } from "../../lib/ods";
import { areaName, areaOf, areasIn, cellName, cellsIn, colName, COLS, display, emptySheet, evaluator, fillValue, fromRows, FUNCTION_NAMES, inheritedFormat, mapRefs, parseArea, parseDelimited, resize, ROWS, setCells, shiftFormula, shownRows, sortRows, styleOf, tidyFormula, toDelimited, usageOf, usedArea, type Area, type Book, type Cell, type CellStyle, type NumberFormat, type Pos, type Sheet } from "../../lib/sheet"; // prettier-ignore
import { printPage } from "../../os/print";
import { useOS, type MenuItem } from "../../os/store";
import { Check, Copy, FolderOpen, Plus, Print, Save, X } from "../../os/symbolic";
import { AlignCenter, AlignLeft, AlignRight, Bold, Cut, FindReplace, Italic, Paste, Redo, SortAscending, SortDescending, Underline, Undo } from "../../os/symbolic-apps"; // prettier-ignore
import type { ShortcutGroup } from "../../shell/adw";
import { Dialog } from "../../shell/chrome";
import { ColorTool, fileKeys, fileMenu, FindBar, Gap, MenuBar, Pick, StatusBar, Tool, Toolbar, useOfficeFile, ZOOMS } from "../office/office"; // prettier-ignore
import type { AppProps } from "../registry";
import { Grid, textWidth, type GridPress } from "./Grid";

const FORMATS: [NumberFormat, string][] = [
  ["general", "General"],
  ["number", "Number"],
  ["percent", "Percent"],
  ["currency", "Currency"],
  ["date", "Date"],
  ["time", "Time"],
  ["datetime", "Date and Time"],
  ["boolean", "Boolean Value"],
  ["text", "Text"],
];
const HISTORY = 100;
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Document",
    shortcuts: [
      ["Ctrl+S", "Save"],
      ["Ctrl+Shift+S", "Save as"],
      ["Ctrl+O", "Open"],
      ["Ctrl+N", "New spreadsheet"],
      ["Ctrl+P", "Print"],
      ["Ctrl+PageDown", "Next sheet"],
      ["Ctrl+PageUp", "Previous sheet"],
    ],
  },
  {
    title: "Moving",
    shortcuts: [
      ["Ctrl+↓", "To the edge of the data"],
      ["Ctrl+Home", "To cell A1"],
      ["Ctrl+End", "To the last cell"],
      ["Shift+↓", "Extend the selection"],
      ["Tab", "Next cell"],
      ["Enter", "Cell below"],
    ],
  },
  {
    title: "Editing",
    shortcuts: [
      ["F2", "Edit cell"],
      ["Escape", "Cancel"],
      ["Delete", "Clear contents"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Y", "Redo"],
      ["Ctrl+D", "Fill down"],
      ["Ctrl+;", "Insert today's date"],
      ["Ctrl+F", "Find"],
      ["Ctrl+H", "Find and replace"],
    ],
  },
  {
    title: "Formatting",
    shortcuts: [
      ["Ctrl+B", "Bold"],
      ["Ctrl+I", "Italic"],
      ["Ctrl+U", "Underline"],
    ],
  },
];

type Editing = { text: string; where: "cell" | "bar" };
type Copied = { cells: (Cell | undefined)[][]; area: Area; sheet: string; text: string; cut: boolean };
const clamp = (value: number, max: number) => Math.min(max, Math.max(0, value));
const freeName = (book: Book) => {
  let number = book.length + 1;
  while (book.some(({ name }) => name === `Sheet${number}`)) number++;
  return `Sheet${number}`;
};

export default function Calc({ windowId, filePath }: AppProps) {
  const [book, setBook] = useState<Book>(() => [emptySheet()]);
  const [active, setActive] = useState(0);
  const [cursor, setCursor] = useState<Pos>({ row: 0, col: 0 });
  const [anchor, setAnchor] = useState<Pos>({ row: 0, col: 0 });
  const [editing, setEditing] = useState<Editing | null>(null);
  const [copied, setCopied] = useState<Copied | null>(null);
  const [zoom, setZoom] = useState(1);
  const [find, setFind] = useState<null | { replacing: boolean; request: number }>(null);
  const [dialog, setDialog] = useState<"functions" | "rename" | null>(null);
  const [history, setHistory] = useState<{ past: Book[]; future: Book[] }>({ past: [], future: [] });
  const root = useRef<HTMLDivElement>(null);
  const cellInput = useRef<HTMLInputElement>(null);
  const barInput = useRef<HTMLInputElement>(null);
  /** The reference being pointed at while a formula is typed: where it stands in the text, and its first cell. */
  const pointing = useRef<{ start: number; end: number; from: Pos } | null>(null);
  /** The book before a drag that changes it all the time (column widths). */
  const before = useRef<Book | null>(null);
  const index = Math.min(active, book.length - 1);
  const sheet = book[index]!;
  const valueIn = useMemo(() => evaluator(book), [book]);
  const valueAt = (pos: Pos) => valueIn(index, pos);
  const selection = areaOf(anchor, cursor);
  const cell = sheet.cells[cellName(cursor)];
  const style = styleOf(cell);

  const file = useOfficeFile({
    windowId,
    filePath,
    appId: "libreoffice-calc",
    appName: "LibreOffice Calc",
    type: "ods",
    accept: (mime) => mime === ODS_MIME || mime === "text/csv" || mime === "text/tab-separated-values",
    load: async (blob, path) => {
      const name = path.slice(path.lastIndexOf("/") + 1).replace(/\.\w+$/, "");
      setBook(path.endsWith(".ods") ? await readOds(blob) : [fromRows(parseDelimited(await blob.text(), path.endsWith(".tsv") ? "\t" : undefined), name)]); // prettier-ignore
      setHistory({ past: [], future: [] });
      setActive(0);
      moveTo({ row: 0, col: 0 });
    },
    // Text files hold one sheet, as shown.
    serialize: (path) =>
      path.endsWith(".ods")
        ? writeOds(book)
        : Promise.resolve(
            new Blob([toDelimited(shownRows(book, index, usedArea(sheet)), path.endsWith(".tsv") ? "\t" : ",")]),
          ),
  });

  const change = (next: Book) => {
    if (next === book) return;
    setHistory(({ past }) => ({ past: [...past.slice(-HISTORY), before.current ?? book], future: [] }));
    before.current = null;
    setBook(next);
    file.touch();
  };
  const changeSheet = (next: Sheet) => change(book.map((old, at) => (at === index ? next : old)));
  const travel = (from: "past" | "future") => {
    const target = history[from].at(-1);
    if (!target) return;
    const other = from === "past" ? "future" : "past";
    setHistory({ ...history, [from]: history[from].slice(0, -1), [other]: [...history[other], book] });
    setBook(target);
    file.touch();
  };
  const moveTo = (pos: Pos, extend = false) => {
    const next = { row: clamp(pos.row, ROWS - 1), col: clamp(pos.col, COLS - 1) };
    setCursor(next);
    if (!extend) setAnchor(next);
  };
  /** Tab goes along a row; Enter then starts the next one below the cell where the first Tab was pressed. */
  const tabbed = useRef<{ at: string; from: number } | null>(null);
  const stepOf = (key: "Tab" | "Enter", back: boolean): Pos => {
    const from = tabbed.current?.at === cellName(cursor) ? tabbed.current.from : cursor.col;
    const by = back ? -1 : 1;
    const step = key === "Tab" ? { row: 0, col: by } : { row: by, col: from - cursor.col };
    tabbed.current = { at: cellName({ row: cursor.row + step.row, col: cursor.col + step.col }), from };
    return step;
  };
  const focusGrid = () => root.current?.focus({ preventScroll: true });
  const editedIn = editing?.where;
  useEffect(() => {
    if (editedIn) (editedIn === "cell" ? cellInput : barInput).current?.focus();
    else if (root.current?.contains(document.activeElement) || document.activeElement === document.body) focusGrid();
  }, [editedIn]);

  /* ---------- Typing ---------- */

  const startEdit = (text = cell?.raw ?? "", where: Editing["where"] = "cell") => {
    pointing.current = null;
    setEditing({ text, where });
  };
  const typed = (raw: string, old: Cell | undefined): Cell => {
    const text = raw[0] === "=" && old?.style?.format !== "text" ? tidyFormula(raw) : raw;
    const format = old?.style?.format ? undefined : inheritedFormat(text, sheet);
    return { ...old, raw: text, ...(format && { style: { ...old?.style, format } }) };
  };
  /** Takes over what was typed, then moves on by `step`. */
  const finish = (step?: Pos, everywhere = false) => {
    if (editing) {
      if (everywhere)
        changeSheet(setCells(sheet, Object.fromEntries([...cellsIn(selection)].map((pos) => [cellName(pos), typed(shiftFormula(editing.text, pos.row - cursor.row, pos.col - cursor.col), sheet.cells[cellName(pos)])])))); // prettier-ignore
      else if (editing.text !== (cell?.raw ?? ""))
        changeSheet(setCells(sheet, { [cellName(cursor)]: typed(editing.text, cell) }));
      setEditing(null);
      pointing.current = null;
    }
    if (step) moveTo({ row: cursor.row + step.row, col: cursor.col + step.col });
  };
  const input = () => (editing?.where === "bar" ? barInput.current : cellInput.current);
  /** While a formula waits for an operand, clicking a cell writes its name. */
  const canPoint = () => {
    if (editing?.text[0] !== "=") return false;
    if (pointing.current) return true;
    const at = input()?.selectionStart ?? editing.text.length;
    return /[=(+\-*/^&;,:<>]\s*$/.test(editing.text.slice(0, at));
  };
  const pointAt = (from: Pos, to: Pos) => {
    if (!editing) return;
    const at = pointing.current ?? { start: input()?.selectionStart ?? editing.text.length, end: input()?.selectionStart ?? editing.text.length, from }; // prettier-ignore
    const name = areaName(areaOf(from, to));
    const text = editing.text.slice(0, at.start) + name + editing.text.slice(at.end);
    pointing.current = { start: at.start, end: at.start + name.length, from };
    setEditing({ ...editing, text });
    requestAnimationFrame(() => input()?.setSelectionRange(at.start + name.length, at.start + name.length));
  };
  const onType = (text: string) => {
    pointing.current = null;
    setEditing({ text, where: document.activeElement === barInput.current ? "bar" : "cell" });
  };
  const word = editing?.text[0] === "=" ? (editing.text.match(/([A-Za-z][A-Za-z\d]*)$/)?.[1]?.toUpperCase() ?? "") : "";
  const suggestions = word.length > 1 && !pointing.current ? FUNCTION_NAMES.filter((name) => name.startsWith(word) && name !== word).slice(0, 6) : []; // prettier-ignore
  const inside = editing?.text[0] === "=" ? openFunction(editing.text) : undefined;
  const complete = (name: string) => onType(`${editing!.text.slice(0, -word.length)}${name}(`);

  /* ---------- Changing cells ---------- */

  const eachCell = (update: (cell: Cell | undefined, pos: Pos) => Cell | undefined, area = selection) => {
    // Formatting a whole column would make ten thousand cells: only the rows in use, and a screenful more, take part.
    const used = usedArea(sheet);
    const limited = { ...area, bottom: Math.min(area.bottom, Math.max(used.bottom, area.top + 200)), right: Math.min(area.right, Math.max(used.right, area.left + 40)) }; // prettier-ignore
    changeSheet(setCells(sheet, Object.fromEntries([...cellsIn(limited)].map((pos) => [cellName(pos), update(sheet.cells[cellName(pos)], pos)])))); // prettier-ignore
  };
  const setStyle = (next: CellStyle) => eachCell((old) => ({ raw: old?.raw ?? "", style: { ...old?.style, ...next } }));
  const clearContents = () => eachCell((old) => old && { ...old, raw: "" });
  const places = (by: 1 | -1) => {
    const shown = display(valueAt(cursor), style).match(/\.(\d+)/)?.[1]?.length ?? 0;
    setStyle({
      decimals: clamp((style.decimals ?? shown) + by, 15),
      format: style.format ?? (cell ? undefined : "number"),
    });
  };
  const count = { row: selection.bottom - selection.top + 1, col: selection.right - selection.left + 1 };
  const insertAt = (axis: "row" | "col", after: boolean) => change(resize(book, index, axis, (axis === "row" ? (after ? selection.bottom + 1 : selection.top) : after ? selection.right + 1 : selection.left), count[axis])); // prettier-ignore
  const removeAt = (axis: "row" | "col") => {
    change(resize(book, index, axis, axis === "row" ? selection.top : selection.left, -count[axis]));
    moveTo({ row: selection.top, col: selection.left });
  };
  /** One cell sorts the block around it, by its column. */
  const sort = (descending: boolean) => {
    const area = count.row > 1 ? selection : blockAround(sheet, cursor);
    const values = Array.from({ length: area.right - area.left + 1 }, (_, offset) => [0, 1].map((down) => typeof valueAt({ row: area.top + down, col: area.left + offset }))); // prettier-ignore
    // Text above numbers is a heading and stays on top.
    const heading = count.row === 1 && area.bottom > area.top && values.every(([head]) => head === "string") && values.some(([, first]) => first === "number"); // prettier-ignore
    changeSheet(sortRows(book, index, { ...area, top: area.top + Number(heading) }, cursor.col, descending));
  };
  const isNumber = (pos: Pos) => pos.row >= 0 && pos.col >= 0 && typeof valueAt(pos) === "number";
  const autosum = () => {
    if (count.row > 1) {
      const row = selection.bottom + 1;
      const sums = Array.from({ length: count.col }, (_, offset) => {
        const col = selection.left + offset;
        const text = `=SUM(${areaName({ top: selection.top, bottom: selection.bottom, left: col, right: col })})`;
        return [cellName({ row, col }), typed(text, sheet.cells[cellName({ row, col })])];
      });
      changeSheet(setCells(sheet, Object.fromEntries(sums)));
      return moveTo({ row, col: selection.left });
    }
    const [down, right] = isNumber({ ...cursor, row: cursor.row - 1 }) ? [1, 0] : isNumber({ ...cursor, col: cursor.col - 1 }) ? [0, 1] : [0, 0]; // prettier-ignore
    if (!down && !right) return startEdit("=SUM(");
    let far = 1;
    while (isNumber({ row: cursor.row - down * (far + 1), col: cursor.col - right * (far + 1) })) far++;
    const area = areaOf({ row: cursor.row - down * far, col: cursor.col - right * far }, { row: cursor.row - down, col: cursor.col - right }); // prettier-ignore
    startEdit(`=SUM(${areaName(area)})`);
  };
  const fill = (to: Pos | "auto") => {
    const { top, left, bottom, right } = selection;
    let target = to;
    if (target === "auto") {
      // Double-click: as far down as the column beside it goes.
      const beside = left > 0 && sheet.cells[cellName({ row: bottom, col: left - 1 })]?.raw ? left - 1 : right + 1;
      let row = bottom;
      while (sheet.cells[cellName({ row: row + 1, col: beside })]?.raw) row++;
      target = { row, col: cursor.col };
    }
    const area = { top: Math.min(top, target.row), left: Math.min(left, target.col), bottom: Math.max(bottom, target.row), right: Math.max(right, target.col) }; // prettier-ignore
    const down = area.top !== top || area.bottom !== bottom;
    const size = down ? count.row : count.col;
    const changes: Record<string, Cell | undefined> = {};
    for (const pos of cellsIn(area)) {
      if (pos.row >= top && pos.row <= bottom && pos.col >= left && pos.col <= right) continue;
      const line = Array.from({ length: size }, (_, offset) => (down ? { row: top + offset, col: pos.col } : { row: pos.row, col: left + offset })); // prettier-ignore
      const step = down ? (pos.row > bottom ? pos.row - bottom : pos.row - top) : pos.col > right ? pos.col - right : pos.col - left; // prettier-ignore
      const at = line[(((step > 0 ? step - 1 : step) % size) + size) % size]!;
      const source = sheet.cells[cellName(at)];
      if (!source) changes[cellName(pos)] = undefined;
      else changes[cellName(pos)] = { ...source, raw: source.raw[0] === "=" ? shiftFormula(source.raw, pos.row - at.row, pos.col - at.col) : fillValue(line.map((from) => sheet.cells[cellName(from)]?.raw ?? ""), step) }; // prettier-ignore
    }
    if (!Object.keys(changes).length) return;
    changeSheet(setCells(sheet, changes));
    setAnchor({ row: area.top, col: area.left });
    setCursor({ row: area.bottom, col: area.right });
  };
  const optimalWidth = (col: number) => {
    const widths = Object.keys(sheet.cells).flatMap((name) => {
      const pos = parseArea(name)!;
      return pos.left === col ? [textWidth(display(valueAt({ row: pos.top, col }), styleOf(sheet.cells[name])), styleOf(sheet.cells[name]))] : []; // prettier-ignore
    });
    return widths.length ? Math.ceil(Math.max(...widths)) + 10 : 86;
  };
  const setWidth = (col: number, width: number | "optimal", done: boolean) => {
    // A column in a selection of whole columns takes the others along.
    const together = count.row === ROWS && col >= selection.left && col <= selection.right;
    const columns = together ? Array.from({ length: count.col }, (_, offset) => selection.left + offset) : [col];
    const next = { ...sheet, widths: { ...sheet.widths, ...Object.fromEntries(columns.map((at) => [at, width === "optimal" ? optimalWidth(at) : width])) } }; // prettier-ignore
    if (done) return changeSheet(next);
    before.current ??= book;
    setBook(book.map((old, at) => (at === index ? next : old)));
  };

  /* ---------- Clipboard ---------- */

  function onCopy(event: React.ClipboardEvent, cut: boolean) {
    if (editing || (event.target as HTMLElement).tagName === "INPUT") return;
    event.preventDefault();
    const used = usedArea(sheet);
    const area = { ...selection, bottom: Math.min(selection.bottom, Math.max(used.bottom, selection.top)), right: Math.min(selection.right, Math.max(used.right, selection.left)) }; // prettier-ignore
    const text = toDelimited(shownRows(book, index, area), "\t").replace(/\n$/, "");
    const cells = Array.from({ length: area.bottom - area.top + 1 }, (_, y) => Array.from({ length: area.right - area.left + 1 }, (_, x) => sheet.cells[cellName({ row: area.top + y, col: area.left + x })])); // prettier-ignore
    event.clipboardData.setData("text/plain", text);
    setCopied({ cells, area, sheet: sheet.name, text, cut });
  }
  const pasteText = (text: string) => {
    const own = copied?.text === text.replace(/\r\n?/g, "\n").replace(/\n$/, "") ? copied : null;
    const rows = own
      ? own.cells
      : parseDelimited(text, "\t").map((row) => row.map((raw): Cell | undefined => (raw ? { raw } : undefined)));
    const [height, width] = [rows.length, Math.max(...rows.map((row) => row.length))];
    if (!width) return;
    // A larger selection is filled with copies, if they fit into it exactly.
    const repeat = (selected: number, size: number) =>
      selected > size && selected % size === 0 && selected < ROWS ? selected / size : 1;
    const [down, across] = own?.cut ? [1, 1] : [repeat(count.row, height), repeat(count.col, width)];
    const changes: Record<string, Cell | undefined> = {};
    if (own?.cut && own.sheet === sheet.name) for (const pos of cellsIn(own.area)) changes[cellName(pos)] = undefined;
    const area = { top: selection.top, left: selection.left, bottom: selection.top + height * down - 1, right: selection.left + width * across - 1 }; // prettier-ignore
    for (const pos of cellsIn(area)) {
      const [y, x] = [(pos.row - area.top) % height, (pos.col - area.left) % width];
      const source = rows[y]![x];
      const shift = own && !own.cut ? [pos.row - own.area.top - y, pos.col - own.area.left - x] : [0, 0];
      const old = sheet.cells[cellName(pos)];
      if (pos.row < ROWS && pos.col < COLS) changes[cellName(pos)] = source && (own ? { ...source, raw: shiftFormula(source.raw, shift[0]!, shift[1]!) } : { ...old, raw: source.raw }); // prettier-ignore
    }
    let next = book.map((old, at) => (at === index ? setCells(old, changes) : old));
    if (own?.cut && own.sheet !== sheet.name) next = next.map((old) => (old.name === own.sheet ? setCells(old, Object.fromEntries([...cellsIn(own.area)].map((pos) => [cellName(pos), undefined]))) : old)); // prettier-ignore
    change(next);
    if (own?.cut) setCopied(null);
    setAnchor({ row: area.top, col: area.left });
    setCursor({ row: Math.min(ROWS - 1, area.bottom), col: Math.min(COLS - 1, area.right) });
  };
  const clipboard = (name: "cut" | "copy") => {
    focusGrid();
    document.execCommand(name);
  };
  const paste = () =>
    void navigator.clipboard
      .readText()
      .then(pasteText)
      .catch(() => copied && pasteText(copied.text));

  /* ---------- Sheets ---------- */

  const openSheet = (next: number) => {
    finish();
    setActive(next);
    moveTo({ row: 0, col: 0 });
  };
  const addSheet = (sheetToAdd = emptySheet(freeName(book)), at = book.length) => {
    change([...book.slice(0, at), sheetToAdd, ...book.slice(at)]);
    setActive(at);
    moveTo({ row: 0, col: 0 });
  };
  const rename = (name: string) => {
    const follow = (raw: string) => mapRefs(raw, (ref) => (ref.sheet?.toLowerCase() === sheet.name.toLowerCase() ? { ...ref, sheet: name } : ref)); // prettier-ignore
    change(
      book.map((old, at) => ({
        ...old,
        name: at === index ? name : old.name,
        cells: Object.fromEntries(
          Object.entries(old.cells).map(([key, value]) => [key, { ...value, raw: follow(value.raw) }]),
        ),
      })),
    );
    setDialog(null);
  };
  const moveSheet = (by: 1 | -1) => {
    const next = [...book];
    next.splice(index + by, 0, next.splice(index, 1)[0]!);
    change(next);
    setActive(index + by);
  };
  const sheetItems: MenuItem[] = [
    { label: "Insert Sheet", action: () => addSheet() },
    { label: "Delete Sheet", disabled: book.length === 1, action: () => change(book.filter((_, at) => at !== index)) },
    { label: "Rename Sheet…", action: () => setDialog("rename") },
    { label: "Duplicate Sheet", action: () => addSheet({ ...sheet, name: `${sheet.name}_2` }, index + 1) },
    "separator",
    { label: "Move Left", disabled: !index, action: () => moveSheet(-1) },
    { label: "Move Right", disabled: index === book.length - 1, action: () => moveSheet(1) },
  ];

  /* ---------- Finding ---------- */

  const search = (query: string, matchCase: boolean, step: number) => {
    if (!query) return "";
    const fold = (text: string) => (matchCase ? text : text.toLowerCase());
    const found = Object.keys(sheet.cells)
      .map((name) => parseArea(name)!)
      .map(({ top, left }): Pos => ({ row: top, col: left }))
      .filter((pos) => fold(display(valueAt(pos), styleOf(sheet.cells[cellName(pos)]))).includes(fold(query)))
      .sort((a, b) => a.row - b.row || a.col - b.col);
    if (!found.length) return "Search key not found";
    const here = (pos: Pos) => (pos.row - cursor.row || pos.col - cursor.col) * (step || 1);
    const at =
      step < 0 ? found.findLastIndex((pos) => here(pos) > 0) : found.findIndex((pos) => here(pos) > (step ? 0 : -1));
    const next = at < 0 ? (step < 0 ? found.length - 1 : 0) : at;
    moveTo(found[next]!);
    return `${next + 1} of ${found.length}`;
  };
  const replace = (query: string, text: string, matchCase: boolean, all: boolean) => {
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
    const names = all ? Object.keys(sheet.cells) : [cellName(cursor)];
    const hits = names.filter((name) => (sheet.cells[name]?.raw.search(pattern) ?? -1) >= 0);
    changeSheet(setCells(sheet, Object.fromEntries(hits.map((name) => [name, { ...sheet.cells[name]!, raw: sheet.cells[name]!.raw.replace(pattern, () => text) }])))); // prettier-ignore
    if (all) return hits.length ? `Search key replaced in ${hits.length} ${hits.length === 1 ? "cell" : "cells"}` : "Search key not found"; // prettier-ignore
    return search(query, matchCase, 1);
  };
  const openFind = (replacing: boolean) => setFind((old) => ({ replacing, request: (old?.request ?? 0) + 1 }));

  const print = () =>
    printPage(sheet.name, (paper) => {
      const table = paper.createElement("table");
      const css = paper.createElement("style");
      css.textContent = "@page{size:A4;margin:2cm}body{margin:0}table{border-collapse:collapse;font:10pt Arial,sans-serif}td{padding:2px 6px;white-space:pre}"; // prettier-ignore
      shownRows(book, index, usedArea(sheet)).forEach((row, y) => {
        const line = table.insertRow();
        row.forEach((text, x) => {
          const look = styleOf(sheet.cells[cellName({ row: y, col: x })]);
          const box = line.insertCell();
          box.textContent = text;
          Object.assign(box.style, {
            fontWeight: look.bold ? "bold" : "",
            fontStyle: look.italic ? "italic" : "",
            textDecoration: look.underline ? "underline" : "",
            textAlign: look.align ?? (typeof valueAt({ row: y, col: x }) === "string" ? "left" : "right"),
            color: look.color ?? "",
            background: look.background ?? "",
            border: look.border ? "1px solid #000" : "",
          });
        });
      });
      table.prepend(css);
      return table;
    });

  /* ---------- Keys and presses ---------- */

  /** Ctrl+arrow: the last filled cell of the block, or the first of the next one. */
  const jump = (pos: Pos, down: number, right: number): Pos => {
    const filled = (at: Pos) => !!sheet.cells[cellName(at)]?.raw;
    const step = (at: Pos) => ({ row: at.row + down, col: at.col + right });
    const inSheet = (at: Pos) => at.row >= 0 && at.col >= 0 && at.row < ROWS && at.col < COLS;
    let next = step(pos);
    if (!inSheet(next)) return pos;
    const run = filled(pos) && filled(next);
    while (inSheet(step(next)) && (run ? filled(step(next)) : !filled(next))) next = step(next);
    return next;
  };

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.defaultPrevented) return;
    const { key } = event;
    const letter = key.toLowerCase();
    const inField = (event.target as HTMLElement).tagName === "INPUT";
    if (key === "Escape" && find) {
      setFind(null);
      return focusGrid();
    }
    if (editing && inField) {
      if (key === "Escape") setEditing(null);
      else if (key === "Tab" && suggestions[0]) complete(suggestions[0]);
      else if (key === "Enter") finish(event.altKey ? undefined : stepOf(key, event.shiftKey), event.altKey);
      else if (key === "Tab") finish(stepOf(key, event.shiftKey));
      else if (key === "F4") onType(editing.text.replace(/(\$?[A-Za-z]{1,3}\$?\d+)$/, nextFixing));
      // Typing over a cell: arrows leave it, unless a formula is being pointed together.
      else if (
        editing.where === "cell" &&
        /^Arrow/.test(key) &&
        !event.ctrlKey &&
        (cell?.raw ?? "") !== editing.text &&
        canPoint()
      ) {
        const from = pointing.current?.from ?? cursor;
        const to = { row: clamp(from.row + Number(key === "ArrowDown") - Number(key === "ArrowUp"), ROWS - 1), col: clamp(from.col + Number(key === "ArrowRight") - Number(key === "ArrowLeft"), COLS - 1) }; // prettier-ignore
        pointAt(to, to);
      } else return;
      return event.preventDefault();
    }
    if (inField || fileKeys(event, file, windowId, print)) return;
    const move = (down: number, right: number) => {
      const next = event.ctrlKey ? jump(cursor, down, right) : { row: cursor.row + down, col: cursor.col + right };
      moveTo(next, event.shiftKey);
    };
    const used = usedArea(sheet);
    if (key === "ArrowDown") move(1, 0);
    else if (key === "ArrowUp") move(-1, 0);
    else if (key === "ArrowRight") move(0, 1);
    else if (key === "ArrowLeft") move(0, -1);
    else if (event.ctrlKey && /^Page/.test(key))
      openSheet(clamp(index + (key === "PageDown" ? 1 : -1), book.length - 1));
    else if (key === "PageDown") moveTo({ ...cursor, row: cursor.row + 20 }, event.shiftKey);
    else if (key === "PageUp") moveTo({ ...cursor, row: cursor.row - 20 }, event.shiftKey);
    else if (key === "Home") moveTo(event.ctrlKey ? { row: 0, col: 0 } : { ...cursor, col: 0 }, event.shiftKey);
    else if (key === "End") moveTo({ row: event.ctrlKey ? used.bottom : cursor.row, col: used.right }, event.shiftKey);
    else if (key === "Tab" || key === "Enter") finish(stepOf(key, event.shiftKey));
    else if (key === "F2") startEdit();
    else if (key === "Delete" || key === "Backspace") clearContents();
    else if (key === "Escape") setCopied(null);
    else if (event.ctrlKey && !event.altKey) {
      if (letter === "z") travel(event.shiftKey ? "future" : "past");
      else if (letter === "y") travel("future");
      else if (letter === "b") setStyle({ bold: !style.bold });
      else if (letter === "i") setStyle({ italic: !style.italic });
      else if (letter === "u") setStyle({ underline: !style.underline });
      else if (letter === "f") openFind(false);
      else if (letter === "h") openFind(true);
      else if (letter === "a") {
        setAnchor({ row: ROWS - 1, col: COLS - 1 });
        setCursor({ row: 0, col: 0 });
      } else if (letter === "d") {
        const first = count.row > 1 ? selection.top : selection.top - 1;
        if (first >= 0) eachCell((old, pos) => (pos.row === first ? old : ((source) => source && { ...source, raw: shiftFormula(source.raw, pos.row - first, 0) })(sheet.cells[cellName({ row: first, col: pos.col })]))); // prettier-ignore
      } else if (letter === ";") startEdit(new Date().toLocaleDateString("en-CA"));
      else return;
    } else if (key.length === 1 && !event.metaKey) startEdit(key);
    else return;
    event.preventDefault();
  }

  function onPress({ kind, pos, extend }: GridPress, event: React.PointerEvent) {
    if (canPoint() && kind === "cell") {
      event.preventDefault();
      return pointAt(extend && pointing.current ? pointing.current.from : pos, pos);
    }
    finish();
    focusGrid();
    if (kind === "cell") moveTo(pos, extend);
    else {
      // The cursor stays at the start, so that selecting a column does not scroll to its end.
      const far = { row: kind === "row" ? pos.row : ROWS - 1, col: kind === "column" ? pos.col : COLS - 1 };
      if (!extend) setAnchor(far);
      setCursor(kind === "column" ? { row: 0, col: pos.col } : { row: pos.row, col: 0 });
    }
  }
  function onMenu(event: React.MouseEvent, { kind, pos }: GridPress) {
    const isIn =
      pos.row >= selection.top &&
      pos.row <= selection.bottom &&
      pos.col >= selection.left &&
      pos.col <= selection.right;
    const whole = kind === "cell" || (kind === "column" ? count.row === ROWS : count.col === COLS);
    if (!isIn || !whole) onPress({ kind, pos, extend: false }, event as unknown as React.PointerEvent);
    const lines = (axis: "row" | "col"): MenuItem[] => {
      const [name, one, two] = axis === "row" ? ["Rows", "Above", "Below"] : ["Columns", "Before", "After"];
      // The selection made by this press is not in this render yet.
      const at = isIn && whole ? { row: selection.top, col: selection.left }[axis] : pos[axis];
      const size = isIn && whole ? count[axis] : 1;
      return [
        { label: `Insert ${name} ${one}`, action: () => change(resize(book, index, axis, at, size)) },
        { label: `Insert ${name} ${two}`, action: () => change(resize(book, index, axis, at + size, size)) },
        { label: `Delete ${name}`, action: () => change(resize(book, index, axis, at, -size)) },
      ];
    };
    useOS.getState().openMenu(event, [
      { label: "Cut", shortcut: "Ctrl+X", action: () => clipboard("cut") },
      { label: "Copy", shortcut: "Ctrl+C", action: () => clipboard("copy") },
      { label: "Paste", shortcut: "Ctrl+V", action: paste },
      "separator",
      ...(kind === "column"
        ? lines("col")
        : kind === "row"
          ? lines("row")
          : [...lines("row"), "separator" as const, ...lines("col")]),
      ...(kind === "column" ? (["separator", { label: "Optimal Width", action: () => setWidth(pos.col, "optimal", true) }] as MenuItem[]) : []), // prettier-ignore
      "separator",
      { label: "Clear Contents", shortcut: "Delete", action: () => root.current?.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true })) }, // prettier-ignore
    ]);
  }

  const summary = useDeferredValue(areaName(selection));
  const status = useMemo(() => {
    const area = parseArea(summary)!;
    const used = usedArea(sheet);
    const limited = { ...area, bottom: Math.min(area.bottom, used.bottom), right: Math.min(area.right, used.right) };
    const numbers = [...cellsIn(limited)]
      .map((pos) => valueIn(index, pos))
      .filter((value) => typeof value === "number");
    const total = numbers.reduce((sum, value) => sum + value, 0);
    const format = styleOf(sheet.cells[cellName({ row: area.top, col: area.left })]);
    const show = (value: number) => display(value, format.format === "date" ? {} : format);
    return `Average: ${numbers.length ? show(total / numbers.length) : ""}; Sum: ${show(total)}`;
  }, [summary, sheet, index, valueIn]);

  const styleTool = (label: string, key: "bold" | "italic" | "underline", icon: React.ReactNode, shortcut: string) => (
    <Tool label={label} shortcut={shortcut} active={!!style[key]} onClick={() => setStyle({ [key]: !style[key] })}>
      {icon}
    </Tool>
  );
  const alignTool = (label: string, align: "left" | "center" | "right", icon: React.ReactNode) => (
    <Tool
      label={label}
      active={style.align === align}
      onClick={() => setStyle({ align: style.align === align ? undefined : align })}
    >
      {icon}
    </Tool>
  );
  const formatTool = (label: string, format: NumberFormat, text: string) => (
    <Tool
      label={label}
      active={style.format === format}
      onClick={() => setStyle({ format: style.format === format ? undefined : format, decimals: undefined })}
    >
      {" "}
      {/* prettier-ignore */}
      {text}
    </Tool>
  );
  const editor = editing?.where === "cell" && (
    <>
      <input
        ref={cellInput}
        aria-label={`Edit ${cellName(cursor)}`}
        spellCheck={false}
        className="h-full bg-view px-[3px] font-[Arial] outline-2 outline-accent"
        style={{ fontSize: 13 * zoom, width: `max(100%, ${textWidth(editing.text, {}) * zoom + 16}px)` }}
        value={editing.text}
        onChange={(event) => onType(event.target.value)}
        onPointerDown={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      />
      <FormulaHint names={suggestions} inside={inside} onPick={complete} />
    </>
  );

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative flex h-full flex-col bg-window outline-none"
      onKeyDown={onKeyDown}
      onCopy={(event) => onCopy(event, false)}
      onCut={(event) => onCopy(event, true)}
      onPaste={(event) => {
        if (editing || (event.target as HTMLElement).tagName === "INPUT") return;
        event.preventDefault();
        pasteText(event.clipboardData.getData("text/plain"));
      }}
    >
      <MenuBar
        appId="libreoffice-calc"
        shortcuts={SHORTCUTS}
        menus={[
          ["File", () => fileMenu(file, windowId, "Spreadsheet", print)],
          [
            "Edit",
            () => [
              { label: "Undo", shortcut: "Ctrl+Z", disabled: !history.past.length, action: () => travel("past") },
              { label: "Redo", shortcut: "Ctrl+Y", disabled: !history.future.length, action: () => travel("future") },
              "separator",
              { label: "Cut", shortcut: "Ctrl+X", action: () => clipboard("cut") },
              { label: "Copy", shortcut: "Ctrl+C", action: () => clipboard("copy") },
              { label: "Paste", shortcut: "Ctrl+V", action: paste },
              "separator",
              { label: "Find…", shortcut: "Ctrl+F", action: () => openFind(false) },
              { label: "Find and Replace…", shortcut: "Ctrl+H", action: () => openFind(true) },
              { label: "Clear Contents", shortcut: "Delete", action: clearContents },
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
              { label: "Function…", action: () => setDialog("functions") },
              { label: "Sum", action: autosum },
              "separator",
              { label: "Date", shortcut: "Ctrl+;", action: () => startEdit(new Date().toLocaleDateString("en-CA")) },
              { label: "Time", action: () => startEdit(new Date().toLocaleTimeString("en-GB")) },
            ],
          ],
          [
            "Format",
            () => [
              { label: "Number Format", items: FORMATS.map(([format, label]) => ({ label, checked: (style.format ?? "general") === format, action: () => setStyle({ format: format === "general" ? undefined : format, decimals: undefined }) })) }, // prettier-ignore
              { label: "Borders", checked: !!style.border, action: () => setStyle({ border: !style.border }) },
              "separator",
              { label: "Clear Direct Formatting", action: () => eachCell((old) => old && { raw: old.raw }) },
            ],
          ],
          [
            "Sheet",
            () => [
              { label: "Insert Rows Above", action: () => insertAt("row", false) },
              { label: "Insert Rows Below", action: () => insertAt("row", true) },
              { label: "Delete Rows", action: () => removeAt("row") },
              "separator",
              { label: "Insert Columns Before", action: () => insertAt("col", false) },
              { label: "Insert Columns After", action: () => insertAt("col", true) },
              { label: "Delete Columns", action: () => removeAt("col") },
              "separator",
              ...sheetItems,
            ],
          ],
          [
            "Data",
            () => [
              { label: "Sort Ascending", action: () => sort(false) },
              { label: "Sort Descending", action: () => sort(true) },
            ],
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
        <Tool label="Undo" shortcut="Ctrl+Z" disabled={!history.past.length} onClick={() => travel("past")}>
          <Undo />
        </Tool>
        <Tool label="Redo" shortcut="Ctrl+Y" disabled={!history.future.length} onClick={() => travel("future")}>
          <Redo />
        </Tool>
        <Gap />
        <Tool
          label="Find and Replace"
          shortcut="Ctrl+H"
          active={!!find}
          onClick={() => (find ? setFind(null) : openFind(true))}
        >
          <FindReplace />
        </Tool>
        <Tool label="Sort Ascending" onClick={() => sort(false)}>
          <SortAscending />
        </Tool>
        <Tool label="Sort Descending" onClick={() => sort(true)}>
          <SortDescending />
        </Tool>
        <Gap />
        {styleTool("Bold", "bold", <Bold />, "Ctrl+B")}
        {styleTool("Italic", "italic", <Italic />, "Ctrl+I")}
        {styleTool("Underline", "underline", <Underline />, "Ctrl+U")}
        <ColorTool
          label="Font Color"
          none="Automatic"
          initial="#c9211e"
          onPick={(color) => setStyle({ color: color ?? undefined })}
        >
          <b className="text-[13px] leading-[14px]">A</b>
        </ColorTool>
        <ColorTool
          label="Background Color"
          none="No Fill"
          initial="#ffff00"
          onPick={(color) => setStyle({ background: color ?? undefined })}
        >
          <span className="rounded-sm bg-[#ffff00] px-0.5 text-[11px] leading-[14px] text-black">ab</span>
        </ColorTool>
        <Tool label="Borders" active={!!style.border} onClick={() => setStyle({ border: !style.border })}>
          <span className="size-4 border border-current" />
        </Tool>
        <Gap />
        {alignTool("Align Left", "left", <AlignLeft />)}
        {alignTool("Center", "center", <AlignCenter />)}
        {alignTool("Align Right", "right", <AlignRight />)}
        <Gap />
        <Pick
          label="Number Format"
          className="w-32"
          value={style.format ?? "general"}
          options={FORMATS}
          onChange={(format) => {
            setStyle({ format: format === "general" ? undefined : format, decimals: undefined });
            focusGrid();
          }}
        />
        {formatTool("Format as Currency", "currency", "$")}
        {formatTool("Format as Percent", "percent", "%")}
        {formatTool("Format as Number", "number", "0.0")}
        <Tool label="Add Decimal Place" onClick={() => places(1)}>
          <span className="text-xs">.00+</span>
        </Tool>
        <Tool label="Delete Decimal Place" onClick={() => places(-1)}>
          <span className="text-xs">.0−</span>
        </Tool>
      </Toolbar>
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-1.5 py-1">
        <NameBox
          key={areaName(selection)}
          name={
            count.row === ROWS && count.col < COLS
              ? `${colName(selection.left)}:${colName(selection.right)}`
              : areaName(selection)
          }
          onGo={(area) => {
            setAnchor({ row: clamp(area.top, ROWS - 1), col: clamp(area.left, COLS - 1) });
            setCursor({ row: clamp(area.bottom, ROWS - 1), col: clamp(area.right, COLS - 1) });
            focusGrid();
          }}
        />
        <Tool label="Function Wizard" onClick={() => setDialog("functions")}>
          <i className="font-serif">fx</i>
        </Tool>
        {editing ? (
          <>
            <Tool label="Cancel" shortcut="Escape" onClick={() => setEditing(null)}>
              <X />
            </Tool>
            <Tool label="Accept" shortcut="Enter" onClick={() => finish()}>
              <Check />
            </Tool>
          </>
        ) : (
          <>
            <Tool label="Sum" onClick={autosum}>
              Σ
            </Tool>
            <Tool label="Formula" onClick={() => startEdit("=", "bar")}>
              =
            </Tool>
          </>
        )}
        <span className="relative min-w-0 flex-1">
          <input
            ref={barInput}
            aria-label="Input line"
            spellCheck={false}
            className="h-7 w-full rounded border border-line bg-view px-2 text-[13px] outline-none focus:border-accent"
            value={editing ? editing.text : (cell?.raw ?? "")}
            onFocus={() => !editing && startEdit(undefined, "bar")}
            onChange={(event) => onType(event.target.value)}
          />
          {editing?.where === "bar" && <FormulaHint names={suggestions} inside={inside} onPick={complete} />}
        </span>
      </div>
      <Grid
        sheet={sheet}
        valueAt={valueAt}
        cursor={cursor}
        selection={selection}
        copied={copied?.sheet === sheet.name ? copied.area : null}
        refs={editing?.text[0] === "=" ? areasIn(editing.text) : []}
        zoom={zoom}
        editor={editor}
        onPress={onPress}
        onDrag={(pos) => (pointing.current ? pointAt(pointing.current.from, pos) : !editing && setCursor(pos))}
        onRelease={() => pointing.current && input()?.focus()}
        onEdit={() => startEdit()}
        onMenu={onMenu}
        onWidth={setWidth}
        onFill={fill}
      />
      <div
        role="tablist"
        aria-label="Sheets"
        className="flex h-7 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-line bg-window px-1 text-[13px]"
      >
        <Tool label="Add Sheet" onClick={() => addSheet()}>
          <Plus />
        </Tool>
        {book.map(({ name }, at) => (
          <button
            key={at}
            role="tab"
            aria-selected={at === index}
            className={`h-full whitespace-nowrap border-b-2 px-3 ${at === index ? "border-accent bg-view font-bold" : "border-transparent hover:bg-hover"}`}
            onClick={() => openSheet(at)}
            onDoubleClick={() => setDialog("rename")}
            onContextMenu={(event) => {
              if (at !== index) {
                event.preventDefault();
                return openSheet(at);
              }
              useOS.getState().openMenu(event, sheetItems);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      {find && (
        <FindBar
          key={find.request}
          initial=""
          replacing={find.replacing}
          onClose={() => {
            setFind(null);
            focusGrid();
          }}
          onFind={search}
          onReplace={replace}
        />
      )}
      <StatusBar zoom={zoom} onZoom={setZoom}>
        <span>
          Sheet {index + 1} of {book.length}
        </span>
        {count.row * count.col > 1 && (
          <span>
            Selected: {count.row.toLocaleString("en-US")} {count.row === 1 ? "row" : "rows"}, {count.col}{" "}
            {count.col === 1 ? "column" : "columns"}
          </span>
        )}
        <span>English (USA)</span>
        <span role="status">{status}</span>
      </StatusBar>
      {dialog === "functions" && (
        <FunctionDialog
          onClose={() => setDialog(null)}
          onPick={(name) => {
            setDialog(null);
            startEdit(`${editing?.text || "="}${name}(`);
          }}
        />
      )}
      {dialog === "rename" && (
        <RenameDialog
          name={sheet.name}
          taken={book.map(({ name }) => name).filter((name) => name !== sheet.name)}
          onClose={() => setDialog(null)}
          onRename={rename}
        />
      )}{" "}
      {/* prettier-ignore */}
      {file.dialogs}
    </div>
  );
}

/** The filled cells around `pos`, bounded by empty rows and columns. */
function blockAround(sheet: Sheet, pos: Pos): Area {
  const area = { top: pos.row, left: pos.col, bottom: pos.row, right: pos.col };
  const any = (within: Area) =>
    [...cellsIn(within)].some((at) => at.row >= 0 && at.col >= 0 && sheet.cells[cellName(at)]?.raw);
  for (let grown = true; grown;) {
    grown = false;
    for (const [side, by, line] of [
      ["top", -1, { ...area, top: area.top - 1, bottom: area.top - 1 }],
      ["bottom", 1, { ...area, top: area.bottom + 1, bottom: area.bottom + 1 }],
      ["left", -1, { ...area, left: area.left - 1, right: area.left - 1 }],
      ["right", 1, { ...area, left: area.right + 1, right: area.right + 1 }],
    ] as [keyof Area, number, Area][])
      if (any(line)) {
        area[side] += by;
        grown = true;
      }
  }
  return area;
}

/** F4 goes through A1, $A$1, A$1 and $A1. */
function nextFixing(ref: string): string {
  const [, col, row] = ref.match(/^\$?([A-Za-z]+)\$?(\d+)$/)!;
  const forms = [`${col}${row}`, `$${col}$${row}`, `${col}$${row}`, `$${col}${row}`];
  return forms[(forms.indexOf(ref) + 1) % 4]!;
}

/** The function whose brackets are still open at the end of the text. */
function openFunction(text: string): string | undefined {
  const open: string[] = [];
  for (const [, name, bracket] of text.replace(/"[^"]*"?/g, "").matchAll(/([A-Za-z][A-Za-z\d.]*)?([()])/g)) {
    if (bracket === "(") open.push(name?.toUpperCase() ?? "");
    else open.pop();
  }
  return open.at(-1) || undefined;
}

function FormulaHint({ names, inside, onPick }: { names: string[]; inside?: string; onPick: (name: string) => void }) {
  const usage = inside && usageOf(inside);
  if (!names.length && usage === undefined) return null;
  return (
    <div className="absolute left-0 top-full z-50 mt-1 w-max max-w-md rounded-md border border-line bg-popover p-1 text-xs shadow-xl">
      {names.map((name, index) => (
        <button
          key={name}
          className={`block w-full rounded px-2 py-1 text-left font-mono ${index ? "hover:bg-hover" : "bg-hover"}`}
          onPointerDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onPick(name);
          }}
        >
          {name}
          {!index && <kbd className="ml-3 text-fg-dim">Tab</kbd>}
        </button>
      ))}
      {!names.length && (
        <p className="px-2 py-1">
          <b>{inside}</b>( {usage} )
        </p>
      )}
    </div>
  );
}

function NameBox({ name, onGo }: { name: string; onGo: (area: Area) => void }) {
  const [text, setText] = useState(name);
  return (
    <input
      aria-label="Name Box"
      className="h-7 w-24 rounded border border-line bg-view px-2 text-[13px] outline-none focus:border-accent"
      value={text}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setText(event.target.value)}
      onBlur={() => setText(name)}
      onKeyDown={(event) => {
        event.stopPropagation();
        const area = parseArea(text);
        if (event.key === "Enter" && area) onGo(area);
      }}
    />
  );
}

function FunctionDialog({ onClose, onPick }: { onClose: () => void; onPick: (name: string) => void }) {
  const [query, setQuery] = useState("");
  const names = FUNCTION_NAMES.filter((name) => name.includes(query.trim().toUpperCase()));
  return (
    <Dialog
      title="Function Wizard"
      onCancel={onClose}
      actions={names[0] ? [{ label: `Insert ${names[0]}`, style: "accent", run: () => onPick(names[0]!) }] : []}
    >
      <input
        autoFocus
        type="search"
        aria-label="Search"
        placeholder="Search"
        className="field mb-2 w-full"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="h-56 overflow-y-auto rounded-lg border border-line bg-view p-1">
        {names.map((name) => (
          <button
            key={name}
            className="block w-full rounded px-2 py-1 text-left text-sm hover:bg-hover"
            onClick={() => onPick(name)}
          >
            <b>{name}</b> <span className="text-xs text-fg-dim">{usageOf(name)}</span>
          </button>
        ))}
      </div>
    </Dialog>
  );
}

function RenameDialog({
  name,
  taken,
  onClose,
  onRename,
}: {
  name: string;
  taken: string[];
  onClose: () => void;
  onRename: (name: string) => void;
}) {
  const [text, setText] = useState(name);
  const wrong =
    !text.trim() ||
    /[[\]*?:/\\]/.test(text) ||
    taken.some((other) => other.toLowerCase() === text.trim().toLowerCase());
  return (
    <Dialog
      title="Rename Sheet"
      onCancel={onClose}
      actions={[{ label: "OK", style: "accent", disabled: wrong, run: () => onRename(text.trim()) }]}
    >
      <input
        autoFocus
        aria-label="Name"
        className="field w-full"
        value={text}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setText(event.target.value)}
      />
    </Dialog>
  );
}
