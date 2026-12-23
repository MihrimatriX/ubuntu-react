// Pure bash-like interpreter: run(input, ctx) → { output, cwd, fs, vars, aliases, effects, code, rest }. syntax.ts turns
// the input into steps; they run from a queue, in which `if`, loops, functions and scripts put their own steps, so a
// program such as `sleep` can suspend a loop and the terminal can stop an endless one. Words are expanded (expand.ts)
// when their command runs, so `A=1; echo $A` works. Side effects the UI must perform (open an app, install a snap,
// clear, exit…) are returned, never executed.
import { list, read, resolve, write, type Fs } from "../os/fs";
import type { Settings } from "../os/settings";
import { arithmetic } from "./arithmetic";
import { COMMANDS } from "./commands";
import { evaluateCondition } from "./condition";
import { ShellError, expandText, expandValue, expandWord, patternOf, type Expansion } from "./expand";
import type { PingTarget } from "./ping";
import { expandAliases, parse, tokenize, type Compound, type Redirect, type Step } from "./syntax";

/** Programs that take over the terminal until they end; the rest of the command line waits for them. */
export type ProgramCall =
  | { name: "nano"; path: string | null; line: number; numbers: boolean }
  | {
      name: "pager";
      text: string;
      label: string;
      numbers?: boolean;
      /** Only page what does not fit. */ short?: boolean;
    }
  | { name: "top"; seconds: number; sort: string }
  | { name: "watch"; seconds: number; command: string; plain: boolean }
  | { name: "follow"; command: string }
  | { name: "ping"; target: PingTarget; count: number; seconds: number }
  | { name: "sleep"; ms: number }
  /** `read` from the keyboard; the line goes to assignLine(). */
  | { name: "read"; prompt: string; hidden: boolean; names: string[] }
  /** Lets the terminal breathe during a long loop. */
  | { name: "pause" };
type SettingChange = { [K in keyof Settings]: { type: "setting"; key: K; value: Settings[K] } }[keyof Settings];

export type Effect =
  | { type: "open"; appId?: string; path?: string; args?: string[] }
  | { type: "clear" }
  | { type: "exit" }
  | { type: "snap"; action: "install" | "remove"; id: string }
  | SettingChange
  | { type: "program"; call: ProgramCall }
  | { type: "session"; kind: "logout" | "restart" | "poweroff" | "lock" }
  | { type: "kill"; pid: number };

export type ShellProcess = { pid: number; user: string; cpu: number; memory: number; name: string; command: string };
export type ShellSnap = { id: string; name: string; version: string; developer: string; summary: string };

/** Facts about the machine; the optional ones are only read by the commands that report them. */
type ShellEnv = {
  user: string;
  host: string;
  startedAt: number;
  resolution: string;
  cores: number;
  windows: number;
  columns?: number;
  /** The desktop's preferences and their defaults, for `gsettings`. */
  settings?: Settings;
  defaults?: Settings;
  /** Whether the network is up. */
  online?: boolean;
  processes?: ShellProcess[];
  journal?: { time: number; source: string; message: string; important?: boolean }[];
  /** Apps that can be installed and removed, and the ids of the installed ones. */
  snaps?: ShellSnap[];
  installed?: string[];
  /** Total memory and the used share of it, in bytes. */
  memory?: { total: number; used: number };
  /** Size of the file system in bytes. */
  disk?: number;
};

