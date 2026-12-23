// File-system commands for the shell. Each one is (args, io) → { out, code }; VFS errors become Linux-style
// stderr lines. ANSI colors are only emitted when stdout is the terminal (io.tty), like real coreutils.
import { FsError, HOME, basename, cp, dirname, list, mkdir, mv, read, resolve, rm, stat, walk, write } from "../os/fs";
import type { FsNode } from "../os/fs";
import type { Command, IO } from "./shell";
import { SYSTEM_COMMANDS } from "./system-commands";
import { TEXT_COMMANDS, joined, options } from "./text-commands";
import { usageTree, type UsageNode } from "./usage";

export function parseFlags(args: string[]) {
  const flags = new Set<string>();
  const rest: string[] = [];
  for (const arg of args) {
    if (arg.startsWith("--") && arg.length > 2) flags.add(arg.slice(2));
    else if (arg.length > 1 && arg.startsWith("-")) [...arg.slice(1)].forEach((flag) => flags.add(flag));
    else rest.push(arg);
  }
  return { flags, rest };
}

export const paint = (io: IO, code: string, text: string) => (io.tty ? `\x1b[${code}m${text}\x1b[0m` : text);
const at = (io: IO, path: string) => resolve(io.ctx.cwd, path);

/** Runs a VFS operation; on FsError prints "<prefix>: <message>" and returns false. */
export function attempt(io: IO, prefix: string, operation: () => void): boolean {
  try {
    operation();
    return true;
  } catch (error) {
    if (!(error instanceof FsError)) throw error;
    io.err(`${prefix}: ${error.message}`);
    return false;
  }
}

const nameColor = (io: IO, name: string, node: FsNode) =>
  node.type === "dir"
    ? paint(io, "1;34", name)
    : node.exec
      ? paint(io, "1;32", name)
      : node.mime?.startsWith("image/")
        ? paint(io, "1;35", name)
        : name;

/** Sizes as `ls -h`, `du -h` and `df -h` print them: 512, 1.5K, 23M. */
export function humanSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < 4) {
    value /= 1024;
    unit++;
  }
  if (!unit) return String(bytes);
  return `${value < 10 ? (Math.ceil(value * 10) / 10).toFixed(1) : Math.ceil(value)}${" KMGT"[unit]}`;
}

type Listed = { name: string; label: string; node: FsNode; path: string };

/** `ls -l` rows; the link count of a folder is 2 plus its subfolders, as on ext4. */
function longLines(io: IO, entries: Listed[], human: boolean): string[] {
  const rows = entries.map(({ label, node, path }) => {
    const date = new Date(node.mtime);
    const directory = node.type === "dir";
    const links = directory
      ? 2 + list(io.ctx.fs, path).filter((child) => io.ctx.fs[resolve(path, child)]?.type === "dir").length
      : 1;
    const owner = path === HOME || path.startsWith(`${HOME}/`) ? "ubuntu ubuntu" : "root root";
    const stamp = `${date.toLocaleString("en-US", { month: "short" })} ${String(date.getDate()).padStart(2)} ${date.toTimeString().slice(0, 5)}`;
    return {
      mode: directory ? "drwxr-xr-x" : node.exec ? "-rwxr-xr-x" : "-rw-r--r--",
      links: String(links),
      owner,
      size: human ? humanSize(node.size) : String(node.size),
      stamp,
      label,
    };
  });
  const width = (key: "links" | "owner" | "size") => Math.max(0, ...rows.map((row) => row[key].length));
  const [links, owner, size] = [width("links"), width("owner"), width("size")];
  return rows.map(
    (row) =>
      `${row.mode} ${row.links.padStart(links)} ${row.owner.padEnd(owner)} ${row.size.padStart(size)} ${row.stamp} ${row.label}`,
  );
}

