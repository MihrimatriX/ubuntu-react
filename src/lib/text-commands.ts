// Text tools for the shell: grep, sed, awk, sort, cut and friends. Each reads its file arguments, or stdin when there
// are none, and supports the options people actually type; anything else is reported as an invalid option.
import { quote } from "./expand";
import { read, resolve, stat, walk, write } from "../os/fs";
import { attempt, paint, parseFlags } from "./commands";
import type { Command, IO } from "./shell";

/** Concatenated contents of the file arguments ("-" is stdin), or stdin when there are none. */
export function input(io: IO, name: string, files: string[]): string | null {
  if (!files.length) return io.stdin;
  let text = "";
  const ok = files.every((file) =>
    attempt(io, `${name}: ${file}`, () => {
      text += file === "-" ? io.stdin : read(io.ctx.fs, resolve(io.ctx.cwd, file));
    }),
  );
  return ok ? text : null;
}

const FAILED = { out: "", code: 1 };
export const lines = (text: string) => (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
export const joined = (list: string[]) => (list.length ? `${list.join("\n")}\n` : "");

/** Splits options that take a value (-d: / -d : / --key=2) from flags and operands. */
export function options(args: string[], withValue: string) {
  const values: Record<string, string> = {};
  const rest: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    const letter = arg[1] ?? "";
    if (/^-[A-Za-z]/.test(arg) && withValue.includes(letter)) values[letter] = arg.slice(2) || (args[++i] ?? "");
    else rest.push(arg);
  }
  return { values, ...parseFlags(rest) };
}

/** A command that maps the lines of its input. */
const onLines =
  (name: string, change: (all: string[]) => string[]): Command =>
  (args, io) => {
    const text = input(io, name, args);
    return text === null ? FAILED : { out: text ? joined(change(lines(text))) : "" };
  };

const slice =
  (name: "head" | "tail"): Command =>
  (args, io) => {
    const short = args.find((arg) => /^-\d+$/.test(arg));
    const { values, rest, flags } = options(
      args.filter((arg) => arg !== short),
      "nc",
    );
    const count = Number(values.n ?? short?.slice(1) ?? 10);
    const parts: string[] = [];
    let code = 0;
    for (const file of rest.length ? rest : ["-"]) {
      const text = input(io, name, file === "-" ? [] : [file]);
      if (text === null) {
        code = 1;
        continue;
      }
      const all = text ? lines(text) : [];
      const fromStart = name === "tail" && values.n?.startsWith("+");
      const picked = fromStart
        ? all.slice(count - 1)
        : name === "head"
          ? all.slice(0, count)
          : all.slice(Math.max(0, all.length - count));
      const body = values.c
        ? name === "head"
          ? text.slice(0, Number(values.c))
          : text.slice(-Number(values.c))
        : joined(picked);
      parts.push(rest.length > 1 ? `==> ${file} <==\n${body}` : body);
    }
    if (name === "tail" && (flags.has("f") || flags.has("F")) && io.tty && rest.length && !code)
      io.effects.push({ type: "program", call: { name: "follow", command: `cat ${rest.map(quote).join(" ")}` } });
    return { out: parts.join("\n"), code };
  };

/** Translates grep/sed's basic syntax to JavaScript's: there, + ? | ( ) { } are literal unless escaped. */
const basicRegex = (source: string) =>
  source.replace(/\\?[+?|(){}]/g, (match) => (match[0] === "\\" ? match[1]! : `\\${match}`));

function regexFor(io: IO, name: string, source: string, extended: boolean, flags: string): RegExp | null {
  try {
    return new RegExp(extended ? source : basicRegex(source), flags);
  } catch {
    io.err(`${name}: Invalid regular expression`);
    return null;
  }
}