/** What functions and scripts keep between commands. */
export type Scope = {
  functions: Record<string, Compound>;
  /** $1, $2… and $0. */
  args: string[];
  name: string;
  /** Per running function: the values its `local` variables hide. */
  locals: Record<string, string | undefined>[];
  /** Functions and scripts running inside each other. */
  frames: number;
  /** Conditions being evaluated; `set -e` does not apply in them. */
  conditions: number;
  root: boolean;
};
export type ShellContext = {
  fs: Fs;
  cwd: string;
  history: string[];
  env: ShellEnv;
  vars?: Record<string, string>;
  aliases?: Record<string, string>;
  scope?: Scope;
  /** Exit status of the previous line, for $?. */
  code?: number;
};
/** break, continue, return and exit: where the queue goes on. */
type Jump = { kind: "break" | "continue" | "return" | "exit"; levels?: number };
type State = Required<ShellContext> & {
  depth: number;
  jump: Jump | null;
  /** Steps left before the terminal gets a turn, before a captured command counts as endless, and the time for both. */
  budget: { slice: number; total: number; until: number };
};
/** A place in the queue: `then` runs when it is reached and may put more tasks there. */
type Mark = {
  mark: "then" | "next" | "loop" | "call" | "script" | "restore";
  then?: (ctx: State) => Task[] | void;
};
export type Task = Step | Mark;
export type ShellResult = Pick<Required<ShellContext>, "fs" | "cwd" | "vars" | "aliases" | "code" | "scope"> & {
  output: string;
  effects: Effect[];
  /** What waits for the program among the effects; give it to run() when it ends. */
  rest: Task[];
};

/** Text a command can read; the terminal itself when nothing is piped in. */
type Input = { text: string; terminal?: boolean };
export type Frame = { kind: "script" | "source" | "function"; name?: string; args: string[]; options?: string };
export type Result = { out: string; code?: number; /** Steps to run in the command's place. */ tasks?: Task[] };

/** What a command sees: mutable state, stdin text, an stderr sink and whether stdout is the terminal. */
export type IO = {
  ctx: State;
  /** Everything left to read. */
  readonly stdin: string;
  /** The next line to read; null at the end. */
  line: () => string | null;
  /** Whether stdin is the keyboard. */
  terminal: boolean;
  tty: boolean;
  effects: Effect[];
  err: (message: string) => void;
  /** Runs a command line inside this shell and returns what it printed (xargs, time). */
  run: (line: string) => { out: string; code: number };
  /** Runs one in the command's place, so that programs in it get the terminal (scripts, eval). */
  start: (line: string, frame?: Frame) => Result;
};
export type Command = (args: string[], io: IO) => Result;

/** The aliases of Ubuntu's default ~/.bashrc. */
export const DEFAULT_ALIASES: Record<string, string> = { ll: "ls -alF", la: "ls -A", l: "ls -CF" };

const MAX_DEPTH = 60; // nested $(…) and captured scripts
const MAX_FRAMES = 500;
const SLICE = 2000;
const SLICE_MS = 250;
const MAX_CAPTURED = 50_000;

const ASSIGNMENT = /^([A-Za-z_]\w*)(\+?)=(.*)$/s;
const isFrame = (task: Task): task is Mark =>
  "mark" in task && (task.mark === "call" || task.mark === "script" || task.mark === "restore");
/** What is left of an interrupted line: only the ends of its functions and scripts, which put the shell back. */
export const unwind = (tasks: Task[]): Task[] => tasks.filter(isFrame);

/** Printed text: stdout, stderr, and both in the order they appeared. */
type Printed = { out: string; err: string; all: string };

/** A copy whose variables, folder and functions do not leak out; files it writes are taken over by the caller. */
const fork = (ctx: State): State => ({
  ...ctx,
  vars: { ...ctx.vars },
  aliases: { ...ctx.aliases },
  scope: { ...ctx.scope, functions: { ...ctx.scope.functions }, locals: [...ctx.scope.locals] },
  jump: null,
});

/** The tasks of a function, script or ( … ), and the one that puts back what it changed. */
function framed(tasks: Task[], ctx: State, { kind, name, args, options }: Frame): Task[] {
  const { scope } = ctx;
  if (scope.frames >= MAX_FRAMES) throw new ShellError("maximum nesting level exceeded");
  const saved = { cwd: ctx.cwd, vars: { ...ctx.vars }, aliases: ctx.aliases, scope: { ...scope } };
  scope.frames++;
  scope.args = args;
  if (kind === "script") {
    ctx.vars = { ...ctx.vars, "-": options ?? "" };
    ctx.aliases = {};
    Object.assign(scope, { name: name ?? "bash", functions: {}, locals: [], conditions: 0 });
    return [
      ...tasks,
      {
        mark: "script",
        then: (now) => {
          now.cwd = saved.cwd;
          now.vars = saved.vars;
          now.aliases = saved.aliases;
          now.scope = { ...saved.scope, root: now.scope.root };
        },
      },
    ];
  }
  if (kind === "function") scope.locals = [...scope.locals, {}];
  return [
    ...tasks,
    {
      mark: "call",
      then: (now) => {
        if (kind === "function")
          for (const [key, value] of Object.entries(now.scope.locals.at(-1) ?? {}))
            if (value === undefined) delete now.vars[key];
            else now.vars[key] = value;
        now.scope.args = saved.scope.args;
        now.scope.frames = saved.scope.frames;
        now.scope.conditions = saved.scope.conditions;
        now.scope.locals = saved.scope.locals;
      },
    },
  ];
}