/** Names in columns that fit the terminal, filled top to bottom like GNU ls. */
function columns(entries: Listed[], width: number): string {
  const lengths = entries.map(({ name }) => name.length);
  for (let rows = 1; rows <= entries.length; rows++) {
    const widths: number[] = [];
    lengths.forEach((length, index) => {
      const column = Math.floor(index / rows);
      widths[column] = Math.max(widths[column] ?? 0, length + 2);
    });
    if (rows < entries.length && widths.reduce((sum, value) => sum + value, -2) > width) continue;
    return Array.from({ length: rows }, (_, row) =>
      entries
        .filter((_, index) => index % rows === row)
        .map(({ name, label }, column, all) =>
          column < all.length - 1 ? label + " ".repeat(widths[column]! - name.length) : label,
        )
        .join(""),
    ).join("\n");
  }
  return "";
}

const ls: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const { fs, env } = io.ctx;
  let code = 0;
  const found = (rest.length ? rest : ["."]).filter((target) => {
    const ok = attempt(io, `ls: cannot access '${target}'`, () => stat(fs, at(io, target)));
    if (!ok) code = 2;
    return ok;
  });
  const entry = (name: string, path: string): Listed => {
    const node = fs[path]!;
    const quoted = io.tty && /[\s'"$&()*;<>?|]/.test(name) ? `'${name}'` : name;
    const mark = node.type === "dir" && (flags.has("F") || flags.has("p")) ? "/" : "";
    return { name: quoted + mark, label: nameColor(io, quoted, node) + mark, node, path };
  };
  const order = (a: Listed, b: Listed) =>
    flags.has("t") ? b.node.mtime - a.node.mtime : flags.has("S") ? b.node.size - a.node.size : 0;
  const render = (entries: Listed[]) => {
    entries.sort(order);
    if (flags.has("r")) entries.reverse();
    if (flags.has("l")) return longLines(io, entries, flags.has("h")).join("\n");
    if (flags.has("1") || !io.tty) return entries.map(({ label }) => label).join("\n");
    return columns(entries, env.columns ?? 80);
  };
  const contents = (path: string): Listed[] => {
    const all = flags.has("a");
    const names = list(fs, path).filter((name) => all || flags.has("A") || !name.startsWith("."));
    return [...(all ? [".", ".."] : []), ...names].map((name) => entry(name, resolve(path, name)));
  };

  const isFolder = (target: string) => fs[at(io, target)]!.type === "dir" && !flags.has("d");
  const files = found.filter((target) => !isFolder(target));
  const folders = found.filter(isFolder);
  if (flags.has("R"))
    for (const folder of [...folders]) {
      const root = at(io, folder);
      const below = walk(fs, root).filter(
        (path) => fs[path]?.type === "dir" && !path.slice(root.length).includes("/."),
      );
      folders.push(...below.map((path) => folder.replace(/\/$/, "") + path.slice(root.length)));
    }
  const blocks = files.length ? [render(files.map((target) => entry(target, at(io, target))))] : [];
  for (const folder of folders) {
    const entries = contents(at(io, folder));
    const total = flags.has("l")
      ? `total ${flags.has("h") ? humanSize(blocksOf(entries) * 1024) : blocksOf(entries)}\n`
      : "";
    blocks.push((rest.length > 1 || flags.has("R") ? `${folder}:\n` : "") + total + render(entries));
  }
  const out = blocks.filter(Boolean).join("\n\n").replace(/\n+$/, "");
  return { out: out ? `${out}\n` : "", code };
};

/** Disk use of the listed entries in 1 KiB blocks (files occupy whole 4 KiB pages). */
const blocksOf = (entries: Listed[]) => entries.reduce((sum, { node }) => sum + Math.ceil(node.size / 4096) * 4, 0);

const cd: Command = (args, io) => {
  if (args.length > 1) {
    io.err("bash: cd: too many arguments");
    return { out: "", code: 1 };
  }
  const { vars } = io.ctx;
  const back = args[0] === "-";
  if (back && !vars.OLDPWD) {
    io.err("bash: cd: OLDPWD not set");
    return { out: "", code: 1 };
  }
  const target = back ? vars.OLDPWD! : (args[0] ?? "~");
  const path = at(io, target);
  const ok = attempt(io, `bash: cd: ${target}`, () => {
    if (stat(io.ctx.fs, path).type !== "dir") throw new FsError("Not a directory");
  });
  if (!ok) return { out: "", code: 1 };
  vars.OLDPWD = io.ctx.cwd;
  io.ctx.cwd = vars.PWD = path;
  return { out: back ? `${path}\n` : "" };
};

