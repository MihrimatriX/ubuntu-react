// The arithmetic behind LibreOffice Calc: cell references, a parser for formulas, about a hundred functions, number
// formats, and what happens to formulas when cells are copied, inserted or removed. Pure data in, pure data out.
export class CellError {
  constructor(readonly code: string) {}
}
const DIV0 = new CellError("#DIV/0!");
const VALUE = new CellError("#VALUE!");
const NAME = new CellError("#NAME?");
const REF = new CellError("#REF!");
const NA = new CellError("#N/A");
const NUM = new CellError("Err:502");
const SYNTAX = new CellError("Err:509");
const CIRCULAR = new CellError("Err:522");

export type Value = number | string | boolean | CellError | null;
export type NumberFormat =
  "general" | "number" | "percent" | "currency" | "date" | "time" | "datetime" | "text" | "boolean";
export type CellStyle = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  background?: string;
  align?: "left" | "center" | "right";
  border?: boolean;
  format?: NumberFormat;
  decimals?: number;
};
/** `raw` is what was typed: text, a number, or a formula that starts with "=". */
export type Cell = { raw: string; style?: CellStyle };
export type Sheet = { name: string; cells: Record<string, Cell>; widths: Record<number, number> };
export type Book = Sheet[];
export type Pos = { row: number; col: number };
export type Area = { top: number; left: number; bottom: number; right: number };

export const ROWS = 10_000;
export const COLS = 26 * 27;
export const emptySheet = (name = "Sheet1"): Sheet => ({ name, cells: {}, widths: {} });

/* ---------- References ---------- */

export function colName(col: number): string {
  const rest = Math.floor(col / 26);
  return (rest ? colName(rest - 1) : "") + String.fromCharCode(65 + (col % 26));
}
const colIndex = (name: string) =>
  [...name.toUpperCase()].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1;
export const cellName = ({ row, col }: Pos) => colName(col) + (row + 1);
function parseCell(name: string): Pos | null {
  const [, col, row] = name.match(/^\$?([A-Za-z]{1,3})\$?([1-9]\d{0,6})$/) ?? [];
  return col ? { col: colIndex(col), row: Number(row) - 1 } : null;
}
export const areaOf = (a: Pos, b: Pos): Area => ({
  top: Math.min(a.row, b.row),
  left: Math.min(a.col, b.col),
  bottom: Math.max(a.row, b.row),
  right: Math.max(a.col, b.col),
});
export const areaName = (area: Area) => {
  const from = cellName({ row: area.top, col: area.left });
  const to = cellName({ row: area.bottom, col: area.right });
  return from === to ? from : `${from}:${to}`;
};
export function parseArea(name: string): Area | null {
  const [from, to = from] = name.trim().split(":");
  const [a, b] = [parseCell(from!), parseCell(to!)];
  return a && b && areaOf(a, b);
}
/** The part of the sheet that holds anything. */
export function usedArea(sheet: Sheet): Area {
  const area = { top: 0, left: 0, bottom: 0, right: 0 };
  for (const name in sheet.cells) {
    const { row, col } = parseCell(name)!;
    area.bottom = Math.max(area.bottom, row);
    area.right = Math.max(area.right, col);
  }
  return area;
}

/* ---------- Formulas ---------- */

type Ref = Pos & { fixedRow: boolean; fixedCol: boolean; sheet?: string; text: string };
type Token =
  | { type: "number"; value: number; text: string }
  | { type: "string" | "name" | "op" | "space"; value: string; text: string }
  | { type: "ref"; ref: Ref; text: string };

const TOKEN =
  /(\s+)|("(?:[^"]|"")*")|(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|(?:\$?('(?:[^']|'')+'|[\p{L}_][\p{L}\d_]*)[.!])?(\$?)([a-z]{1,3})(\$?)([1-9]\d{0,6})(?![\p{L}\d_.(])|([\p{L}_][\p{L}\d_.]*)|(<>|<=|>=|[-+*/^&=<>%(),;:])/giuy; // prettier-ignore

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length) {
    const match = TOKEN.exec(source);
    if (!match) throw SYNTAX;
    const [text, space, string, number, sheet, fixedCol, col, fixedRow, row, name, op] = match;
    if (space) tokens.push({ type: "space", value: space, text });
    else if (string) tokens.push({ type: "string", value: string.slice(1, -1).replaceAll('""', '"'), text });
    else if (number) tokens.push({ type: "number", value: Number(number), text });
    else if (col)
      tokens.push({
        type: "ref",
        text,
        ref: {
          text,
          col: colIndex(col),
          row: Number(row) - 1,
          fixedCol: !!fixedCol,
          fixedRow: !!fixedRow,
          sheet: sheet?.replace(/^'|'$/g, "").replaceAll("''", "'"),
        },
      });
    else if (name) tokens.push({ type: "name", value: name.toUpperCase(), text });
    else tokens.push({ type: "op", value: op!, text });
  }
  return tokens;
}

const sheetPrefix = (name: string | undefined) =>
  name === undefined ? "" : `${/^[\p{L}_][\p{L}\d_]*$/u.test(name) ? name : `'${name.replaceAll("'", "''")}'`}.`;
const refText = (ref: Omit<Ref, "text">) =>
  ref.row < 0 || ref.col < 0
    ? "#REF!"
    : `${sheetPrefix(ref.sheet)}${ref.fixedCol ? "$" : ""}${colName(ref.col)}${ref.fixedRow ? "$" : ""}${ref.row + 1}`;

/**
 * Rewrites the references of a formula; everything else, spaces included, stays as typed. For the ends of a range
 * `change` also gets the other end.
 */
export function mapRefs(
  raw: string,
  change: (ref: Ref, other?: Ref, isEnd?: boolean) => Omit<Ref, "text"> | string,
): string {
  if (raw[0] !== "=") return raw;
  try {
    const tokens = tokenize(raw.slice(1));
    const refAt = (index: number, colon: number) => {
      const token = tokens[colon]?.text === ":" ? tokens[index] : undefined;
      return token?.type === "ref" ? token.ref : undefined;
    };
    const parts = tokens.map((token, index) => {
      if (token.type !== "ref") return token.text;
      const start = refAt(index - 2, index - 1);
      if (!start) {
        const next = change(token.ref, refAt(index + 2, index + 1), false);
        return typeof next === "string" ? next : refText(next);
      }
      // The end of a range belongs to the sheet its start names.
      const next = change({ ...token.ref, sheet: start.sheet }, start, true);
      return typeof next === "string" ? next : refText({ ...next, sheet: undefined });
    });
    return `=${parts.join("")}`;
  } catch {
    return raw;
  }
}