/** ( … ): like a script, but it starts with everything the shell has. */
function subshell(tasks: Task[], ctx: State): Task[] {
  const { args, name, functions } = ctx.scope;
  const { aliases } = ctx;
  const steps = framed(tasks, ctx, { kind: "script", name, args, options: ctx.vars["-"] });
  ctx.scope.functions = { ...functions };
  ctx.aliases = { ...aliases };
  return steps;
}

/** Steps whose exit status decides what comes next. */
const condition = (test: Step[], decide: (yes: boolean, ctx: State) => Task[] | void): Task[] => [
  { mark: "then", then: (ctx) => void ctx.scope.conditions++ },
  ...test,
  {
    mark: "then",
    then: (ctx) => {
      ctx.scope.conditions--;
      return decide(ctx.code === 0, ctx);
    },
  },
];

/** Replaces a compound command with the tasks it consists of. */
function unfold(node: Compound, ctx: State, expansion: Expansion): Task[] {
  switch (node.type) {
    case "if": {
      const branch = (index: number): Task[] => {
        const item = node.branches[index];
        if (item) return condition(item.test, (yes) => (yes ? item.body : branch(index + 1)));
        return node.otherwise ?? [{ mark: "then", then: (now) => void (now.code = 0) }];
      };
      return branch(0);
    }
    case "while": {
      let last = 0;
      const round = (): Task[] =>
        condition(node.test, (yes, now) => {
          if (yes === node.until) return void (now.code = last);
          return [
            ...node.body,
            {
              mark: "next",
              then: (after) => {
                last = after.code;
                return round();
              },
            },
          ];
        });
      return [...round(), { mark: "loop" }];
    }
    case "for": {
      const items = node.words ? node.words.flatMap((word) => expandWord(word, expansion)) : ctx.scope.args;
      ctx.code = 0;
      const round = (index: number): Task[] => [
        {
          mark: "then",
          then: (now) => {
            if (index >= items.length) return;
            now.vars[node.name] = items[index]!;
            return [...node.body, { mark: "next", then: () => round(index + 1) }];
          },
        },
      ];
      return [...round(0), { mark: "loop" }];
    }
    case "count": {
      const [start, test, step] = node.parts as [string, string, string];
      const evaluate = (source: string, now: State) =>
        arithmetic(expandText(source, { ...expansion, vars: now.vars, code: now.code }), now.vars);
      evaluate(start, ctx);
      ctx.code = 0;
      const round = (now: State): Task[] | void => {
        if (test.trim() && !evaluate(test, now)) return;
        return [
          ...node.body,
          {
            mark: "next",
            then: (after) => {
              evaluate(step, after);
              return round(after);
            },
          },
        ];
      };
      return [{ mark: "then", then: round }, { mark: "loop" }];
    }
    case "case": {
      const subject = expandValue(node.word, expansion);
      const found = node.clauses.find(({ patterns }) =>
        patterns.some((pattern) => new RegExp(`^(?:${patternOf(pattern, expansion)})$`, "s").test(subject)),
      );
      ctx.code = 0;
      return found?.body ?? [];
    }
    case "group":
      return node.subshell ? subshell(node.body, ctx) : node.body;
    case "function":
      ctx.scope.functions[node.name] = node.body;
      ctx.code = 0;
      return [];
    case "test":
      ctx.code = evaluateCondition(node.words, expansion) ? 0 : 1;
      return [];
    case "arithmetic":
      ctx.code = arithmetic(expandText(node.source, expansion), ctx.vars) ? 0 : 1;
      return [];
  }
}