const cat: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  let out = rest.length ? "" : io.stdin;
  let code = 0;
  for (const file of rest)
    if (
      !attempt(io, `cat: ${file}`, () => {
        out += file === "-" ? io.stdin : read(io.ctx.fs, at(io, file));
      })
    )
      code = 1;
  if (flags.has("n"))
    out = out
      .replace(/^(?=[^])/gm, () => "\0")
      .split("\0")
      .slice(1)
      .map((line, index) => `${String(index + 1).padStart(6)}\t${line}`)
      .join("");
  return { out, code };
};

/** Applies `change` to every path argument, reporting "<verb> '<path>': <error>" per failure. */
function eachPath(io: IO, paths: string[], verb: string, change: (path: string) => void) {
  if (!paths.length) {
    io.err(`${verb.split(":")[0]}: missing operand`);
    return { out: "", code: 1 };
  }
  const failures = paths.filter((path) => !attempt(io, `${verb} '${path}'`, () => change(at(io, path)))).length;
  return { out: "", code: failures ? 1 : 0 };
}

const mkdirCommand: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  return eachPath(io, rest, "mkdir: cannot create directory", (path) => {
    io.ctx.fs = mkdir(io.ctx.fs, path, flags.has("p"));
  });
};

const touch: Command = (args, io) =>
  eachPath(io, args, "touch: cannot touch", (path) => {
    const existing = io.ctx.fs[path];
    io.ctx.fs = write(io.ctx.fs, path, existing?.type === "file" ? (existing.content ?? "") : "");
  });

const rmCommand: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  if ((flags.has("r") || flags.has("R")) && rest.some((path) => at(io, path) === "/")) {
    io.err("rm: it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe");
    return { out: "", code: 1 };
  }
  const recursive = flags.has("r") || flags.has("R");
  const targets = flags.has("f") ? rest.filter((path) => io.ctx.fs[at(io, path)]) : rest;
  if (flags.has("f") && !targets.length) return { out: "" };
  return eachPath(io, targets, "rm: cannot remove", (path) => {
    io.ctx.fs = rm(io.ctx.fs, path, recursive);
  });
};

function transfer(name: "mv" | "cp"): Command {
  return (args, io) => {
    const { flags, rest } = parseFlags(args);
    const destination = rest.pop();
    if (!destination || !rest.length) {
      io.err(`${name}: missing destination file operand`);
      return { out: "", code: 1 };
    }
    const target = at(io, destination);
    if (rest.length > 1 && io.ctx.fs[target]?.type !== "dir") {
      io.err(`${name}: target '${destination}': Not a directory`);
      return { out: "", code: 1 };
    }
    return eachPath(io, rest, `${name}: cannot ${name === "mv" ? "move" : "copy"}`, (path) => {
      io.ctx.fs =
        name === "mv" ? mv(io.ctx.fs, path, target) : cp(io.ctx.fs, path, target, flags.has("r") || flags.has("R"));
    });
  };
}

const tree: Command = ([target = "."], io) => {
  const root = at(io, target);
  if (!attempt(io, `tree: ${target}`, () => list(io.ctx.fs, root))) return { out: "", code: 2 };
  const lines = [paint(io, "1;34", target)];
  const draw = (dir: string, prefix: string) => {
    const names = list(io.ctx.fs, dir).filter((name) => !name.startsWith("."));
    names.forEach((name, index) => {
      const last = index === names.length - 1;
      const path = resolve(dir, name);
      const node = io.ctx.fs[path]!;
      lines.push(`${prefix}${last ? "└── " : "├── "}${nameColor(io, name, node)}`);
      if (node.type === "dir") draw(path, prefix + (last ? "    " : "│   "));
    });
  };
  draw(root, "");
  const visible = walk(io.ctx.fs, root).filter((path) => !path.slice(root.length).includes("/."));
  const dirs = visible.filter((path) => io.ctx.fs[path]?.type === "dir").length;
  return { out: `${lines.join("\n")}\n\n${dirs} directories, ${visible.length - dirs} files\n` };
};