const grep: Command = (args, io) => {
  const { flags, rest, values } = options(args, "e");
  const [pattern, ...files] = values.e === undefined ? rest : [values.e, ...rest];
  if (pattern === undefined) {
    io.err("Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.");
    return { out: "", code: 2 };
  }
  let source = flags.has("F") ? pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : pattern;
  if (flags.has("w")) source = flags.has("E") || flags.has("F") ? `\\b(?:${source})\\b` : `\\b${source}\\b`;
  const regex = regexFor(io, "grep", source, flags.has("E") || flags.has("F"), flags.has("i") ? "gi" : "g");
  if (!regex) return { out: "", code: 2 };

  const recursive = flags.has("r") || flags.has("R");
  const { fs, cwd } = io.ctx;
  const sources = (files.length ? files : [recursive ? "." : "-"]).flatMap((file) => {
    const path = resolve(cwd, file);
    if (file === "-" || fs[path]?.type !== "dir") return [file];
    if (!recursive) {
      io.err(`grep: ${file}: Is a directory`);
      return [];
    }
    return walk(fs, path)
      .filter((child) => fs[child]?.type === "file" && !fs[child]?.mime?.startsWith("image/"))
      .map((child) => file.replace(/\/$/, "") + child.slice(path.length));
  });
  const named = (sources.length > 1 || recursive) && !flags.has("h");
  const out: string[] = [];
  let found = 0;
  let code = 0;
  for (const file of sources) {
    const text = file === "-" ? io.stdin : input(io, "grep", [file]);
    if (text === null) code = 2;
    if (!text) continue;
    const label = named ? paint(io, "35", file) + paint(io, "36", ":") : "";
    let count = 0;
    lines(text).forEach((line, index) => {
      regex.lastIndex = 0;
      if (regex.test(line) === flags.has("v")) return;
      count++;
      if (flags.has("c") || flags.has("l") || flags.has("q")) return;
      const prefix = label + (flags.has("n") ? paint(io, "32", `${index + 1}`) + paint(io, "36", ":") : "");
      const mark = (match: string) => match && paint(io, "01;31", match);
      if (flags.has("o")) for (const match of line.match(regex) ?? []) out.push(prefix + mark(match));
      else out.push(prefix + (flags.has("v") ? line : line.replace(regex, mark)));
    });
    found += count;
    if (flags.has("c")) out.push(`${label}${count}`);
    else if (flags.has("l") && count) out.push(paint(io, "35", file));
  }
  return { out: flags.has("q") ? "" : joined(out), code: code || (found ? 0 : 1) };
};

const wc: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const shown = (["l", "w", "m", "c"] as const).filter((flag) => (flags.size ? flags.has(flag) : flag !== "m"));
  const rows: { name: string; values: number[] }[] = [];
  let code = 0;
  for (const file of rest.length ? rest : [""]) {
    const text = input(io, "wc", file ? [file] : []);
    if (text === null) {
      code = 1;
      continue;
    }
    const counts = {
      l: (text.match(/\n/g) ?? []).length,
      w: text.split(/\s+/).filter(Boolean).length,
      m: [...text].length,
      c: new TextEncoder().encode(text).length,
    };
    rows.push({ name: file, values: shown.map((flag) => counts[flag]) });
  }
  if (rows.length > 1)
    rows.push({ name: "total", values: shown.map((_, i) => rows.reduce((sum, row) => sum + row.values[i]!, 0)) });
  // Like coreutils: one number is printed bare, columns are as wide as the largest value.
  const width =
    shown.length === 1 && rows.length === 1
      ? 0
      : rest.length
        ? Math.max(0, ...rows.flatMap((row) => row.values.map((value) => String(value).length)))
        : 7;
  return {
    out: joined(
      rows.map(
        ({ name, values }) => values.map((value) => String(value).padStart(width)).join(" ") + (name && ` ${name}`),
      ),
    ),
    code,
  };
};

const sort: Command = (args, io) => {
  const { flags, rest, values } = options(args, "kt");
  const text = input(io, "sort", rest);
  if (text === null) return { out: "", code: 2 };
  const field = Number.parseInt(values.k ?? "0");
  const key = (line: string) => (field ? (line.split(values.t ?? /\s+/)[field - 1] ?? "") : line);
  const numeric = flags.has("n") || /n/.test(values.k ?? "");
  const human = (value: string) =>
    (Number.parseFloat(value) || 0) * 1024 ** Math.max(0, " KMGT".indexOf(/[KMGT]/.exec(value)?.[0] ?? " "));
  const order = (a: string, b: string) =>
    (flags.has("h")
      ? human(key(a)) - human(key(b))
      : numeric
        ? (Number.parseFloat(key(a)) || 0) - (Number.parseFloat(key(b)) || 0)
        : key(a).localeCompare(key(b))) || a.localeCompare(b);
  let all = text ? lines(text).sort(order) : [];
  if (flags.has("r")) all.reverse();
  if (flags.has("u")) all = [...new Set(all)];
  return { out: joined(all) };
};