/** Expansion inside `ctx`; what its $(commands) print to stderr goes to `onError`. */
const expansionOf = (
  ctx: State,
  effects: Effect[],
  input: Input,
  onError: (text: string, code: number) => void,
): Expansion => ({
  vars: ctx.vars,
  args: ctx.scope.args,
  name: ctx.scope.name,
  code: ctx.code,
  cwd: ctx.cwd,
  fs: ctx.fs,
  substitute: (command) => {
    // Files it writes stay, but its variables and working directory do not leak out.
    const inner = fork(ctx);
    const printed = captured(parseLine(command, inner), inner, effects, input);
    ctx.fs = inner.fs;
    onError(printed.err, inner.code);
    return printed.out;
  },
});

/** Where the two output streams go: a file, or on to the terminal or the next command. */
type Sink = { path: string } | "out" | "err";

function runPipeline(step: Step, ctx: State, effects: Effect[], input: Input): Result & { err: string; code: number } {
  const { pipeline, background } = step;
  const single = pipeline.length === 1;
  let errors = "";
  let code = 0;
  let tasks: Task[] | undefined;
  pipeline.forEach((stage, index) => {
    // As in bash, the parts of a pipeline are subshells.
    const own = single && !background ? ctx : fork(ctx);
    let stderr = "";
    const err = (message: string) => {
      stderr += `${message}\n`;
    };
    let status = 0;
    const expansion = () =>
      expansionOf(own, effects, input, (text, result) => {
        errors += text;
        status = result;
      });
    const fileOf = (redirect: Redirect) => {
      const path = expandWord(redirect.target, expansion());
      if (path.length !== 1) throw new ShellError(`${redirect.target}: ambiguous redirect`);
      return path[0]!;
    };

    let words: string[] = [];
    if (!("type" in stage)) {
      // Leading NAME=value words set variables; bash would scope them to a command that follows, here they stay set.
      let first = 0;
      for (; first < stage.words.length; first++) {
        const match = ASSIGNMENT.exec(stage.words[first]!);
        if (!match) break;
        const value = expandValue(match[3]!, expansion());
        own.vars[match[1]!] = match[2] ? (own.vars[match[1]!] ?? "") + value : value;
      }
      if (first) code = status; // that of the last $(command) in them
      words = stage.words.slice(first).flatMap((word) => expandWord(word, expansion()));
      if (own.vars["-"]?.includes("x") && words.length) errors += `+ ${words.join(" ")}\n`;
    }

    let source = input;
    let [standard, error]: [Sink, Sink] = ["out", "err"];
    const files = new Map<string, boolean>();
    const into = (redirect: Redirect, append = redirect.op.endsWith(">>")): Sink => {
      const path = fileOf(redirect);
      files.set(path, append);
      return { path };
    };
    try {
      for (const redirect of stage.redirects)
        switch (redirect.op) {
          case "<": {
            const path = fileOf(redirect);
            try {
              source = { text: path === "/dev/null" ? "" : read(own.fs, resolve(own.cwd, path)) };
            } catch (problem) {
              throw new ShellError(`${path}: ${(problem as Error).message}`);
            }
            break;
          }
          case "<<":
            source = { text: redirect.literal ? redirect.target : expandText(redirect.target, expansion()) };
            break;
          case "<<<":
            source = { text: `${expandValue(redirect.target, expansion())}\n` };
            break;
          case ">":
          case ">>":
            standard = into(redirect);
            break;
          case "2>":
          case "2>>":
            error = into(redirect);
            break;
          case "&>":
          case "&>>":
            standard = error = into(redirect);
            break;
          case "2>&1":
            error = standard;
            break;
          case ">&2":
            standard = error;
        }
    } catch (problem) {
      if (!(problem instanceof ShellError)) throw problem;
      errors += `bash: ${problem.message}\n`;
      input = { text: "" };
      code = 1;
      return;
    }

    const last = index === pipeline.length - 1;
    const tty = last && standard === "out" && own.depth === 0 && !background;
    const alone = single && tty && !stage.redirects.length;
    let out = "";
    /** Runs tasks to the end and takes over what they print; on the terminal errors stay between their lines. */
    const inside = (items: Task[]): Result => {
      const printed = captured(items, own, effects, source);
      if (tty && !stage.redirects.length) return { out: printed.all, code: own.code };
      stderr += printed.err;
      return { out: printed.out, code: own.code };
    };
    const start = (items: () => Task[]): Result => (alone ? { out: "", tasks: items() } : inside(items()));

    if ("type" in stage) {
      const result = inside([{ pipeline: [{ ...stage, redirects: [] }], when: "always" }]);
      out = result.out;
      code = result.code!;
    } else if (words.length) {
      const [name, ...args] = words as [string, ...string[]];
      let taken: string | null = null;
      const io: IO = {
        ctx: own,
        get stdin() {
          if (taken === null) {
            taken = source.text;
            source.text = "";
          }
          return taken;
        },
        line: () => {
          if (!source.text) return null;
          const end = source.text.indexOf("\n");
          const line = end === -1 ? source.text : source.text.slice(0, end);
          source.text = end === -1 ? "" : source.text.slice(end + 1);
          return line;
        },
        terminal: !!source.terminal && own.depth === 0,
        tty,
        effects,
        err,
        run: (line) => {
          const result = inside(parseLine(line, own));
          return { out: result.out, code: own.code };
        },
        start: (line, frame) => {
          const steps = parseLine(line, frame?.kind === "script" ? { ...own, aliases: {} } : own);
          return start(() => (frame ? framed(steps, own, frame) : steps));
        },
      };
      const routine = own.scope.functions[name];
      const handler = COMMANDS[name.replace(/^(\/usr)?\/s?bin\//, "")];
      let result: Result = { out: "" };
      if (routine)
        result = start(() => framed([{ pipeline: [routine], when: "always" }], own, { kind: "function", args }));
      else if (handler) result = handler(args, io);
      else {
        const file = name.includes("/") ? own.fs[resolve(own.cwd, name)] : undefined;
        if (file?.exec) result = COMMANDS.bash!([name, ...args], io);
        else {
          result.code = file ? 126 : 127;
          if (!name.includes("/")) err(`${name}: command not found`);
          else if (!file) err(`bash: ${name}: No such file or directory`);
          else err(`bash: ${name}: ${file.type === "dir" ? "Is a directory" : "Permission denied"}`);
        }
      }
      out = result.out;
      code = result.code ?? 0;
      tasks = result.tasks;
    }

    const goesTo = (sink: Sink, path: string) => typeof sink === "object" && sink.path === path;
    for (const [path, append] of files) {
      if (path === "/dev/null") continue;
      const text = (goesTo(error, path) ? stderr : "") + (goesTo(standard, path) ? out : "");
      try {
        own.fs = write(own.fs, resolve(own.cwd, path), text, append);
      } catch (problem) {
        errors += `bash: ${path}: ${(problem as Error).message}\n`;
        code = 1;
      }
    }
    const passed = (error === "out" ? stderr : "") + (standard === "out" ? out : "");
    errors += (error === "err" ? stderr : "") + (standard === "err" ? out : "");
    input = { text: passed };
    ctx.fs = own.fs;
  });
  return { out: input.text, err: errors, code, tasks };
}

const parseLine = (input: string, ctx: State) => parse(expandAliases(tokenize(input), ctx.aliases));

/** Drops the tasks a jump skips. Returns false when it leads out of this queue. */
function land(queue: Task[], ctx: State): boolean {
  const { kind, levels = 1 } = ctx.jump!;
  const target = { break: "loop", continue: "next", return: "call", exit: "script" }[kind];
  let left = levels;
  let at = -1;
  let edge = false;
  for (const [index, task] of queue.entries()) {
    if (!("mark" in task)) continue;
    if (task.mark === target) {
      at = index;
      if (--left <= 0) break;
    } else if (task.mark === "script" || (task.mark === "call" && kind !== "exit" && kind !== "return")) {
      edge = true; // a loop outside the function or script is not affected
      break;
    }
  }
  if (at === -1 && !edge) return false;
  ctx.jump = null;
  queue.splice(0, Math.max(at, 0));
  return true;
}

/** Runs tasks in order, up to a step that starts a program; what is left then waits in `rest`. */
function runTasks(tasks: Task[], ctx: State, effects: Effect[], input: Input): Printed & { rest: Task[] } {
  const printed = { out: "", err: "", all: "", rest: [] as Task[] };
  const print = (out: string, err: string) => {
    printed.out += out;
    printed.err += err;
    printed.all += err + out;
  };
  const queue = [...tasks];
  while (queue.length) {
    const task = queue.shift()!;
    try {
      if ("mark" in task) {
        const more = task.then?.(ctx);
        if (more) queue.unshift(...more);
        continue;
      }
      const { pipeline, when, background, negate } = task;
      if (when !== "always" && (when === "success") !== (ctx.code === 0)) continue;
      const { budget } = ctx;
      if (ctx.depth) {
        if (--budget.total < 0) throw new ShellError("this command does not seem to end; stopped");
      } else if (--budget.slice < 0 || Date.now() > budget.until) {
        // An endless loop gives the terminal a turn now and then, so that it can print and see Ctrl+C.
        effects.push({ type: "program", call: { name: "pause" } });
        printed.rest = [task, ...queue];
        break;
      }
      if (background) print("", `[1] ${4300 + (Date.now() % 5000)}\n`);
      const invert: Task[] = negate ? [{ mark: "then", then: (now) => void (now.code = now.code ? 0 : 1) }] : [];
      const [only] = pipeline;
      if (pipeline.length === 1 && !background && "type" in only! && !only.redirects.length) {
        const expansion = expansionOf(ctx, effects, input, (text) => print("", text));
        queue.unshift(...unfold(only, ctx, expansion), ...invert);
        continue;
      }
      const result = runPipeline(task, ctx, effects, input);
      print(result.out, result.err);
      if (result.tasks) queue.unshift(...result.tasks, ...invert);
      else {
        ctx.code = negate ? Number(!result.code) : result.code;
        const next = queue[0];
        const checked = negate || ctx.scope.conditions > 0 || (next && "when" in next && next.when !== "always");
        if (ctx.code && !checked && ctx.vars["-"]?.includes("e")) ctx.jump = { kind: "exit" };
      }
    } catch (error) {
      // A failed expansion ends the line or script, but keeps what was printed before it.
      if (!(error instanceof ShellError)) throw error;
      ctx.code = 1;
      print("", `bash: ${error.message}\n`);
      const end = queue.findIndex((item) => "mark" in item && item.mark === "script");
      if (end === -1) queue.splice(0, queue.length, ...unwind(queue));
      else queue.splice(0, end);
      continue;
    }
    if (ctx.jump && !land(queue, ctx)) {
      const { kind } = ctx.jump;
      if (kind === "exit" || ctx.depth) break;
      ctx.jump = null;
      print("", kind === "return" ? "bash: return: can only `return' from a function or sourced script\n" : `bash: ${kind}: only meaningful in a \`for', \`while', or \`until' loop\n`); // prettier-ignore
    }
    if (effects.at(-1)?.type === "program") {
      printed.rest = queue;
      break;
    }
  }
  return printed;
}

/** Runs tasks to the end, one level deeper, where no program can take the terminal. */
function captured(tasks: Task[], ctx: State, effects: Effect[], input: Input): Printed {
  if (ctx.depth >= MAX_DEPTH) throw new ShellError("maximum nesting level exceeded");
  ctx.depth++;
  try {
    return runTasks(tasks, ctx, effects, input);
  } finally {
    ctx.depth--;
  }
}

const defaults = (context: ShellContext): Record<string, string> => ({
  HOME: "/home/ubuntu",
  USER: context.env.user,
  LOGNAME: context.env.user,
  HOSTNAME: context.env.host,
  SHELL: "/bin/bash",
  TERM: "xterm-256color",
  LANG: "en_US.UTF-8",
  PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/usr/games:/usr/local/games:/snap/bin",
  XDG_CURRENT_DESKTOP: "ubuntu:GNOME",
  XDG_SESSION_TYPE: "wayland",
  DESKTOP_SESSION: "ubuntu",
  EDITOR: "nano",
});

/** Runs a command line, or the tasks an earlier one left waiting. */
export function run(input: string | Task[], context: ShellContext): ShellResult {
  const { scope } = context;
  const ctx: State = {
    code: 0,
    ...context,
    vars: { ...(context.vars ?? defaults(context)) },
    aliases: { ...(context.aliases ?? DEFAULT_ALIASES) },
    scope: scope
      ? { ...scope, functions: { ...scope.functions } }
      : { functions: {}, args: [], name: "bash", locals: [], frames: 0, conditions: 0, root: false },
    depth: 0,
    jump: null,
    budget: { slice: SLICE, total: MAX_CAPTURED, until: Date.now() + SLICE_MS },
  };
  ctx.vars.PWD = ctx.cwd;
  const effects: Effect[] = [];
  let output = "";
  let rest: Task[] = [];
  try {
    const tasks = typeof input === "string" ? parseLine(input, ctx) : input;
    ({ all: output, rest } = runTasks(tasks, ctx, effects, { text: "", terminal: true }));
    if (ctx.jump?.kind === "exit") effects.push({ type: "exit" });
  } catch (error) {
    if (!(error instanceof ShellError)) throw error;
    output += `bash: ${error.message}\n`;
    ctx.code = 2;
  }
  const { fs, cwd, vars, aliases, code } = ctx;
  return { output, fs, cwd, vars, aliases, scope: ctx.scope, effects, code, rest };
}

/** Tab completion for the last word: command names in command position, VFS paths otherwise. */
export function complete(line: string, cwd: string, fs: Fs): { line: string; options: string[] } {
  const start = line.search(/(?:\\.|[^\s\\])*$/);
  const typed = line.slice(start);
  const word = typed.replace(/\\(.)/g, "$1");
  const before = line.slice(0, start).trim();
  const commandPosition =
    !typed.includes("/") && (!before || /([|;&({!]|\b(sudo|man|which|if|then|elif|else|while|until|do))$/.test(before));
  let candidates: string[];
  if (commandPosition) {
    candidates = Object.keys(COMMANDS)
      .filter((name) => name.startsWith(word))
      .sort();
  } else {
    const dirPart = word.slice(0, word.lastIndexOf("/") + 1);
    const partial = word.slice(dirPart.length);
    const dir = resolve(cwd, dirPart || ".");
    const onlyFolders = /(^|[|;&]\s*)(cd|rmdir)$/.test(before);
    candidates =
      fs[dir]?.type === "dir"
        ? list(fs, dir)
            .filter((name) => name.startsWith(partial) && (partial.startsWith(".") || !name.startsWith(".")))
            .map((name) => dirPart + name + (fs[resolve(dir, name)]?.type === "dir" ? "/" : ""))
            .filter((name) => !onlyFolders || name.endsWith("/"))
            .map((name) => name.replace(/[\s'"\\$&;|<>()*?[\]#]/g, "\\$&"))
        : [];
  }
  return applyCompletion(line.slice(0, start), typed, candidates);
}

/**
 * Decides what Tab does with the matching candidates for `word` (the text before it is `prefix`).
 * Returns the new input line and the options to print below the prompt (empty = print nothing).
 */
export function applyCompletion(
  prefix: string,
  word: string,
  candidates: string[],
): { line: string; options: string[] } {
  if (!candidates.length) return { line: prefix + word, options: [] };
  if (candidates.length === 1) {
    const only = candidates[0]!;
    return { line: prefix + only + (only.endsWith("/") ? "" : " "), options: [] };
  }
  let common = candidates[0]!;
  for (const candidate of candidates) while (!candidate.startsWith(common)) common = common.slice(0, -1);
  return { line: prefix + (common.length > word.length ? common : word), options: candidates };
}