const pwd: Command = (_args, io) => ({ out: `${io.ctx.cwd}\n` });

const rmdir: Command = (args, io) =>
  eachPath(io, args, "rmdir: failed to remove", (path) => {
    if (stat(io.ctx.fs, path).type !== "dir") throw new FsError("Not a directory");
    if (list(io.ctx.fs, path).length) throw new FsError("Directory not empty");
    io.ctx.fs = rm(io.ctx.fs, path, true);
  });

const find: Command = (args, io) => {
  const { fs } = io.ctx;
  const split = args.findIndex((arg) => arg.startsWith("-"));
  const roots = args.slice(0, split === -1 ? undefined : split);
  const tests = split === -1 ? [] : args.slice(split);
  const checks: ((path: string, depth: number) => boolean)[] = [];
  let remove = false;
  for (let i = 0; i < tests.length; i++) {
    const [test, value = ""] = [tests[i]!, tests[i + 1]];
    if (test === "-print") continue;
    if (test === "-delete") {
      remove = true;
      continue;
    }
    i++;
    if (test === "-name" || test === "-iname") {
      const source = value
        .replace(/[.+^${}()|\\]/g, "\\$&")
        .replace(/\*/g, ".*")
        .replace(/\?/g, ".");
      const regex = new RegExp(`^${source}$`, test === "-iname" ? "i" : "");
      checks.push((path) => regex.test(basename(path)));
    } else if (test === "-type") checks.push((path) => (fs[path]!.type === "dir") === (value === "d"));
    else if (test === "-maxdepth") checks.push((_, depth) => depth <= Number(value));
    else if (test === "-mindepth") checks.push((_, depth) => depth >= Number(value));
    else if (test === "-empty") {
      i--;
      checks.push((path) => (fs[path]!.type === "dir" ? !list(fs, path).length : !fs[path]!.content));
    } else {
      io.err(`find: unknown predicate \`${test}'`);
      return { out: "", code: 1 };
    }
  }
  const out: string[] = [];
  let code = 0;
  for (const root of roots.length ? roots : ["."]) {
    const base = at(io, root);
    if (!attempt(io, `find: ‘${root}’`, () => stat(fs, base))) {
      code = 1;
      continue;
    }
    for (const path of [base, ...walk(fs, base).filter((child) => child !== base)]) {
      const below = path === base ? "" : path.slice(base === "/" ? 0 : base.length);
      const depth = below.split("/").length - 1;
      if (!checks.every((check) => check(path, depth))) continue;
      if (!remove) out.push(root.replace(/(.)\/$/, "$1").replace(/^\/$/, below ? "" : "/") + below);
      else if (io.ctx.fs[path]) io.ctx.fs = rm(io.ctx.fs, path, true);
    }
  }
  return { out: joined(out), code };
};

const du: Command = (args, io) => {
  const { flags, rest, values } = options(args, "d");
  const deepest = flags.has("s")
    ? 0
    : Number(values.d ?? args.find((arg) => arg.startsWith("--max-depth="))?.slice(12) ?? Infinity);
  const out: string[] = [];
  let code = 0;
  const size = (node: UsageNode) =>
    flags.has("h") ? humanSize(Math.max(node.size, 4096)) : String(Math.ceil(node.size / 4096) * 4);
  for (const target of rest.length ? rest : ["."]) {
    const base = at(io, target);
    if (!attempt(io, `du: cannot access '${target}'`, () => stat(io.ctx.fs, base))) {
      code = 1;
      continue;
    }
    // Children first, then their folder, as du walks the tree.
    const visit = (node: UsageNode, depth: number) => {
      for (const child of node.children) visit(child, depth + 1);
      const shown = depth === 0 || (depth <= deepest && (flags.has("a") || io.ctx.fs[node.path]?.type === "dir"));
      if (shown)
        out.push(`${size(node)}\t${target.replace(/(.)\/$/, "$1")}${node.path.slice(base === "/" ? 0 : base.length)}`);
    };
    visit(usageTree(io.ctx.fs, base), 0);
  }
  return { out: joined(out), code };
};