/** The areas a formula refers to in its own sheet, for coloring them while it is edited. */
export function areasIn(raw: string): Area[] {
  const areas: Area[] = [];
  mapRefs(raw, (ref, other, isEnd) => {
    if (ref.sheet === undefined && !isEnd) areas.push(areaOf(ref, other ?? ref));
    return ref;
  });
  return areas;
}

/** A typed formula as the cell keeps it: function names and references in capitals, forgotten brackets closed. */
export function tidyFormula(raw: string): string {
  try {
    const tokens = tokenize(raw.slice(1));
    const open = tokens.reduce((depth, { text }) => depth + Number(text === "(") - Number(text === ")"), 0);
    const text = tokens.map((token) =>
      token.type === "name" ? token.value : token.type === "ref" ? refText(token.ref) : token.text,
    );
    return `=${text.join("")}${")".repeat(Math.max(0, open))}`;
  } catch {
    return raw;
  }
}

const KEEPS_FORMAT =
  /^(SUM|SUMIF|AVERAGE|AVERAGEIF|MIN|MAX|MEDIAN|LARGE|SMALL|ROUND|ROUNDUP|ROUNDDOWN|ABS|IF|IFERROR)$/;
/** Adding up money gives money: the format a new formula takes from the cells it uses. */
export function inheritedFormat(raw: string, sheet: Sheet): NumberFormat | undefined {
  if (raw[0] !== "=") return undefined;
  try {
    const tokens = tokenize(raw.slice(1));
    if (tokens.some((token) => token.type === "name" && !KEEPS_FORMAT.test(token.value))) return undefined;
    const used = tokens.flatMap((token) => (token.type === "ref" && !token.ref.sheet ? [styleOf(sheet.cells[cellName(token.ref)]).format] : [])); // prettier-ignore
    if (used.includes("currency")) return "currency";
    return used.length && used.every((format) => format === "percent") ? "percent" : undefined;
  } catch {
    return undefined;
  }
}

/** A formula the way .ods files write it, "of:=SUM([.A1:.B2];1)", and back. */
export function toOpenFormula(raw: string): string {
  try {
    const tokens = tokenize(raw.slice(1));
    const parts = tokens.map((token, index) => {
      if (token.type !== "ref") return token.text === "," ? ";" : token.text;
      const { sheet, ...ref } = token.ref;
      const text = `${sheet === undefined ? "" : `$${sheetPrefix(sheet).slice(0, -1)}`}.${refText(ref)}`;
      return `${tokens[index - 1]?.text === ":" ? "" : "["}${text}${tokens[index + 1]?.text === ":" ? "" : "]"}`;
    });
    return `of:=${parts.join("")}`;
  } catch {
    return `of:${raw}`;
  }
}
export const fromOpenFormula = (formula: string): string =>
  formula.replace(/^\w+:(?==)/, "").replace(/\[([^\]]+)\]/g, (_, ref: string) =>
    ref
      .split(":")
      .map((end) => end.replace(/^\./, "").replace(/^\$(?=.*\.)/, ""))
      .join(":"),
  );

/** A formula copied `rows` down and `cols` to the right. */
export const shiftFormula = (raw: string, rows: number, cols: number) =>
  mapRefs(raw, (ref) => ({ ...ref, row: ref.fixedRow ? ref.row : ref.row + rows, col: ref.fixedCol ? ref.col : ref.col + cols })); // prettier-ignore

type Node =
  | { type: "value"; value: Value }
  | { type: "cell"; ref: Ref }
  | { type: "range"; from: Ref; to: Ref }
  | { type: "call"; name: string; args: Node[] }
  | { type: "op"; op: string; left: Node; right: Node }
  | { type: "minus" | "percent"; of: Node };

const BINDING: Record<string, number> = { "=": 1, "<>": 1, "<": 1, ">": 1, "<=": 1, ">=": 1, "&": 2, "+": 3, "-": 3, "*": 4, "/": 4, "^": 6 }; // prettier-ignore

function parse(source: string): Node {
  const tokens = tokenize(source).filter(({ type }) => type !== "space");
  let at = 0;
  const peek = () => tokens[at];
  const isOp = (value: string) => {
    const token = peek();
    return token?.type === "op" && token.value === value;
  };
  const expect = (value: string) => {
    if (!isOp(value)) throw SYNTAX;
    at++;
  };
  const primary = (): Node => {
    const token = tokens[at++];
    if (!token) throw SYNTAX;
    if (token.type === "number" || token.type === "string") return { type: "value", value: token.value };
    if (token.type === "ref") {
      if (!isOp(":")) return { type: "cell", ref: token.ref };
      at++;
      const to = tokens[at++];
      if (to?.type !== "ref") throw SYNTAX;
      return { type: "range", from: token.ref, to: to.ref };
    }
    if (token.type === "name") {
      if (!isOp("(")) {
        if (token.value === "TRUE" || token.value === "FALSE") return { type: "value", value: token.value === "TRUE" };
        return { type: "value", value: NAME };
      }
      at++;
      const args: Node[] = [];
      while (!isOp(")")) {
        // An argument left empty, as in IF(A1;;2), counts as nothing.
        args.push(isOp(";") || isOp(",") ? { type: "value", value: null } : expression(0));
        if (isOp(";") || isOp(",")) {
          at++;
          if (isOp(")")) args.push({ type: "value", value: null });
        } else if (!isOp(")")) throw SYNTAX;
      }
      at++;
      return { type: "call", name: token.value, args };
    }
    if (token.value === "(") {
      const inner = expression(0);
      expect(")");
      return inner;
    }
    // As in every spreadsheet a leading minus binds tighter than ^: =-2^2 is 4.
    if (token.value === "-") return { type: "minus", of: expression(6) };
    if (token.value === "+") return expression(6);
    throw SYNTAX;
  };
  function expression(minimum: number): Node {
    let left = primary();
    for (;;) {
      const token = peek();
      if (token?.type !== "op") return left;
      if (token.value === "%") {
        at++;
        left = { type: "percent", of: left };
        continue;
      }
      const binding = BINDING[token.value];
      if (!binding || binding < minimum || (binding === minimum && minimum === 6)) return left;
      at++;
      left = { type: "op", op: token.value, left, right: expression(binding + 1) };
    }
  }
  const tree = expression(0);
  if (at < tokens.length) throw SYNTAX;
  return tree;
}