const uniq: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const text = input(io, "uniq", rest);
  if (text === null) return FAILED;
  const groups: { line: string; count: number }[] = [];
  for (const line of text ? lines(text) : []) {
    const last = groups.at(-1);
    if (last?.line === line) last.count++;
    else groups.push({ line, count: 1 });
  }
  const kept = groups.filter(({ count }) => (!flags.has("d") || count > 1) && (!flags.has("u") || count === 1));
  return {
    out: joined(kept.map(({ line, count }) => (flags.has("c") ? `${String(count).padStart(7)} ${line}` : line))),
  };
};

/** "1,3-5,7-" → a test for 1-based positions. */
function ranges(list: string) {
  const parts = list.split(",").map((part) => {
    const [from = "", to] = part.split("-");
    return [Number(from || 1), to === undefined ? Number(from) : Number(to || Infinity)] as const;
  });
  return (position: number) => parts.some(([from, to]) => position >= from && position <= to);
}

const cut: Command = (args, io) => {
  const { rest, values } = options(args, "dfcb");
  const list = values.f ?? values.c ?? values.b;
  if (!list) {
    io.err("cut: you must specify a list of bytes, characters, or fields");
    return FAILED;
  }
  const text = input(io, "cut", rest);
  if (text === null) return FAILED;
  const wanted = ranges(list);
  const separator = values.d ?? "\t";
  const pick = <T>(items: T[]) => items.filter((_, index) => wanted(index + 1));
  return {
    out: joined(
      (text ? lines(text) : []).map((line) =>
        values.f
          ? line.includes(separator)
            ? pick(line.split(separator)).join(separator)
            : line
          : pick([...line]).join(""),
      ),
    ),
  };
};

const CLASSES: Record<string, string> = {
  "[:lower:]": "a-z",
  "[:upper:]": "A-Z",
  "[:digit:]": "0-9",
  "[:alpha:]": "A-Za-z",
  "[:alnum:]": "0-9A-Za-z",
  "[:space:]": " \t\n\r",
};
const escapes = (text: string) =>
  text.replace(/\\([ntr0\\])/g, (_, char: string) => ({ n: "\n", t: "\t", r: "\r", "0": "\0", "\\": "\\" })[char]!);

function characters(set: string): string[] {
  const text = escapes(set.replace(/\[:\w+:\]/g, (name) => CLASSES[name] ?? name));
  return [
    ...text.replace(/(.)-(.)/gs, (_, from: string, to: string) => {
      let all = "";
      for (let code = from.charCodeAt(0); code <= to.charCodeAt(0); code++) all += String.fromCharCode(code);
      return all;
    }),
  ];
}

const tr: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  if (!rest[0]) {
    io.err("tr: missing operand");
    return FAILED;
  }
  const from = characters(rest[0]);
  const matches = (char: string) => from.includes(char) !== (flags.has("c") || flags.has("C"));
  let chars = [...io.stdin];
  let squeeze = matches;
  if (flags.has("d")) chars = chars.filter((char) => !matches(char));
  else if (rest[1] !== undefined) {
    const to = characters(rest[1]);
    chars = chars.map((char) =>
      matches(char) ? (to[Math.min(Math.max(from.indexOf(char), 0), to.length - 1)] ?? char) : char,
    );
    squeeze = (char) => to.includes(char);
  }
  if (flags.has("s")) chars = chars.filter((char, index) => char !== chars[index - 1] || !squeeze(char));
  return { out: chars.join("") };
};

type SedCommand = {
  applies: (line: string, number: number, last: boolean) => boolean;
  run: (line: string) => string | null;
  print: boolean;
  quit: boolean;
};

