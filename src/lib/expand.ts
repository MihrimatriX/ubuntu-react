// Bash word expansion: one raw word (quotes included) → the arguments it stands for. In order: {a,b} braces, ~,
// $variables with their ${name%pattern} forms, $(commands), $((arithmetic)), word splitting of unquoted results, then
// * ? [] against the VFS. Assignments, `case` and [[ ]] use the same rules without splitting (expandValue, patternOf).
import { HOME, list, resolve, type Fs } from "../os/fs";
import { arithmetic } from "./arithmetic";

export class ShellError extends Error {}
/** The input stops in the middle of something, so the terminal can ask for another line instead of giving up. */
export class IncompleteError extends ShellError {}

export type Expansion = {
  vars: Record<string, string>;
  /** $1, $2… and $0. */
  args: string[];
  name: string;
  code: number;
  cwd: string;
  fs: Fs;
  /** Runs a $(command) and returns its output. */
  substitute: (command: string) => string;
};

const endsWithout = (mark: string) => new IncompleteError(`unexpected EOF while looking for matching \`${mark}'`);

/** Index of the last character of the quoted text, substitution or escaped character at `at`; `at` for plain text. */
export function spanEnd(text: string, at: number): number {
  const char = text[at];
  if (char === "\\") return Math.min(at + 1, text.length - 1);
  if (char === "$" && /[({]/.test(text[at + 1] ?? "")) return closing(text, at + 1);
  if (char === "$" && text[at + 1] === "'") {
    for (let i = at + 2; i < text.length; i++)
      if (text[i] === "\\") i++;
      else if (text[i] === "'") return i;
    throw endsWithout("'");
  }
  if (char === "'") {
    const end = text.indexOf("'", at + 1);
    if (end === -1) throw endsWithout("'");
    return end;
  }
  if (char === '"' || char === "`") {
    for (let i = at + 1; i < text.length; i++) {
      if (text[i] === char) return i;
      if (text[i] !== "'" && text[i] !== '"' && !text.startsWith("$'", i)) i = spanEnd(text, i);
    }
    throw endsWithout(char);
  }
  return at;
}

/** Index of the bracket that closes the one at `open`, skipping quoted text and nested pairs. */
export function closing(text: string, open: number): number {
  const [left, right] = [text[open]!, { "(": ")", "{": "}" }[text[open]!]!];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const char = text[i];
    if (char === left) depth++;
    else if (char === right) {
      if (--depth === 0) return i;
    } else i = spanEnd(text, i);
  }
  throw endsWithout(right);
}

/** Expands the first unquoted {a,b} or {1..5} in a raw word, then the rest recursively. */
function braces(raw: string): string[] {
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== "{") {
      i = spanEnd(raw, i);
      continue;
    }
    const end = raw.indexOf("}", i);
    if (end === -1) return [raw];
    const body = raw.slice(i + 1, end);
    const range = /^(-?\d+)\.\.(-?\d+)(?:\.\.-?(\d+))?$/.exec(body);
    let options = body.includes(",") ? body.split(",") : [];
    if (range) {
      const [from, to, step] = [Number(range[1]), Number(range[2]), Number(range[3] ?? 1) || 1];
      options = Array.from({ length: Math.min(Math.floor(Math.abs(to - from) / step), 99_999) + 1 }, (_, index) =>
        String(from + (to > from ? index : -index) * step),
      );
    } else if (/^[A-Za-z]\.\.[A-Za-z]$/.test(body)) {
      const [from, to] = [body.charCodeAt(0), body.charCodeAt(3)];
      options = Array.from({ length: Math.abs(to - from) + 1 }, (_, index) =>
        String.fromCharCode(from + (to > from ? index : -index)),
      );
    }
    if (options.length) return options.flatMap((option) => braces(raw.slice(0, i) + option + raw.slice(end + 1)));
  }
  return [raw];
}

