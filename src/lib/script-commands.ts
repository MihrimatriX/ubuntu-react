// Shell builtins that scripts are made of: running files, functions' local/return, loops' break/continue, positional
// parameters, `read`, `set` and conditions.
import { read, resolve } from "../os/fs";
import { arithmetic } from "./arithmetic";
import { attempt, COMMANDS } from "./commands";
import { evaluateTest } from "./condition";
import { assignLine, ShellError } from "./expand";
import type { Command, IO } from "./shell";
import { joined } from "./text-commands";

const fail = (io: IO, message: string, code = 1) => {
  io.err(message);
  return { out: "", code };
};

const readLine: Command = (args, io) => {
  let prompt = "";
  let raw = false;
  let hidden = false;
  let index = 0;
  for (; args[index]?.startsWith("-"); index++) {
    const flags = args[index]!.slice(1);
    raw ||= flags.includes("r");
    hidden ||= flags.includes("s");
    if (flags.endsWith("p")) prompt = args[++index] ?? "";
    else if (/[tnd]$/.test(flags)) index++;
  }
  const names = args.slice(index).length ? args.slice(index) : ["REPLY"];
  const wrong = names.find((name) => !/^[A-Za-z_]\w*$/.test(name));
  if (wrong) return fail(io, `bash: read: \`${wrong}': not a valid identifier`);
  if (io.terminal) {
    io.effects.push({ type: "program", call: { name: "read", prompt, hidden, names } });
    return { out: "" };
  }
  const line = io.line();
  assignLine(io.ctx.vars, names, raw ? (line ?? "") : (line ?? "").replace(/\\(.)/g, "$1"));
  return { out: "", code: line === null ? 1 : 0 };
};

/** Runs a script file (or -c text) as a child shell; `source` runs it in this one. */
const script =
  (name: "bash" | "sh" | "source"): Command =>
  (args, io) => {
    const child = name !== "source";
    let options = "";
    let index = 0;
    for (; child && /^-[a-z]+$/.test(args[index] ?? ""); index++) options += args[index]!.slice(1);
    const [path, ...rest] = args.slice(index);
    const start = (text: string, title: string, values: string[]) => {
      try {
        return io.start(text, { kind: child ? "script" : "source", name: title, args: values, options });
      } catch (error) {
        if (!(error instanceof ShellError)) throw error;
        return fail(io, `${title}: ${error.message}`, 2);
      }
    };
    if (options.includes("c")) {
      options = options.replace("c", "");
      return start(path ?? "", rest[0] ?? name, rest.slice(1));
    }
    if (!path) return child ? { out: "" } : fail(io, "bash: source: filename argument required", 2);
    let text = "";
    const loaded = attempt(io, `${child ? name : "bash"}: ${path}`, () => {
      text = read(io.ctx.fs, resolve(io.ctx.cwd, path));
    });
    if (!loaded) return { out: "", code: child ? 127 : 1 };
    return start(text, path, child || rest.length ? rest : io.ctx.scope.args);
  };

/** break, continue, return and exit; the number is a loop count or an exit status. */
const jump =
  (kind: "break" | "continue" | "return" | "exit"): Command =>
  ([value], io) => {
    if (value !== undefined && !/^-?\d+$/.test(value))
      return fail(io, `bash: ${kind}: ${value}: numeric argument required`, 2);
    if (kind === "break" || kind === "continue") {
      io.ctx.jump = { kind, levels: Math.max(Number(value ?? 1), 1) };
      return { out: "" };
    }
    io.ctx.jump = { kind };
    return { out: "", code: value === undefined ? io.ctx.code : Number(value) & 255 };
  };

/** local and declare: NAME or NAME=value. */
const declare =
  (local: boolean): Command =>
  (args, io) => {
    const { vars, scope } = io.ctx;
    const hidden = scope.locals.at(-1);
    if (local && !hidden) return fail(io, "bash: local: can only be used in a function");
    for (const arg of args) {
      if (arg.startsWith("-")) continue;
      const [, name, value] = /^([A-Za-z_]\w*)(?:=(.*))?$/s.exec(arg) ?? [];
      if (!name) return fail(io, `bash: ${local ? "local" : "declare"}: \`${arg}': not a valid identifier`);
      if (hidden && !(name in hidden)) hidden[name] = vars[name];
      if (value !== undefined) vars[name] = value;
      else if (hidden) delete vars[name];
    }
    return { out: "" };
  };