/** Parses one sed command: [address[,address]](s/…/…/flags | d | p | q). */
function sedCommand(source: string, extended: boolean): SedCommand | null {
  const match = /^(?:(\d+|\$|\/(?:\\.|[^/])*\/)(?:,(\d+|\$))?)?\s*(!?)([sdpq])(.*)$/s.exec(source.trim());
  if (!match) return null;
  const [, start, end, not, action, rest = ""] = match;
  const toRegex = (text: string, flags = "") => new RegExp(extended ? text : basicRegex(text), flags);
  const pattern = start?.startsWith("/") ? toRegex(start.slice(1, -1)) : null;
  const position = (address: string, last: boolean, number: number) =>
    address === "$" ? (last ? number : Infinity) : Number(address);
  const inRange = (line: string, number: number, last: boolean) => {
    if (!start) return true;
    if (pattern) return pattern.test(line);
    const from = position(start, last, number);
    return end ? number >= from && (end === "$" || number <= Number(end)) : number === from;
  };
  let run: SedCommand["run"] = (line) => line;
  let print = action === "p";
  if (action === "d") run = () => null;
  if (action === "s") {
    const separator = rest[0];
    if (!separator) return null;
    const parts = rest.slice(1).split(new RegExp(`(?<!\\\\)\\${separator}`));
    if (parts.length !== 3) return null;
    const [from, to, flags] = parts as [string, string, string];
    const regex = toRegex(from, (flags.includes("g") ? "g" : "") + (/i/i.test(flags) ? "i" : ""));
    const replacement = escapes(
      to
        .replace(/\$/g, "$$$$")
        .replace(/\\(\d)/g, "$$$1")
        .replace(/(?<!\\)&/g, "$$&")
        .replace(/\\([&/])/g, "$1"),
    );
    run = (line) => line.replace(regex, replacement);
    print = flags.includes("p");
  }
  return { applies: (...at) => inRange(...at) !== (not === "!"), run, print, quit: action === "q" };
}

const sed: Command = (args, io) => {
  const { flags, rest, values } = options(args, "e");
  const [script, ...files] = values.e === undefined ? rest : [values.e, ...rest];
  if (script === undefined) {
    io.err("Usage: sed [OPTION]... {script-only-if-no-other-script} [input-file]...");
    return FAILED;
  }
  const extended = flags.has("E") || flags.has("r");
  let commands: (SedCommand | null)[];
  try {
    commands = script.split(/;(?=\s*(?:[\d$/]|[sdpq]))/).map((part) => sedCommand(part, extended));
  } catch {
    commands = [null];
  }
  if (commands.some((command) => !command)) {
    io.err(`sed: -e expression #1, char ${script.length}: unknown or unsupported command`);
    return FAILED;
  }
  const edit = (text: string) => {
    const out: string[] = [];
    const all = text ? lines(text) : [];
    for (const [index, original] of all.entries()) {
      let line: string | null = original;
      let quit = false;
      for (const command of commands as SedCommand[]) {
        if (line === null || !command.applies(line, index + 1, index === all.length - 1)) continue;
        line = command.run(line);
        if (command.print && line !== null) out.push(line);
        quit ||= command.quit;
      }
      if (line !== null && !flags.has("n")) out.push(line);
      if (quit) break;
    }
    return joined(out);
  };
  if (!flags.has("i")) {
    const text = input(io, "sed", files);
    return text === null ? { out: "", code: 2 } : { out: edit(text) };
  }
  const ok = files.every((file) =>
    attempt(io, `sed: can't read ${file}`, () => {
      const path = resolve(io.ctx.cwd, file);
      io.ctx.fs = write(io.ctx.fs, path, edit(read(io.ctx.fs, path)));
    }),
  );
  return { out: "", code: ok ? 0 : 2 };
};

/** The everyday subset of awk: [/regex/] { print $1, "text", $NF } with -F. */
const awk: Command = (args, io) => {
  const { rest, values } = options(args, "F");
  const [program = "", ...files] = rest;
  const match = /^\s*(?:\/((?:\\.|[^/])*)\/)?\s*(?:\{\s*print\s*(.*?);?\s*\})?\s*$/s.exec(program);
  if (!match || !program.trim()) {
    io.err("awk: only /pattern/ { print … } programs are supported in this terminal");
    return { out: "", code: 2 };
  }
  const text = input(io, "awk", files);
  if (text === null) return { out: "", code: 2 };
  const terms = (match[2] || "$0").match(/"(?:\\.|[^"])*"|\$NF|\$\d+|N[RF]|,/g) ?? [];
  const separator = values.F === undefined ? /\s+/ : escapes(values.F);
  return {
    out: joined(
      (text ? lines(text) : []).flatMap((line, index) => {
        if (match[1] !== undefined && !new RegExp(match[1]).test(line)) return [];
        const fields = (values.F === undefined ? line.trim() : line).split(separator);
        return terms
          .map((term) => {
            if (term === ",") return " ";
            if (term.startsWith('"')) return escapes(term.slice(1, -1));
            if (term === "NR") return String(index + 1);
            if (term === "NF") return String(fields.length);
            return term === "$0" ? line : ((term === "$NF" ? fields.at(-1) : fields[Number(term.slice(1)) - 1]) ?? "");
          })
          .join("");
      }),
    ),
  };
};