/* ---------- Values ---------- */

const DAY = 86_400_000;
/** Day 0 is 30 December 1899, as in LibreOffice. */
const EPOCH = Date.UTC(1899, 11, 30);
export const toSerial = (year: number, month: number, day: number) =>
  Math.round((Date.UTC(year, month - 1, day) - EPOCH) / DAY);
const dateOf = (serial: number) => new Date(EPOCH + Math.round(serial * DAY));
const nowSerial = () => {
  const now = new Date();
  return (now.getTime() - now.getTimezoneOffset() * 60_000 - EPOCH) / DAY;
};

/** What typed text means: a number, percentage, amount of money, date, time, truth value or just text. */
export function readInput(raw: string): { value: Value; format?: NumberFormat; decimals?: number } {
  const text = raw.trim();
  if (!text) return { value: raw ? raw : null };
  if (raw[0] === "'") return { value: raw.slice(1) };
  const [, minus, dollar, digits, fraction, exponent, percent] =
    text.match(/^(-?)(\$?)(\d{1,3}(?:,\d{3})+|\d*)(\.\d*)?(e[+-]?\d+)?(%?)$/i) ?? [];
  if (digits || (fraction && fraction.length > 1)) {
    const value =
      Number(`${minus}${digits!.replaceAll(",", "") || 0}${fraction ?? ""}${exponent ?? ""}`) / (percent ? 100 : 1);
    const decimals = Math.max(0, (fraction?.length ?? 1) - 1);
    if (percent) return { value, format: "percent", decimals };
    if (dollar) return { value, format: "currency", decimals: 2 };
    return digits!.includes(",") ? { value, format: "number", decimals } : { value };
  }
  const [, year, month, day] = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/) ?? [];
  const [, usMonth, usDay, usYear] = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/) ?? [];
  const parts = year ? [year, month, day].map(Number) : usYear ? [Number(usYear.length === 2 ? `20${usYear}` : usYear), Number(usMonth), Number(usDay)] : null; // prettier-ignore
  if (parts) {
    const serial = toSerial(parts[0]!, parts[1]!, parts[2]!);
    if (dateOf(serial).getUTCMonth() === parts[1]! - 1) return { value: serial, format: "date" };
  }
  const [, hours, minutes, seconds = "0"] = text.match(/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/) ?? [];
  if (hours) return { value: (Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)) / 86400, format: "time" };
  if (/^(true|false)$/i.test(text)) return { value: text.toLowerCase() === "true", format: "boolean" };
  return { value: raw };
}

/** Rounds away what binary fractions add, so that 0.1+0.2 shows as 0.3. */
const tidy = (value: number) => Number(value.toPrecision(12));
const pad = (value: number) => String(value).padStart(2, "0");