const set: Command = (args, io) => {
  const { vars, scope } = io.ctx;
  if (!args.length)
    return {
      out: joined(
        Object.keys(vars)
          .filter((name) => /^\w+$/.test(name))
          .sort()
          .map((name) => `${name}=${vars[name]}`),
      ),
    };
  let options = vars["-"] ?? "";
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--" || !/^[-+]/.test(arg)) {
      scope.args = args.slice(arg === "--" ? index + 1 : index);
      break;
    }
    let flags = arg.slice(1);
    if (flags.endsWith("o"))
      flags = flags.slice(0, -1) + ({ errexit: "e", nounset: "u", xtrace: "x" }[args[++index] ?? ""] ?? "");
    options = [...options].filter((flag) => !flags.includes(flag)).join("") + (arg[0] === "-" ? flags : "");
  }
  vars["-"] = options;
  return { out: "" };
};

const shift: Command = ([value = "1"], io) => {
  const { scope } = io.ctx;
  if (Number(value) > scope.args.length) return { out: "", code: 1 };
  scope.args = scope.args.slice(Number(value));
  return { out: "" };
};

const test =
  (name: "test" | "["): Command =>
  (args, io) => {
    if (name === "[" && args.at(-1) !== "]") return fail(io, "bash: [: missing `]'", 2);
    try {
      return { out: "", code: evaluateTest(name === "[" ? args.slice(0, -1) : args, io.ctx) ? 0 : 1 };
    } catch (error) {
      if (!(error instanceof ShellError)) throw error;
      return fail(io, `bash: ${name}: ${error.message}`, 2);
    }
  };

const expr: Command = (args, io) => {
  const words = args.map((arg) => (arg === "=" ? "==" : arg));
  if (!args.length) return fail(io, "expr: missing operand\nTry 'expr --help' for more information.", 2);
  if (words.some((word) => !/^(-?\d+|[-+*/%()<>|&]|[<>=!]=)$/.test(word)))
    return args.length === 1 ? { out: `${args[0]}\n` } : fail(io, "expr: non-integer argument", 2);
  try {
    const value = arithmetic(words.join(" "), {});
    return { out: `${value}\n`, code: value ? 0 : 1 };
  } catch (error) {
    if (!(error instanceof ShellError)) throw error;
    return fail(io, `expr: ${error.message === "division by 0" ? "division by zero" : "syntax error"}`, 2);
  }
};

/** `command -v name` tells whether a program exists; `command name …` runs it. */
const command: Command = (args, io) => {
  if (args[0] !== "-v" && args[0] !== "-V") return args[0] ? (COMMANDS[args[0]]?.(args.slice(1), io) ?? missing(args[0], io)) : { out: "" }; // prettier-ignore
  const found = args.slice(1).filter((name) => COMMANDS[name] || io.ctx.scope.functions[name]);
  const { aliases, scope } = io.ctx;
  return {
    out: joined(
      found.map((name) =>
        aliases[name] !== undefined
          ? `alias ${name}='${aliases[name]}'`
          : scope.functions[name] || BUILTINS.includes(name)
            ? name
            : `/usr/bin/${name}`,
      ),
    ),
    code: found.length ? 0 : 1,
  };
};
const missing = (name: string, io: IO) => fail(io, `${name}: command not found`, 127);

export const SCRIPT_COMMANDS: Record<string, Command> = {
  source: script("source"),
  ".": script("source"),
  bash: script("bash"),
  sh: script("sh"),
  eval: (args, io) => io.start(args.join(" ")),
  break: jump("break"),
  continue: jump("continue"),
  return: jump("return"),
  exit: jump("exit"),
  local: declare(true),
  declare: declare(false),
  readonly: declare(false),
  read: readLine,
  set,
  shift,
  let: (args, io) => ({ out: "", code: args.map((arg) => arithmetic(arg, io.ctx.vars)).at(-1) ? 0 : 1 }),
  test: test("test"),
  "[": test("["),
  expr,
  command,
  ":": () => ({ out: "" }),
  true: () => ({ out: "" }),
  false: () => ({ out: "", code: 1 }),
};

export const KEYWORDS = "if then else elif fi for while until do done case esac in function { } ! [[ ]]".split(" ");
export const BUILTINS = [
  ...Object.keys(SCRIPT_COMMANDS).filter((name) => !/^(bash|sh|expr)$/.test(name)),
  ...["alias", "cd", "echo", "export", "help", "history", "kill", "printf", "pwd", "type", "unalias", "unset"],
];