const tee: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const ok = rest.every((file) =>
    attempt(io, `tee: ${file}`, () => {
      if (file !== "/dev/null") io.ctx.fs = write(io.ctx.fs, resolve(io.ctx.cwd, file), io.stdin, flags.has("a"));
    }),
  );
  return { out: io.stdin, code: ok ? 0 : 1 };
};

const seq: Command = (args, io) => {
  const numbers = args.map(Number);
  if (!args.length || numbers.some(Number.isNaN)) {
    io.err(
      args.length
        ? `seq: invalid floating point argument: '${args[numbers.findIndex(Number.isNaN)]}'`
        : "seq: missing operand",
    );
    return FAILED;
  }
  const [first, step, last] =
    numbers.length === 1
      ? [1, 1, numbers[0]!]
      : numbers.length === 2
        ? [numbers[0]!, 1, numbers[1]!]
        : (numbers as [number, number, number]);
  const count = step ? Math.min(Math.floor((last - first) / step + 1e-9) + 1, 100_000) : 0;
  return {
    out: joined(Array.from({ length: Math.max(0, count) }, (_, i) => String(Number((first + i * step).toFixed(10))))),
  };
};

const printf: Command = ([format, ...args], io) => {
  if (format === undefined) {
    io.err("printf: usage: printf [-v var] format [arguments]");
    return { out: "", code: 2 };
  }
  let out = "";
  const queue = [...args];
  // The format is reused until every argument is consumed.
  do {
    const before = queue.length;
    out += escapes(format).replace(/%(-?)(0?)(\d*)(?:\.(\d+))?([sdfx%])/g, (_, left, zero, width, precision, kind) => {
      if (kind === "%") return "%";
      const value = queue.shift() ?? "";
      const text =
        kind === "s"
          ? value.slice(0, precision ? Number(precision) : undefined)
          : kind === "f"
            ? (Number(value) || 0).toFixed(Number(precision ?? 6))
            : Math.trunc(Number(value) || 0).toString(kind === "x" ? 16 : 10);
      return left ? text.padEnd(Number(width)) : text.padStart(Number(width), zero ? "0" : " ");
    });
    if (queue.length === before) break;
  } while (queue.length);
  return { out };
};

const base64: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const text = input(io, "base64", rest);
  if (text === null) return FAILED;
  if (!flags.has("d")) {
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(text)));
    return { out: joined(encoded.match(/.{1,76}/g) ?? []) };
  }
  try {
    return {
      out: new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s/g, "")), (char) => char.charCodeAt(0))),
    };
  } catch {
    io.err("base64: invalid input");
    return FAILED;
  }
};

const diff: Command = (args, io) => {
  const { rest } = parseFlags(args);
  if (rest.length !== 2) {
    io.err("diff: missing operand");
    return { out: "", code: 2 };
  }
  const texts = rest.map((file) => input(io, "diff", [file]));
  if (texts.some((text) => text === null)) return { out: "", code: 2 };
  const [a, b] = texts.map((text) => (text ? lines(text) : [])) as [string[], string[]];
  // Longest common subsequence table, then a walk that groups the changes into hunks.
  const table = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i]![j] = a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
  const out: string[] = [];
  const span = (from: number, to: number) => (to - from > 1 ? `${from + 1},${to}` : `${to}`);
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    if (i < a.length && a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    const [fromA, fromB] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j]))
      if (j >= b.length || (i < a.length && table[i + 1]![j]! >= table[i]![j + 1]!)) i++;
      else j++;
    const kind = i === fromA ? "a" : j === fromB ? "d" : "c";
    out.push(paint(io, "36", `${kind === "a" ? i : span(fromA, i)}${kind}${kind === "d" ? j : span(fromB, j)}`));
    for (const line of a.slice(fromA, i)) out.push(paint(io, "31", `< ${line}`));
    if (kind === "c") out.push("---");
    for (const line of b.slice(fromB, j)) out.push(paint(io, "32", `> ${line}`));
  }
  return { out: joined(out), code: out.length ? 1 : 0 };
};