/** A value as the cell shows it. */
export function display(value: Value, style: CellStyle = {}): string {
  if (value === null) return "";
  if (value instanceof CellError) return value.code;
  if (typeof value === "string") return value;
  const { format = typeof value === "boolean" ? "boolean" : "general" } = style;
  if (format === "boolean" || (typeof value === "boolean" && format === "general")) return value ? "TRUE" : "FALSE";
  const number = Number(value);
  const fixed = (decimals: number, input = number) =>
    input.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (format === "number") return fixed(style.decimals ?? 2);
  if (format === "percent") return `${fixed(style.decimals ?? 2, number * 100)}%`;
  if (format === "currency") return `${number < 0 ? "-" : ""}$${fixed(style.decimals ?? 2, Math.abs(number))}`;
  if (format === "date" || format === "time" || format === "datetime") {
    const date = dateOf(number);
    const day = `${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/${date.getUTCFullYear()}`;
    const time = `${pad(format === "time" ? Math.floor(number * 24 + 1e-9) : date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
    return format === "date" ? day : format === "time" ? `${time}:${pad(date.getUTCSeconds())}` : `${day} ${time}`;
  }
  if (style.decimals !== undefined) return number.toFixed(style.decimals);
  if (!Number.isFinite(number)) return NUM.code;
  const plain = tidy(number);
  const size = Math.abs(plain);
  if (size && (size >= 1e15 || size < 1e-9))
    return plain
      .toExponential()
      .toUpperCase()
      .replace(/E([+-])(\d)$/, "E$10$2");
  return String(Number(plain.toFixed(10)));
}

type Matrix = Value[][];
type Arg = Value | Matrix;
const isMatrix = (arg: Arg | undefined): arg is Matrix => Array.isArray(arg);
const flat = (args: Arg[]): Value[] => args.flatMap((arg) => (isMatrix(arg) ? arg.flat() : [arg]));
const single = (arg: Arg | undefined): Value => (isMatrix(arg) ? (arg[0]?.[0] ?? null) : (arg ?? null));

function num(arg: Arg | undefined): number {
  const value = single(arg);
  if (value instanceof CellError) throw value;
  if (typeof value !== "string") return Number(value ?? 0);
  const read = readInput(value).value;
  if (typeof read !== "number") throw VALUE;
  return read;
}
function str(arg: Arg | undefined): string {
  const value = single(arg);
  if (value instanceof CellError) throw value;
  return display(value);
}
function bool(arg: Arg | undefined): boolean {
  const value = single(arg);
  if (typeof value === "string") throw VALUE;
  return num(value) !== 0;
}
/** The numbers in the arguments. Text and empty cells inside ranges do not count, errors spread. */
function numbers(args: Arg[]): number[] {
  return args.flatMap((arg) => {
    if (!isMatrix(arg)) return arg === null ? [] : [num(arg)];
    return arg.flat().flatMap((value) => {
      if (value instanceof CellError) throw value;
      return typeof value === "number" ? [value] : [];
    });
  });
}
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const some = (values: number[]) => {
  if (!values.length) throw DIV0;
  return values;
};
const mean = (values: number[]) => sum(some(values)) / values.length;
const variance = (values: number[], less: number) => {
  if (values.length <= less) throw DIV0;
  const middle = mean(values);
  return sum(values.map((value) => (value - middle) ** 2)) / (values.length - less);
};
const valid = (value: number) => {
  if (!Number.isFinite(value)) throw NUM;
  return value;
};

function compare(a: Value, b: Value): number {
  const rank = (value: Value) => (typeof value === "string" ? 1 : typeof value === "boolean" ? 2 : 0);
  if (a === null && typeof b === "string") return b ? -1 : 0;
  if (b === null && typeof a === "string") return a ? 1 : 0;
  if (rank(a) !== rank(b)) return rank(a) - rank(b);
  if (typeof a === "string") return a.localeCompare(b as string, "en", { sensitivity: "accent" });
  return tidy(Number(a)) - tidy(Number(b));
}
/** ">=10", "<>x", "app*" and plain values, as COUNTIF and SUMIF take them. */
function criterion(arg: Arg | undefined): (value: Value) => boolean {
  const wanted = single(arg);
  const [, op = "=", text = ""] = typeof wanted === "string" ? (wanted.match(/^(<>|<=|>=|=|<|>)?(.*)$/s) ?? []) : [];
  const target = typeof wanted === "string" ? readInput(text).value : wanted;
  if (typeof target === "string" && /[*?]/.test(target) && /^(=|<>)$/.test(op)) {
    const pattern = target
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replaceAll("*", ".*")
      .replaceAll("?", ".");
    const matcher = new RegExp(`^${pattern}$`, "is");
    return (value) => matcher.test(display(value)) === (op === "=");
  }
  return (value) => {
    if (value instanceof CellError) return false;
    if (op === "=")
      return target === null ? value === null || value === "" : value !== null && compare(value, target) === 0;
    if (op === "<>") return value === null || compare(value, target) !== 0;
    if (value === null || typeof value !== typeof target) return false;
    const order = compare(value, target);
    return op === "<" ? order < 0 : op === ">" ? order > 0 : op === "<=" ? order <= 0 : order >= 0;
  };
}
const matrix = (arg: Arg | undefined): Matrix => (isMatrix(arg) ? arg : [[arg ?? null]]);
function conditional(args: Arg[]): number[] {
  const tested = matrix(args[0]).flat();
  const values = args[2] === undefined ? tested : matrix(args[2]).flat();
  const fits = criterion(args[1]);
  return tested.flatMap((value, index) => (fits(value) && typeof values[index] === "number" ? [values[index]] : []));
}
function lookup(args: Arg[], table: Matrix, index: number): Value {
  if (index < 1 || index > (table[0]?.length ?? 0)) throw REF;
  const wanted = single(args[0]);
  if (args[3] !== undefined && !bool(args[3])) {
    const fits = criterion(wanted);
    return (table.find((row) => fits(row[0]!)) ?? fail(NA))[index - 1]!;
  }
  return (table.findLast((row) => row[0] !== null && compare(row[0]!, wanted) <= 0) ?? fail(NA))[index - 1]!;
}
const fail = (error: CellError): never => {
  throw error;
};
const transpose = (rows: Matrix): Matrix => (rows[0] ?? []).map((_, col) => rows.map((row) => row[col]!));
const roundTo = (round: (value: number) => number) => (args: Arg[]) => {
  const [value, places] = [num(args[0]), 10 ** num(args[1])];
  return (Math.sign(value) * round(tidy(Math.abs(value) * places))) / places;
};
const onDate = (part: (date: Date) => number) => (args: Arg[]) => part(dateOf(num(args[0])));
const addMonths = (serial: number, months: number, end = false) => {
  const date = dateOf(serial);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months + 1, 0)).getUTCDate();
  return toSerial(
    date.getUTCFullYear(),
    date.getUTCMonth() + months + 1,
    end ? last : Math.min(date.getUTCDate(), last),
  );
};
const factorial = (value: number): number => (value > 1 ? value * factorial(value - 1) : 1);
const divisor = (a: number, b: number): number => (b ? divisor(b, a % b) : a);
const sorted = (arg: Arg | undefined) => numbers([arg ?? null]).toSorted((a, b) => a - b);
const pick = (values: number[], index: number) => values[index] ?? fail(NUM);
const payment = (rate: number, count: number, now: number, later = 0) =>
  rate ? -(rate * (now * (1 + rate) ** count + later)) / ((1 + rate) ** count - 1) : -(now + later) / count;

type Fn = [usage: string, run: (args: Arg[]) => Value | Matrix];
/** Everything that takes plain arguments; IF and the like, which skip some, are in `evaluator`. */
export const FUNCTIONS: Record<string, Fn> = {
  SUM: ["Number 1; Number 2; …", (args) => sum(numbers(args))],
  AVERAGE: ["Number 1; Number 2; …", (args) => mean(numbers(args))],
  MIN: ["Number 1; Number 2; …", (args) => Math.min(...(numbers(args).length ? numbers(args) : [0]))],
  MAX: ["Number 1; Number 2; …", (args) => Math.max(...(numbers(args).length ? numbers(args) : [0]))],
  COUNT: ["Value 1; Value 2; …", (args) => flat(args).filter((value) => typeof value === "number").length],
  COUNTA: ["Value 1; Value 2; …", (args) => flat(args).filter((value) => value !== null).length],
  COUNTBLANK: ["Range", (args) => flat(args).filter((value) => value === null || value === "").length],
  COUNTIF: ["Range; Criteria", (args) => matrix(args[0]).flat().filter(criterion(args[1])).length],
  SUMIF: ["Range; Criteria; Sum range", (args) => sum(conditional(args))],
  AVERAGEIF: ["Range; Criteria; Average range", (args) => mean(conditional(args))],
  PRODUCT: ["Number 1; Number 2; …", (args) => numbers(args).reduce((total, value) => total * value, 1)],
  SUMPRODUCT: [
    "Array 1; Array 2; …",
    (args) => sum(matrix(args[0]).flat().map((_, index) => args.reduce<number>((total, arg) => total * (Number(matrix(arg).flat()[index]) || 0), 1))), // prettier-ignore
  ],
  SUMSQ: ["Number 1; Number 2; …", (args) => sum(numbers(args).map((value) => value * value))],
  MEDIAN: [
    "Number 1; Number 2; …",
    (args) => {
      const values = some(numbers(args)).toSorted((a, b) => a - b);
      const half = values.length / 2;
      return values.length % 2 ? values[Math.floor(half)]! : (values[half - 1]! + values[half]!) / 2;
    },
  ],
  MODE: [
    "Number 1; Number 2; …",
    (args) => {
      const counts = new Map<number, number>();
      for (const value of numbers(args)) counts.set(value, (counts.get(value) ?? 0) + 1);
      const best = Math.max(...counts.values());
      return best > 1 ? [...counts].find(([, count]) => count === best)![0] : fail(NA);
    },
  ],
  STDEV: ["Number 1; Number 2; …", (args) => Math.sqrt(variance(numbers(args), 1))],
  STDEVP: ["Number 1; Number 2; …", (args) => Math.sqrt(variance(numbers(args), 0))],
  VAR: ["Number 1; Number 2; …", (args) => variance(numbers(args), 1)],
  VARP: ["Number 1; Number 2; …", (args) => variance(numbers(args), 0)],
  LARGE: ["Data; Rank", (args) => pick(sorted(args[0]).toReversed(), num(args[1]) - 1)],
  SMALL: ["Data; Rank", (args) => pick(sorted(args[0]), num(args[1]) - 1)],
  RANK: [
    "Value; Data; Type",
    (args) => {
      const values = args[2] !== undefined && bool(args[2]) ? sorted(args[1]) : sorted(args[1]).toReversed();
      return values.indexOf(num(args[0])) + 1 || fail(NA);
    },
  ],
  AND: ["Logical value 1; …", (args) => flat(args).every((value) => value === null || bool(value))],
  OR: ["Logical value 1; …", (args) => flat(args).some((value) => value !== null && bool(value))],
  XOR: ["Logical value 1; …", (args) => flat(args).filter((value) => value !== null && bool(value)).length % 2 === 1],
  NOT: ["Logical value", (args) => !bool(args[0])],
  TRUE: ["", () => true],
  FALSE: ["", () => false],
  ROUND: ["Number; Count", roundTo((value) => Math.floor(value + 0.5))],
  ROUNDUP: ["Number; Count", roundTo(Math.ceil)],
  ROUNDDOWN: ["Number; Count", roundTo(Math.floor)],
  TRUNC: ["Number; Count", roundTo(Math.floor)],
  INT: ["Number", (args) => Math.floor(num(args[0]))],
  CEILING: ["Number; Significance", (args) => Math.ceil(num(args[0]) / (num(args[1] ?? 1) || 1)) * num(args[1] ?? 1)],
  FLOOR: ["Number; Significance", (args) => Math.floor(num(args[0]) / (num(args[1] ?? 1) || 1)) * num(args[1] ?? 1)],
  ABS: ["Number", (args) => Math.abs(num(args[0]))],
  SIGN: ["Number", (args) => Math.sign(num(args[0]))],
  SQRT: ["Number", (args) => valid(Math.sqrt(num(args[0])))],
  POWER: ["Base; Exponent", (args) => valid(num(args[0]) ** num(args[1]))],
  MOD: [
    "Dividend; Divisor",
    (args) => {
      const [value, by] = [num(args[0]), num(args[1])];
      return by ? value - by * Math.floor(value / by) : fail(DIV0);
    },
  ],
  QUOTIENT: ["Numerator; Denominator", (args) => (num(args[1]) ? Math.trunc(num(args[0]) / num(args[1])) : fail(DIV0))],
  EXP: ["Number", (args) => Math.exp(num(args[0]))],
  LN: ["Number", (args) => valid(Math.log(num(args[0])))],
  LOG: ["Number; Base", (args) => valid(Math.log(num(args[0])) / Math.log(num(args[1] ?? 10)))],
  LOG10: ["Number", (args) => valid(Math.log10(num(args[0])))],
  PI: ["", () => Math.PI],
  SIN: ["Number", (args) => Math.sin(num(args[0]))],
  COS: ["Number", (args) => Math.cos(num(args[0]))],
  TAN: ["Number", (args) => Math.tan(num(args[0]))],
  ASIN: ["Number", (args) => valid(Math.asin(num(args[0])))],
  ACOS: ["Number", (args) => valid(Math.acos(num(args[0])))],
  ATAN: ["Number", (args) => Math.atan(num(args[0]))],
  RADIANS: ["Number", (args) => (num(args[0]) * Math.PI) / 180],
  DEGREES: ["Number", (args) => (num(args[0]) * 180) / Math.PI],
  RAND: ["", () => Math.random()],
  RANDBETWEEN: ["Bottom; Top", (args) => num(args[0]) + Math.floor(Math.random() * (num(args[1]) - num(args[0]) + 1))],
  FACT: ["Number", (args) => valid(num(args[0]) < 0 || num(args[0]) > 170 ? NaN : factorial(Math.floor(num(args[0]))))],
  COMBIN: ["Number 1; Number 2", (args) => valid(Math.round(factorial(num(args[0])) / factorial(num(args[1])) / factorial(num(args[0]) - num(args[1]))))], // prettier-ignore
  GCD: ["Integer 1; Integer 2; …", (args) => numbers(args).reduce(divisor, 0)],
  LCM: ["Integer 1; Integer 2; …", (args) => numbers(args).reduce((a, b) => (a * b) / divisor(a, b), 1)],
  CONCATENATE: ["Text 1; Text 2; …", (args) => args.map(str).join("")],
  CONCAT: ["Text 1; Text 2; …", (args) => flat(args).map(str).join("")],
  TEXTJOIN: [
    "Delimiter; Skip empty cells; Text 1; …",
    (args) => flat(args.slice(2)).map(str).filter((text) => text || !bool(args[1])).join(str(args[0])), // prettier-ignore
  ],
  LEFT: ["Text; Number", (args) => str(args[0]).slice(0, args[1] === undefined ? 1 : num(args[1]))],
  RIGHT: [
    "Text; Number",
    (args) => {
      const count = args[1] === undefined ? 1 : num(args[1]);
      return count ? str(args[0]).slice(-count) : "";
    },
  ],
  MID: ["Text; Start; Number", (args) => str(args[0]).slice(num(args[1]) - 1, num(args[1]) - 1 + num(args[2]))],
  LEN: ["Text", (args) => str(args[0]).length],
  UPPER: ["Text", (args) => str(args[0]).toUpperCase()],
  LOWER: ["Text", (args) => str(args[0]).toLowerCase()],
  PROPER: [
    "Text",
    (args) =>
      str(args[0])
        .toLowerCase()
        .replace(/(^|[^\p{L}'])\p{L}/gu, (part) => part.toUpperCase()),
  ],
  TRIM: ["Text", (args) => str(args[0]).trim().replace(/ +/g, " ")],
  SUBSTITUTE: [
    "Text; Search text; New text; Occurrence",
    (args) => {
      const parts = str(args[0]).split(str(args[1]) || "\0");
      if (args[3] === undefined) return parts.join(str(args[2]));
      const at = num(args[3]);
      return at >= parts.length
        ? str(args[0])
        : [parts.slice(0, at).join(str(args[1])), parts.slice(at).join(str(args[1]))].join(str(args[2]));
    },
  ],
  REPLACE: [
    "Text; Position; Length; New text",
    (args) =>
      str(args[0]).slice(0, num(args[1]) - 1) + str(args[3]) + str(args[0]).slice(num(args[1]) - 1 + num(args[2])),
  ],
  FIND: [
    "Find text; Text; Position",
    (args) => str(args[1]).indexOf(str(args[0]), num(args[2] ?? 1) - 1) + 1 || fail(VALUE),
  ],
  SEARCH: [
    "Find text; Text; Position",
    (args) =>
      str(args[1])
        .toLowerCase()
        .indexOf(str(args[0]).toLowerCase(), num(args[2] ?? 1) - 1) + 1 || fail(VALUE),
  ],
  REPT: ["Text; Number", (args) => str(args[0]).repeat(Math.max(0, num(args[1])))],
  EXACT: ["Text 1; Text 2", (args) => str(args[0]) === str(args[1])],
  VALUE: ["Text", (args) => num(args[0])],
  FIXED: ["Number; Decimals", (args) => display(num(args[0]), { format: "number", decimals: num(args[1] ?? 2) })],
  CHAR: ["Number", (args) => String.fromCodePoint(num(args[0]))],
  CODE: ["Text", (args) => str(args[0]).codePointAt(0) ?? fail(VALUE)],
  TODAY: ["", () => Math.floor(nowSerial())],
  NOW: ["", nowSerial],
  DATE: ["Year; Month; Day", (args) => toSerial(num(args[0]), num(args[1]), num(args[2]))],
  TIME: ["Hour; Minute; Second", (args) => (num(args[0]) * 3600 + num(args[1]) * 60 + num(args[2])) / 86400],
  YEAR: ["Date", onDate((date) => date.getUTCFullYear())],
  MONTH: ["Date", onDate((date) => date.getUTCMonth() + 1)],
  DAY: ["Date", onDate((date) => date.getUTCDate())],
  HOUR: ["Time", onDate((date) => date.getUTCHours())],
  MINUTE: ["Time", onDate((date) => date.getUTCMinutes())],
  SECOND: ["Time", onDate((date) => date.getUTCSeconds())],
  WEEKDAY: [
    "Date; Type",
    (args) => {
      const day = dateOf(num(args[0])).getUTCDay();
      const type = args[1] === undefined ? 1 : num(args[1]);
      return type === 1 ? day + 1 : type === 2 ? ((day + 6) % 7) + 1 : (day + 6) % 7;
    },
  ],
  DAYS: ["Date 2; Date 1", (args) => num(args[0]) - num(args[1])],
  EDATE: ["Start date; Months", (args) => addMonths(num(args[0]), num(args[1]))],
  EOMONTH: ["Start date; Months", (args) => addMonths(num(args[0]), num(args[1]), true)],
  VLOOKUP: [
    "Search criterion; Array; Index; Sorted range lookup",
    (args) => lookup(args, matrix(args[1]), num(args[2])),
  ],
  HLOOKUP: ["Search criterion; Array; Index; Sorted", (args) => lookup(args, transpose(matrix(args[1])), num(args[2]))],
  INDEX: [
    "Reference; Row; Column",
    (args) => {
      const rows = matrix(args[0]);
      // A single row or column takes one index.
      const [row, col] =
        rows.length === 1 && args[2] === undefined ? [1, num(args[1])] : [num(args[1]), num(args[2] ?? 1)];
      return rows[row - 1]?.[col - 1] === undefined ? fail(REF) : rows[row - 1]![col - 1]!;
    },
  ],
  MATCH: [
    "Search criterion; Lookup array; Type",
    (args) => {
      const values = matrix(args[1]).flat();
      const type = args[2] === undefined ? 1 : num(args[2]);
      const wanted = single(args[0]);
      const at = type === 0 ? values.findIndex(criterion(wanted)) : values.findLastIndex((value) => value !== null && compare(value, wanted) * type <= 0); // prettier-ignore
      return at + 1 || fail(NA);
    },
  ],
  CHOOSE: ["Index; Value 1; …", (args) => single(args[num(args[0])] ?? fail(VALUE))],
  ROWS: ["Array", (args) => matrix(args[0]).length],
  COLUMNS: ["Array", (args) => matrix(args[0])[0]?.length ?? 0],
  ISBLANK: ["Value", (args) => single(args[0]) === null],
  ISNUMBER: ["Value", (args) => typeof single(args[0]) === "number"],
  ISTEXT: ["Value", (args) => typeof single(args[0]) === "string"],
  ISEVEN: ["Value", (args) => Math.trunc(num(args[0])) % 2 === 0],
  ISODD: ["Value", (args) => Math.trunc(num(args[0])) % 2 !== 0],
  NA: ["", () => NA],
  PMT: ["Rate; NPER; PV; FV", (args) => payment(num(args[0]), num(args[1]), num(args[2]), num(args[3] ?? 0))],
  FV: [
    "Rate; NPER; PMT; PV",
    (args) => {
      const [rate, count, each, now] = [num(args[0]), num(args[1]), num(args[2]), num(args[3] ?? 0)];
      return rate ? -(now * (1 + rate) ** count + (each * ((1 + rate) ** count - 1)) / rate) : -(now + each * count);
    },
  ],
};
/** Functions that look at their arguments one by one, or at the cell they are in. */
const SPECIAL: Record<string, string> = {
  IF: "Test; Then value; Otherwise value",
  IFS: "Test 1; Result 1; Test 2; Result 2; …",
  IFERROR: "Value; Alternative value",
  IFNA: "Value; Alternative value",
  SWITCH: "Expression; Value 1; Result 1; …; Default",
  ISERROR: "Value",
  ISNA: "Value",
  ISFORMULA: "Reference",
  ROW: "Reference",
  COLUMN: "Reference",
};
export const usageOf = (name: string): string | undefined => SPECIAL[name] ?? FUNCTIONS[name]?.[0];
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(SPECIAL)].toSorted();
const DATE_FUNCTIONS = /^=\s*(TODAY|DATE|EDATE|EOMONTH)\(/i;

/** Gives the value of any cell of a book. Values are worked out when first asked for and then kept. */
export function evaluator(book: Book): (sheet: number, pos: Pos) => Value {
  const known = new Map<string, Value>();
  const running = new Set<string>();

  function valueAt(sheet: number, pos: Pos): Value {
    const name = cellName(pos);
    const cell = book[sheet]?.cells[name];
    if (!cell) return null;
    if (cell.style?.format === "text") return cell.raw;
    if (cell.raw[0] !== "=") return readInput(cell.raw).value;
    const key = `${sheet}!${name}`;
    if (known.has(key)) return known.get(key)!;
    if (running.has(key)) return CIRCULAR;
    running.add(key);
    let value: Value;
    try {
      value = single(run(parse(cell.raw.slice(1)), sheet, pos)) ?? 0;
      if (typeof value === "number" && !Number.isFinite(value)) value = NUM;
    } catch (error) {
      // A long chain of cells runs out of stack before it runs out of patience.
      value = error instanceof CellError ? error : error instanceof RangeError ? NUM : SYNTAX;
    }
    running.delete(key);
    known.set(key, value);
    return value;
  }

  const sheetOf = (ref: Ref, sheet: number) => {
    if (ref.sheet === undefined) return sheet;
    const found = book.findIndex(({ name }) => name.toLowerCase() === ref.sheet!.toLowerCase());
    return found < 0 ? fail(REF) : found;
  };

  function run(node: Node, sheet: number, at: Pos): Arg {
    switch (node.type) {
      case "value":
        return node.value;
      case "cell":
        return valueAt(sheetOf(node.ref, sheet), node.ref);
      case "range": {
        const area = areaOf(node.from, node.to);
        const target = sheetOf(node.from, sheet);
        // Whole columns are fine: only the rows in use are read.
        const bottom = Math.min(area.bottom, Math.max(area.top, usedArea(book[target]!).bottom));
        return Array.from({ length: bottom - area.top + 1 }, (_, row) =>
          Array.from({ length: area.right - area.left + 1 }, (_, col) =>
            valueAt(target, { row: area.top + row, col: area.left + col }),
          ),
        );
      }
      case "minus":
        return -num(run(node.of, sheet, at));
      case "percent":
        return num(run(node.of, sheet, at)) / 100;
      case "op":
        return operate(node.op, run(node.left, sheet, at), run(node.right, sheet, at));
      case "call":
        return call(node.name, node.args, sheet, at);
    }
  }

  function operate(op: string, a: Arg, b: Arg): Value {
    if (op === "&") return str(a) + str(b);
    if (op in BINDING && BINDING[op] === 1) {
      const [left, right] = [single(a), single(b)];
      if (left instanceof CellError) throw left;
      if (right instanceof CellError) throw right;
      const order = compare(left, right);
      return {
        "=": order === 0,
        "<>": order !== 0,
        "<": order < 0,
        ">": order > 0,
        "<=": order <= 0,
        ">=": order >= 0,
      }[op]!;
    }
    const [left, right] = [num(a), num(b)];
    if (op === "/" && right === 0) throw DIV0;
    return { "+": left + right, "-": left - right, "*": left * right, "/": left / right, "^": left ** right }[op]!;
  }

  function call(name: string, args: Node[], sheet: number, at: Pos): Arg {
    const arg = (index: number): Arg => (args[index] ? run(args[index], sheet, at) : null);
    /** The argument's value with an error as a value instead of an exception. */
    const attempt = (index: number): Value => {
      try {
        return single(arg(index));
      } catch (error) {
        if (error instanceof CellError) return error;
        throw error;
      }
    };
    const first = args[0];
    switch (name) {
      case "IF":
        if (bool(arg(0))) return args.length > 1 ? (arg(1) ?? 0) : true;
        return args.length > 2 ? (arg(2) ?? 0) : false;
      case "IFS":
        for (let index = 0; index + 1 < args.length; index += 2) if (bool(arg(index))) return arg(index + 1);
        return NA;
      case "SWITCH": {
        const wanted = single(arg(0));
        for (let index = 1; index + 1 < args.length; index += 2)
          if (compare(wanted, single(arg(index))) === 0) return arg(index + 1);
        return args.length % 2 === 0 ? arg(args.length - 1) : NA;
      }
      case "IFERROR": {
        const value = attempt(0);
        return value instanceof CellError ? arg(1) : value;
      }
      case "IFNA": {
        const value = attempt(0);
        return value === NA ? arg(1) : value;
      }
      case "ISERROR":
        return attempt(0) instanceof CellError;
      case "ISNA":
        return attempt(0) === NA;
      case "ISFORMULA":
        return (
          first?.type === "cell" && !!book[sheetOf(first.ref, sheet)]?.cells[cellName(first.ref)]?.raw.startsWith("=")
        );
      case "ROW":
      case "COLUMN": {
        const pos = first?.type === "cell" ? first.ref : first?.type === "range" ? first.from : at;
        return (name === "ROW" ? pos.row : pos.col) + 1;
      }
    }
    const known = FUNCTIONS[name];
    if (!known) throw NAME;
    return known[1](args.map((_, index) => arg(index)));
  }
  return valueAt;
}

/** How a cell's value is shown: its own format, or the one that what was typed asks for. */
export function styleOf(cell: Cell | undefined): CellStyle {
  if (!cell) return {};
  if (cell.style?.format) return cell.style;
  const { format, decimals } = cell.raw[0] === "=" ? { format: DATE_FUNCTIONS.test(cell.raw) ? ("date" as const) : /^=\s*NOW\(/i.test(cell.raw) ? ("datetime" as const) : undefined, decimals: undefined } : readInput(cell.raw); // prettier-ignore
  return format ? { decimals, ...cell.style, format } : (cell.style ?? {});
}

/* ---------- Changing a sheet ---------- */

const isEmpty = (cell: Cell | undefined) => !cell || (!cell.raw && !Object.values(cell.style ?? {}).some(Boolean));
/** Sets cells by name; an empty cell without a style is removed. */
export function setCells(sheet: Sheet, changes: Record<string, Cell | undefined>): Sheet {
  const cells = { ...sheet.cells };
  for (const [name, cell] of Object.entries(changes)) {
    if (isEmpty(cell)) delete cells[name];
    else cells[name] = cell!;
  }
  return { ...sheet, cells };
}
export function* cellsIn(area: Area): Generator<Pos> {
  for (let row = area.top; row <= area.bottom; row++)
    for (let col = area.left; col <= area.right; col++) yield { row, col };
}

/** Inserts (`count` > 0) or removes rows or columns at `at` in one sheet; formulas in every sheet follow. */
export function resize(book: Book, index: number, axis: "row" | "col", at: number, count: number): Book {
  const target = book[index]!;
  const move = (value: number) => (value < at ? value : count < 0 && value < at - count ? -1 : value + count);
  const follow = (raw: string, own: boolean) =>
    mapRefs(raw, (ref, other, isEnd) => {
      const mine = ref.sheet === undefined ? own : ref.sheet.toLowerCase() === target.name.toLowerCase();
      if (!mine) return ref;
      const next = move(ref[axis]);
      // A range that loses one end keeps the cells that are left.
      if (next < 0 && other && move(other[axis]) >= 0) return { ...ref, [axis]: isEnd ? at - 1 : at };
      return next < 0 ? "#REF!" : { ...ref, [axis]: next };
    });
  return book.map((sheet, position) => {
    const own = position === index;
    const cells = Object.entries(sheet.cells).flatMap(([name, cell]): [string, Cell][] => {
      const next = { ...cell, raw: follow(cell.raw, own) };
      if (!own) return [[name, next]];
      const pos = parseCell(name)!;
      const moved = move(pos[axis]);
      return moved < 0 ? [] : [[cellName({ ...pos, [axis]: moved }), next]];
    });
    const widths = !own || axis === "row" ? sheet.widths : Object.fromEntries(Object.entries(sheet.widths).flatMap(([col, width]) => (move(Number(col)) < 0 ? [] : [[move(Number(col)), width]]))); // prettier-ignore
    return { ...sheet, cells: Object.fromEntries(cells), widths };
  });
}
/** Sorts the rows of `area` by one column: numbers, then text, empty cells last. Formulas move with their row. */
export function sortRows(book: Book, index: number, area: Area, col: number, descending: boolean): Sheet {
  const sheet = book[index]!;
  const value = evaluator(book);
  const rows = Array.from({ length: area.bottom - area.top + 1 }, (_, offset) => area.top + offset);
  const order = rows.toSorted((a, b) => {
    const [left, right] = [value(index, { row: a, col }), value(index, { row: b, col })];
    if (left === null || right === null) return Number(left === null) - Number(right === null);
    return compare(left, right) * (descending ? -1 : 1);
  });
  const changes: Record<string, Cell | undefined> = {};
  order.forEach((from, offset) => {
    for (let column = area.left; column <= area.right; column++) {
      const cell = sheet.cells[cellName({ row: from, col: column })];
      const row = area.top + offset;
      changes[cellName({ row, col: column })] = cell && { ...cell, raw: shiftFormula(cell.raw, row - from, 0) };
    }
  });
  return setCells(sheet, changes);
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]; // prettier-ignore
const LISTS = [WEEKDAYS, MONTHS, WEEKDAYS.map((day) => day.slice(0, 3)), MONTHS.map((month) => month.slice(0, 3))];

/** What dragging the fill handle writes `step` cells after the end of `source` (before it when `step` < 0). */
export function fillValue(source: string[], step: number): string {
  const size = source.length;
  const base = step > 0 ? size - 1 : 0;
  const at = (((step > 0 ? step - 1 : step) % size) + size) % size;
  const reads = source.map((raw) => readInput(raw));
  if (source.every((raw, index) => raw[0] !== "=" && typeof reads[index]!.value === "number")) {
    const values = reads.map(({ value }) => value as number);
    const by = size > 1 ? values[1]! - values[0]! : 1;
    const value = values[base]! + by * step;
    const { format, decimals } = reads[0]!;
    if (format === "date") return dateOf(value).toISOString().slice(0, 10);
    return format ? display(value, { format, decimals }) : String(tidy(value));
  }
  const text = source[base]!;
  for (const list of LISTS) {
    const start = list.findIndex((word) => word.toLowerCase() === text.toLowerCase());
    if (start >= 0) return list[(((start + step) % list.length) + list.length) % list.length]!;
  }
  const [, stem, digits] = text.match(/^(.*?\D)(\d+)$/) ?? [];
  if (size === 1 && stem && text[0] !== "=")
    return stem + String(Math.max(0, Number(digits) + step)).padStart(digits!.length, "0");
  return source[at]!;
}

/* ---------- Text files and the clipboard ---------- */

export function parseDelimited(
  text: string,
  separator = text.includes("\t") ? "\t" : guessSeparator(text),
): string[][] {
  const rows: string[][] = [[]];
  let at = 0;
  const source = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n$/, "");
  while (at <= source.length) {
    let field = "";
    if (source[at] === '"') {
      for (at++; at < source.length; at++) {
        if (source[at] !== '"') field += source[at];
        else if (source[at + 1] === '"') field += source[++at];
        else break;
      }
      at++;
    }
    while (at < source.length && source[at] !== separator && source[at] !== "\n") field += source[at++];
    rows.at(-1)!.push(field);
    if (at >= source.length) break;
    if (source[at++] === "\n") rows.push([]);
  }
  return rows;
}
const guessSeparator = (text: string) => {
  const line = text.split("\n", 1)[0]!;
  return line.split(";").length > line.split(",").length ? ";" : ",";
};
export const toDelimited = (rows: string[][], separator = ",") =>
  rows
    .map((row) =>
      row
        .map((field) =>
          /["\n\r]/.test(field) || field.includes(separator) ? `"${field.replaceAll('"', '""')}"` : field,
        )
        .join(separator),
    )
    .join("\n") + "\n";
/** Rows of text as a sheet; a value that only looks like a formula stays text. */
export function fromRows(rows: string[][], name = "Sheet1"): Sheet {
  const cells = rows.flatMap((row, y) =>
    row.flatMap((raw, x): [string, Cell][] =>
      raw && y < ROWS && x < COLS ? [[cellName({ row: y, col: x }), { raw }]] : [],
    ),
  );
  return { ...emptySheet(name), cells: Object.fromEntries(cells) };
}
/** The cells of `area` as shown. */
export function shownRows(book: Book, index: number, area: Area): string[][] {
  const value = evaluator(book);
  return Array.from({ length: area.bottom - area.top + 1 }, (_, y) =>
    Array.from({ length: area.right - area.left + 1 }, (_, x) => {
      const pos = { row: area.top + y, col: area.left + x };
      return display(value(index, pos), styleOf(book[index]!.cells[cellName(pos)]));
    }),
  );
}