/** Value of a variable or special parameter; undefined when it is not set. */
function lookup(name: string, { vars, args, name: script, code }: Expansion): string | undefined {
  if (name === "?") return String(code);
  if (name === "$") return "4242";
  if (name === "#") return String(args.length);
  if (name === "@" || name === "*") return args.length ? args.join(" ") : undefined;
  if (name === "0") return script;
  if (/^\d+$/.test(name)) return args[Number(name) - 1];
  if (name === "RANDOM") return String(Math.floor(Math.random() * 32768));
  return vars[name] ?? (name === "UID" || name === "EUID" ? "1000" : undefined);
}

/** The value for plain $name and ${name}; `set -u` makes a missing one an error. */
function valueOf(name: string, context: Expansion): string {
  const value = lookup(name, context);
  if (value === undefined && context.vars["-"]?.includes("u") && !/[@*]/.test(name))
    throw new ShellError(`${name}: unbound variable`);
  return value ?? "";
}

/** What `${body}` stands for: defaults, lengths, slices, prefixes and suffixes, replacements and case changes. */
function parameter(body: string, context: Expansion): string {
  const bad = new ShellError(`\${${body}}: bad substitution`);
  if (/^#(\w+|[@*])$/.test(body)) {
    const name = body.slice(1);
    return String(/[@*]/.test(name) ? context.args.length : valueOf(name, context).length);
  }
  const [, name, rest] = /^([A-Za-z_]\w*|\d+|[?$#@*-])(.*)$/s.exec(body) ?? [];
  if (!name || rest === undefined) throw bad;
  if (!rest) return valueOf(name, context);

  const fallback = /^(:?)([-=+?])(.*)$/s.exec(rest);
  if (fallback) {
    const [, colon, operator, word] = fallback as unknown as [string, string, string, string];
    const value = lookup(name, context);
    const missing = value === undefined || (!!colon && !value);
    if (operator === "+") return missing ? "" : expandValue(word, context);
    if (!missing) return value;
    if (operator === "?") throw new ShellError(`${name}: ${expandValue(word, context) || "parameter null or not set"}`);
    const result = expandValue(word, context);
    if (operator === "=") context.vars[name] = result;
    return result;
  }

  const value = valueOf(name, context);
  const slice = /^:([^:]+)(?::(.+))?$/s.exec(rest);
  if (slice) {
    const number = (source: string) => arithmetic(expandText(source, context), context.vars);
    const start = number(slice[1]!);
    const from = start < 0 ? Math.max(value.length + start, 0) : start;
    if (slice[2] === undefined) return value.slice(from);
    const length = number(slice[2]);
    return value.slice(from, length < 0 ? value.length + length : from + length);
  }
  const trim = /^(##?|%%?)(.*)$/s.exec(rest);
  if (trim) {
    const pattern = new RegExp(`^(?:${patternOf(trim[2]!, context)})$`, "s");
    const prefix = trim[1]![0] === "#";
    const lengths = Array.from({ length: value.length + 1 }, (_, length) => length);
    if (trim[1]!.length === 2) lengths.reverse();
    const cut = lengths.find((length) =>
      pattern.test(prefix ? value.slice(0, length) : value.slice(value.length - length)),
    );
    return cut === undefined ? value : prefix ? value.slice(cut) : value.slice(0, value.length - cut);
  }
  const replace = /^\/([/#%]?)((?:\\.|[^/\\])+)(?:\/(.*))?$/s.exec(rest);
  if (replace) {
    const [, where, pattern, text] = replace as unknown as [string, string, string, string | undefined];
    const source = `${where === "#" ? "^" : ""}(?:${patternOf(pattern, context)})${where === "%" ? "$" : ""}`;
    const replacement = expandValue(text ?? "", context);
    return value.replace(new RegExp(source, where === "/" ? "gs" : "s"), () => replacement);
  }
  if (rest === "^^") return value.toUpperCase();
  if (rest === ",,") return value.toLowerCase();
  if (rest === "^") return value.slice(0, 1).toUpperCase() + value.slice(1);
  if (rest === ",") return value.slice(0, 1).toLowerCase() + value.slice(1);
  throw bad;
}

/** Value of the `$…` or `…` at `at` and the index after it. */
function dollar(raw: string, at: number, context: Expansion): [value: string, next: number] {
  const command = (source: string) => context.substitute(source).replace(/\n+$/, "");
  if (raw[at] === "`") {
    const end = spanEnd(raw, at);
    return [command(raw.slice(at + 1, end).replace(/\\([$`\\])/g, "$1")), end + 1];
  }
  if (raw.startsWith("$((", at)) {
    const end = closing(raw, at + 1);
    if (raw[end - 1] === ")")
      return [String(arithmetic(expandText(raw.slice(at + 3, end - 1), context), context.vars)), end + 1];
  }
  if (raw[at + 1] === "(") {
    const end = closing(raw, at + 1);
    return [command(raw.slice(at + 2, end)), end + 1];
  }
  if (raw[at + 1] === "{") {
    const end = closing(raw, at + 1);
    return [parameter(raw.slice(at + 2, end), context), end + 1];
  }
  const name = /^([A-Za-z_]\w*|[\d?$#@*-])/.exec(raw.slice(at + 1))?.[0];
  return name ? [valueOf(name, context), at + 1 + name.length] : ["$", at + 1];
}

/** Expands $ and ` in text whose quotes mean nothing: here-documents, arithmetic, and (`quoted`) the inside of "…". */
export function expandText(text: string, context: Expansion, quoted = false): string {
  const special = quoted ? /[\\$`\n"]/ : /[\\$`\n]/;
  let result = "";
  for (let at = 0; at < text.length;) {
    if (text[at] === "\\" && special.test(text[at + 1] ?? "")) {
      if (text[at + 1] !== "\n") result += text[at + 1];
      at += 2;
    } else if (text[at] === "$" || text[at] === "`") {
      const [value, next] = dollar(text, at, context);
      result += value;
      at = next;
    } else result += text[at++];
  }
  return result;
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Paths matching a glob whose segments are regex sources; `text` keeps the spelling of the literal segments. */
function glob(segments: Field[], { cwd, fs }: Expansion): string[] {
  let found = [""];
  segments.forEach((segment, index) => {
    const slash = index < segments.length - 1 ? "/" : "";
    found = found.flatMap((prefix) => {
      if (!segment.magic) {
        const path = prefix + segment.text;
        return !path || fs[resolve(cwd, path)] ? [path + slash] : [];
      }
      const dir = resolve(cwd, prefix || ".");
      if (fs[dir]?.type !== "dir") return [];
      const regex = new RegExp(`^${segment.pattern}$`);
      return list(fs, dir)
        .filter((name) => regex.test(name) && (!name.startsWith(".") || segment.text.startsWith(".")))
        .filter((name) => !slash || fs[resolve(dir, name)]?.type === "dir")
        .map((name) => prefix + name + slash);
    });
  });
  return found;
}

/** One resulting word: its text, the same as a regex source, and whether an unquoted * ? [] is in it. */
type Field = { text: string; pattern: string; magic: boolean };

const CLASSES: Record<string, string> = {
  alnum: "A-Za-z0-9",
  alpha: "A-Za-z",
  blank: " \\t",
  digit: "0-9",
  lower: "a-z",
  punct: "!-/:-@\\[-`{-~",
  space: "\\s",
  upper: "A-Z",
  xdigit: "0-9A-Fa-f",
};
const ESCAPES: Record<string, string> = { n: "\n", t: "\t", r: "\r", e: "\x1b", a: "\x07" };

function fieldsOf(raw: string, context: Expansion, split: boolean): Field[] {
  // "$@" stands for every argument as a word of its own.
  if (split && /^"\$(@|\{@\})"$/.test(raw))
    return context.args.map((text) => ({ text, pattern: escapeRegex(text), magic: false }));
  const fields: Field[] = [];
  let field: Field | null = null;
  const add = (text: string, pattern = escapeRegex(text), magic = false) => {
    field ??= { text: "", pattern: "", magic: false };
    field.text += text;
    field.pattern += pattern;
    field.magic ||= magic;
  };
  const flush = () => {
    if (field) fields.push(field);
    field = null;
  };

  let at = 0;
  if (raw === "~" || raw.startsWith("~/")) {
    add(HOME);
    at = 1;
  }
  while (at < raw.length) {
    const char = raw[at]!;
    const end = spanEnd(raw, at);
    if (char === "\\") {
      if (raw[at + 1] !== undefined) add(raw[at + 1]!);
      at += 2;
    } else if (char === "'") {
      add(raw.slice(at + 1, end));
      at = end + 1;
    } else if (char === "$" && raw[at + 1] === "'") {
      add(raw.slice(at + 2, end).replace(/\\(.)/gs, (_, key: string) => ESCAPES[key] ?? key));
      at = end + 1;
    } else if (char === '"') {
      add(expandText(raw.slice(at + 1, end), context, true));
      at = end + 1;
    } else if (char === "$" || char === "`") {
      const [value, next] = dollar(raw, at, context);
      at = next;
      // An unquoted value splits into words at whitespace.
      if (split) value.split(/(\s+)/).forEach((part) => (/^\s+$/.test(part) ? flush() : part && add(part)));
      else add(value);
    } else if (char === "*" || char === "?") {
      add(char, char === "*" ? ".*" : ".", true); // matched per path segment, so "." never sees a slash
      at++;
    } else {
      const set = char === "[" && /^\[[!^]?\]?(?:\[:\w+:\]|[^\]\s$'"/])*\]/.exec(raw.slice(at))?.[0];
      if (set && set.length > 2) {
        const body = set
          .slice(1, -1)
          .replace(/^!/, "^")
          .replace(/\[:(\w+):\]|[\\[\]]/g, (part, name?: string) => (name ? (CLASSES[name] ?? "") : `\\${part}`));
        add(set, `[${body}]`, true);
        at += set.length;
      } else {
        add(char);
        at++;
      }
    }
  }
  flush();
  return fields;
}

/** A word without splitting or file names, as assignments, `case` and [[ ]] read it. */
export const expandValue = (raw: string, context: Expansion): string =>
  fieldsOf(raw, context, false)
    .map(({ text }) => text)
    .join("");

/** Regex source of a word used as a pattern: unquoted * ? [] are special, everything else is literal. */
export const patternOf = (raw: string, context: Expansion): string =>
  fieldsOf(raw, context, false)
    .map(({ pattern }) => pattern)
    .join("");

export const expandWord = (raw: string, context: Expansion): string[] =>
  braces(raw)
    .flatMap((word) => fieldsOf(word, context, true))
    .flatMap(({ text, pattern, magic }) => {
      if (!magic) return [text];
      const patterns = pattern.split("/");
      const segments = text.split("/").map((part, index) => ({
        text: part,
        pattern: patterns[index] ?? "",
        magic: patterns[index] !== escapeRegex(part),
      }));
      const matches = glob(segments, context);
      return matches.length ? matches : [text]; // like bash, a pattern without matches stays as typed
    });

/** A word as it can be typed on a command line. */
export const quote = (word: string) => (/^[\w./:=@%+-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

/** `read`: gives the words of a line to variables; the last one takes what is left. */
export function assignLine(vars: Record<string, string>, names: string[], line: string) {
  const separators = vars.IFS ?? " \t\n";
  const isSpace = separators.trim() === "";
  let left = isSpace && separators ? line.trim() : line;
  names.forEach((name, index) => {
    const at = index === names.length - 1 ? -1 : [...left].findIndex((char) => separators.includes(char));
    vars[name] = at === -1 ? left : left.slice(0, at);
    left = at === -1 ? "" : isSpace ? left.slice(at).trimStart() : left.slice(at + 1);
  });
}