/** Runs a command once with stdin's words appended (or per item with -n 1 / -I {}). */
const xargs: Command = (args, io) => {
  const { values, rest } = splitXargs(args);
  const items = values.I ? lines(io.stdin).filter(Boolean) : io.stdin.split(/\s+/).filter(Boolean);
  const command = rest.length ? rest : ["echo"];
  const size = values.I ? 1 : Number(values.n) || Math.max(items.length, 1);
  const quote = (word: string) => `'${word.replace(/'/g, `'\\''`)}'`;
  let out = "";
  let code = 0;
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size);
    const words = values.I ? command.map((word) => word.replaceAll(values.I!, batch[0]!)) : [...command, ...batch];
    const result = io.run(words.map(quote).join(" "));
    out += result.out;
    if (result.code) code = 123;
  }
  return { out, code };
};

/** xargs' own options end at the first word that is not one; the rest belongs to the command. */
function splitXargs(args: string[]) {
  let end = 0;
  while (args[end]?.startsWith("-")) end += /^-[nI]$/.test(args[end]!) ? 2 : 1;
  return { values: options(args.slice(0, end), "nI").values, rest: args.slice(end) };
}

const file: Command = (args, io) => {
  const { fs, cwd } = io.ctx;
  const kind = (path: string) => {
    const node = fs[resolve(cwd, path)];
    if (!node) return `cannot open \`${path}' (No such file or directory)`;
    if (node.type === "dir") return "directory";
    if (!node.content) return "empty";
    if (node.mime?.startsWith("image/"))
      return `${node.mime.slice(6).replace("svg+xml", "SVG Scalable Vector Graphics").toUpperCase()} image data`;
    const encoding = /[^\0-\x7f]/.test(node.content) ? "Unicode text, UTF-8 text" : "ASCII text";
    return /python/.test(node.mime ?? "") || path.endsWith(".py") ? `Python script, ${encoding} executable` : encoding;
  };
  const width = Math.max(0, ...args.map((arg) => arg.length));
  return { out: joined(args.map((arg) => `${`${arg}:`.padEnd(width + 1)} ${kind(arg)}`)) };
};

const statCommand: Command = (args, io) => {
  const out: string[] = [];
  const ok = args.filter((arg) =>
    attempt(io, `stat: cannot statx '${arg}'`, () => {
      const node = stat(io.ctx.fs, resolve(io.ctx.cwd, arg));
      const directory = node.type === "dir";
      const time = new Date(node.mtime).toISOString().replace("T", " ").replace("Z", "000000 +0000");
      out.push(
        `  File: ${arg}`,
        `  Size: ${String(node.size).padEnd(10)}\tBlocks: ${String(Math.ceil(node.size / 4096) * 8).padEnd(10)} IO Block: 4096   ${directory ? "directory" : "regular file"}`,
        `Access: ${directory ? "(0755/drwxr-xr-x)" : "(0644/-rw-r--r--)"}  Uid: ( 1000/  ubuntu)   Gid: ( 1000/  ubuntu)`,
        `Modify: ${time}`,
      );
    }),
  ).length;
  return { out: joined(out), code: ok === args.length ? 0 : 1 };
};

export const TEXT_COMMANDS: Record<string, Command> = {
  grep,
  egrep: (args, io) => grep(["-E", ...args], io),
  sed,
  awk,
  sort,
  uniq,
  cut,
  tr,
  wc,
  tee,
  seq,
  printf,
  base64,
  diff,
  xargs,
  file,
  stat: statCommand,
  head: slice("head"),
  tail: slice("tail"),
  tac: onLines("tac", (all) => all.reverse()),
  rev: onLines("rev", (all) => all.map((line) => [...line].reverse().join(""))),
  nl: onLines("nl", (all) => {
    let number = 0;
    return all.map((line) => (line ? `${String(++number).padStart(6)}\t${line}` : "       "));
  }),
};