/** basename / dirname / realpath work on the text of a path. */
const onPath =
  (name: string, change: (path: string, io: IO, suffix?: string) => string): Command =>
  ([path, suffix], io) => {
    if (path) return { out: `${change(path, io, suffix)}\n` };
    io.err(`${name}: missing operand`);
    return { out: "", code: 1 };
  };

const trimSlash = (path: string) => path.replace(/(.)\/+$/, "$1");

/** Only the execute permission exists here: `chmod +x file`, `chmod 755 file` and their opposites. */
const chmod: Command = (args, io) => {
  const [mode = "", ...files] = args.filter((arg) => !/^-[Rvcf]+$/.test(arg));
  if (!files.length) {
    io.err(mode ? `chmod: missing operand after ‘${mode}’` : "chmod: missing operand");
    return { out: "", code: 1 };
  }
  const octal = /^[0-7]{3,4}$/.test(mode);
  if (!octal && !/^[ugoa]*[+=-][rwxX]+$/.test(mode)) {
    io.err(`chmod: invalid mode: ‘${mode}’`);
    return { out: "", code: 1 };
  }
  const exec = octal ? /[1357]/.test(mode.slice(-3)) : mode.includes("x") ? !mode.includes("-") : null;
  let code = 0;
  for (const file of files) {
    const path = at(io, file);
    const ok = attempt(io, `chmod: cannot access '${file}'`, () => {
      const node = stat(io.ctx.fs, path);
      if (node.type === "file" && exec !== null) io.ctx.fs = { ...io.ctx.fs, [path]: { ...node, exec } };
    });
    if (!ok) code = 1;
  }
  return { out: "", code };
};

/** less and more: a pager on the terminal, plain `cat` anywhere else. */
const page: Command = (args, io) => {
  const { flags, rest } = parseFlags(args.filter((arg) => !arg.startsWith("+")));
  if (!io.tty) return cat(rest, io);
  if (!rest.length && !io.stdin) {
    io.err('Missing filename ("less --help" for help)');
    return { out: "", code: 1 };
  }
  let text = rest.length ? "" : io.stdin;
  for (const file of rest) {
    const ok = attempt(io, file, () => {
      const node = stat(io.ctx.fs, at(io, file));
      if (node.type === "dir") throw new FsError("is a directory");
      text += (rest.length > 1 ? `${file}\n::::::::::::::\n` : "") + read(io.ctx.fs, at(io, file));
    });
    if (!ok) return { out: "", code: 1 };
  }
  const label = rest.length === 1 ? rest[0]! : "";
  io.effects.push({
    type: "program",
    call: { name: "pager", text, label, numbers: flags.has("N"), short: flags.has("F") },
  });
  return { out: "" };
};

export const COMMANDS: Record<string, Command> = {
  ls,
  cd,
  cat,
  pwd,
  tree,
  touch,
  mkdir: mkdirCommand,
  rm: rmCommand,
  mv: transfer("mv"),
  cp: transfer("cp"),
  rmdir,
  find,
  du,
  basename: onPath("basename", (path, _io, suffix) => {
    const name = basename(trimSlash(path));
    return suffix && name.endsWith(suffix) && name !== suffix ? name.slice(0, -suffix.length) : name;
  }),
  dirname: onPath("dirname", (path) => (path.includes("/") ? dirname(trimSlash(path)) : ".")),
  realpath: onPath("realpath", (path, io) => at(io, path)),
  chmod,
  less: page,
  more: page,
  ...TEXT_COMMANDS,
  ...SYSTEM_COMMANDS,
};

export const displayPath = (path: string) =>
  path === HOME || path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path;
