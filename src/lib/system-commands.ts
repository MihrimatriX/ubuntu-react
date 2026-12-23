// Session and system commands: package managers, processes, logs, settings, launchers. They report what the desktop
// really holds (io.ctx.env comes from the store) and return Effects for everything the UI has to carry out.
import { resolve, stat, usage, write } from "../os/fs";
import { EXECUTABLES } from "../os/executables";
import { COMMANDS, attempt, humanSize, paint, parseFlags } from "./commands";
import { quote } from "./expand";
import { gsettings } from "./gsettings";
import { MANUAL } from "./man";
import { BUILTINS, KEYWORDS, SCRIPT_COMMANDS } from "./script-commands";
import { pingHeader, pingReply, pingStatistics, pingTarget } from "./ping";
import type { Command, IO, ShellSnap } from "./shell";
import { joined, options } from "./text-commands";

const KERNEL = "6.8.0-45-generic";
const fail = (io: IO, message: string, code = 1) => {
  io.err(message);
  return { out: "", code };
};

/** Rows with columns padded to their widest cell; `right` lists the right-aligned ones. */
function table(rows: string[][], right: number[] = [], gap = "  "): string {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]?.length ?? 0)));
  return joined(
    rows.map((row) =>
      row
        .map((cell, i) =>
          right.includes(i) ? cell.padStart(widths[i]!) : i === row.length - 1 ? cell : cell.padEnd(widths[i]!),
        )
        .join(gap),
    ),
  );
}

const LOGO = [
  "            .-/+oossssoo+/-.",
  "        `:+ssssssssssssssssss+:`",
  "      -+ssssssssssssssssssyyssss+-",
  "    .ossssssssssssssssss dMMMNy sssso.",
  "   /sssssssssss hdmmNNmmyNMMMMh ssssss/",
  "  +sssssssss hmydMMMMMMMNddddy ssssssss+",
  " /ssssssss hNMMMyhhyyyyhmNMMMNh ssssssss/",
  ".ssssssss dMMMNh          hNMMMd ssssssss.",
  "+sss yyyy NMMMh            hMMMN yyyy sss+",
  "ossy NMMMNyMMh              hmmmh ssssssso",
  "+sss yyyy NMMMh            hMMMN yyyy sss+",
  ".ssssssss dMMMNh          hNMMMd ssssssss.",
  " /ssssssss hNMMMyhhyyyyhdNMMMNh ssssssss/",
  "  +sssssssss dmydMMMMMMMMddddy ssssssss+",
  "   /sssssssssss hdmNNNNmyNMMMMh ssssss/",
  "    .ossssssssssssssssss dMMMNy sssso.",
  "      -+sssssssssssssssssyyyssss+-",
  "        `:+ssssssssssssssssss+:`",
  "            .-/+oossssoo+/-.",
];

const LOGO_WIDTH = Math.max(...LOGO.map((line) => line.length)) + 3;

const neofetch: Command = (_args, io) => {
  const { env } = io.ctx;
  const minutes = Math.floor((Date.now() - env.startedAt) / 60_000);
  const info = [
    `${paint(io, "1;31", env.user)}@${paint(io, "1;31", env.host)}`,
    "-".repeat(env.user.length + env.host.length + 1),
    ["OS", "Ubuntu 24.04.1 LTS x86_64"],
    ["Host", "Browser Virtual Machine"],
    ["Kernel", KERNEL],
    ["Uptime", `${minutes} min${minutes === 1 ? "" : "s"}`],
    ["Packages", `1687 (dpkg), ${SYSTEM_SNAPS.length + (env.installed?.length ?? 0)} (snap)`],
    ["Shell", "bash 5.2.21"],
    ["Resolution", env.resolution],
    ["DE", "GNOME 46"],
    ["WM", "Mutter"],
    ["Theme", "Yaru [GTK3/4]"],
    ["Icons", "Yaru [GTK3/4]"],
    ["Terminal", "gnome-terminal"],
    ["CPU", `Virtual CPU (${env.cores})`],
    ["Windows", String(env.windows)],
  ].map((row) => (typeof row === "string" ? row : `${paint(io, "1;31", row[0]!)}: ${row[1]}`));
  return {
    out: `${LOGO.map((line, index) => `${paint(io, "31", line.padEnd(LOGO_WIDTH))}${info[index] ?? ""}`).join("\n")}\n`,
  };
};

/** Opens a path in `appId` (or by MIME type when undefined). Editors create a missing file, like gedit. */
const openFile =
  (name: string, appId?: string, create = false): Command =>
  ([target], io) => {
    if (!target) {
      if (appId) io.effects.push({ type: "open", appId });
      else io.err(`${name}: missing argument`);
      return { out: "", code: appId ? 0 : 1 };
    }
    const path = resolve(io.ctx.cwd, target);
    const ok = attempt(io, `${name}: ${target}`, () => {
      if (create && !io.ctx.fs[path]) io.ctx.fs = write(io.ctx.fs, path, "");
      stat(io.ctx.fs, path);
    });
    if (ok) io.effects.push({ type: "open", appId, path });
    return { out: "", code: ok ? 0 : 1 };
  };

const firefox: Command = ([url], io) => {
  io.effects.push({ type: "open", appId: "firefox", args: url ? [url] : undefined });
  return { out: "" };
};

const effect =
  (type: "clear" | "exit"): Command =>
  (_args, io) => {
    io.effects.push({ type });
    return { out: "" };
  };

const endSession =
  (kind: "logout" | "restart" | "poweroff" | "lock"): Command =>
  (_args, io) => {
    io.effects.push({ type: "session", kind });
    return { out: "" };
  };

const sudo: Command = (args, io) => {
  const [name, ...rest] = args.filter((arg, index) => index > 0 || !/^-[EHnS]$/.test(arg));
  if (!name) return fail(io, "usage: sudo -h | -K | -k | -V\nusage: sudo [-ABbEHnPS] [command [arg ...]]");
  if (name === "-i" || name === "-s" || name === "su")
    return fail(io, "sudo: root shells are not available in this terminal");
  const file: Command = (values) => io.start([name, ...values].map(quote).join(" "));
  const command = COMMANDS[name] ?? (name.includes("/") ? file : undefined);
  if (!command) return fail(io, `sudo: ${name}: command not found`);
  const { root } = io.ctx.scope;
  io.ctx.scope.root = true;
  try {
    const result = command(rest, io);
    // A script runs after this command has returned, so it becomes root and gives it back by itself.
    if (result.tasks)
      result.tasks = [
        { mark: "then", then: (ctx) => void (ctx.scope.root = true) },
        ...result.tasks,
        { mark: "restore", then: (ctx) => void (ctx.scope.root = root) },
      ];
    return result;
  } finally {
    io.ctx.scope.root = root;
  }
};

// --- Packages -----------------------------------------------------------------------------------------------------

/** The snaps a fresh 24.04 desktop ships with. */
const SYSTEM_SNAPS = [
  ["bare", "1.0", "5", "latest/stable", "canonical✓", "base"],
  ["core22", "20240904", "1621", "latest/stable", "canonical✓", "base"],
  ["firefox", "146.0", "5134", "latest/stable/…", "mozilla✓", "-"],
  ["gnome-42-2204", "0+git.510a601", "176", "latest/stable/…", "canonical✓", "-"],
  ["gtk-common-themes", "0.1-81-g442e511", "1535", "latest/stable/…", "canonical✓", "-"],
  ["snap-store", "0+git.7a3a49a6", "1173", "latest/stable/…", "canonical✓", "-"],
  ["snapd", "2.63", "21759", "latest/stable", "canonical✓", "snapd"],
];

const findSnap = (io: IO, name: string) =>
  io.ctx.env.snaps?.find((snap) => [snap.id, snap.name, `gnome-${snap.id}`].includes(name));
const isInstalled = (io: IO, snap: ShellSnap) => {
  const change = io.effects.findLast((item) => item.type === "snap" && item.id === snap.id);
  return change?.type === "snap" ? change.action === "install" : !!io.ctx.env.installed?.includes(snap.id);
};

const snap: Command = ([action, ...rest], io) => {
  const { rest: names } = parseFlags(rest);
  const all = io.ctx.env.snaps ?? [];
  const [name = ""] = names;
  const found = findSnap(io, name);
  const system = SYSTEM_SNAPS.find((row) => row[0] === name);
  if (action === "list")
    return {
      out: table([
        ["Name", "Version", "Rev", "Tracking", "Publisher", "Notes"],
        ...[
          ...SYSTEM_SNAPS,
          ...all
            .filter((item) => isInstalled(io, item))
            .map((item) => [item.name, item.version, "912", "latest/stable", "gnome✓", "-"]),
        ].sort((a, b) => a[0]!.localeCompare(b[0]!)),
      ]),
    };
  if (action === "find" || action === "search") {
    const needle = names.join(" ").toLowerCase();
    const hits = all.filter((item) => `${item.name} ${item.summary}`.toLowerCase().includes(needle));
    if (!hits.length) return fail(io, `No matching snaps for "${needle}"`, 0);
    return {
      out: table([
        ["Name", "Version", "Publisher", "Notes", "Summary"],
        ...hits.map((item) => [item.name, item.version, "gnome✓", "-", item.summary]),
      ]),
    };
  }
  if (action === "refresh") return { out: "All snaps up to date.\n" };
  if (action === "version" || action === "--version")
    return {
      out: `snap    2.63+24.04ubuntu0.1\nsnapd   2.63+24.04ubuntu0.1\nseries  16\nubuntu  24.04\nkernel  ${KERNEL}\n`,
    };
  if (action === "info" || action === "install" || action === "remove") {
    if (!name) return fail(io, "error: the required argument `<snap>` was not provided");
    if (action === "info" && found)
      return {
        out: `name:      ${found.name}\nsummary:   ${found.summary}\npublisher: ${found.developer}✓\nlicense:   GPL-3.0+\ninstalled: ${isInstalled(io, found) ? found.version : "no"}\nchannels:\n  latest/stable: ${found.version}\n`,
      };
    if (system && action === "install")
      return { out: `snap "${name}" is already installed, see 'snap help refresh'\n` };
    if (system && action === "remove")
      return fail(io, `error: cannot remove "${name}": snap "${name}" is needed by this desktop`);
    if (!found && action === "remove") return fail(io, `snap "${name}" is not installed`);
    if (!found) return fail(io, `error: snap "${name}" not found`);
    if (action === "install" && isInstalled(io, found))
      return { out: `snap "${found.name}" is already installed, see 'snap help refresh'\n` };
    if (action === "remove" && !isInstalled(io, found)) return fail(io, `snap "${found.name}" is not installed`);
    io.effects.push({ type: "snap", action: action as "install" | "remove", id: found.id });
    return {
      out:
        action === "install"
          ? `${found.name} ${found.version} from ${found.developer}${paint(io, "32", "✓")} installed\n`
          : `${found.name} removed\n`,
    };
  }
  return fail(
    io,
    action
      ? `error: unknown command "${action}", see 'snap help'.`
      : "The snap command lets you install, configure, refresh and remove snaps.\n\nUsage: snap <command> [<options>...]\n\nCommonly used commands: find, info, install, remove, refresh, list",
  );
};

const READING = "Reading package lists... Done\nBuilding dependency tree... Done\nReading state information... Done\n";
const NOTHING = "0 upgraded, 0 newly installed, 0 to remove and 0 not upgraded.\n";

const apt: Command = ([action, ...rest], io) => {
  const { rest: names } = parseFlags(rest);
  const privileged = ["update", "upgrade", "full-upgrade", "dist-upgrade", "install", "remove", "purge", "autoremove"];
  if (!action)
    return fail(
      io,
      "apt 2.7.14 (amd64)\nUsage: apt [options] command\n\nMost used commands: list, search, show, install, remove, update, upgrade",
    );
  if (privileged.includes(action) && !io.ctx.scope.root)
    return fail(
      io,
      action === "update"
        ? "Reading package lists... Done\nE: Could not open lock file /var/lib/apt/lists/lock - open (13: Permission denied)\nE: Unable to lock directory /var/lib/apt/lists/"
        : "E: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?",
      100,
    );
  if (action === "update")
    return {
      out: `${["noble", "noble-updates", "noble-backports", "noble-security"]
        .map(
          (suite, index) =>
            `Hit:${index + 1} http://${suite === "noble-security" ? "security" : "archive"}.ubuntu.com/ubuntu ${suite} InRelease\n`,
        )
        .join("")}${READING}All packages are up to date.\n`,
    };
  if (/upgrade$/.test(action)) return { out: `${READING}Calculating upgrade... Done\n${NOTHING}` };
  if (action === "autoremove") return { out: READING + NOTHING };
  if (action === "list") {
    const upgradable = rest.includes("--upgradable");
    const rows = (io.ctx.env.snaps ?? []).map(
      (item) =>
        `${paint(io, "32", item.name)}/noble ${item.version} amd64${isInstalled(io, item) ? " [installed]" : ""}`,
    );
    return { out: `Listing... Done\n${upgradable ? "" : joined(rows)}` };
  }
  const [name = ""] = names;
  const all = io.ctx.env.snaps ?? [];
  if (action === "search") {
    const hits = all.filter((item) => `${item.name} ${item.summary}`.toLowerCase().includes(name.toLowerCase()));
    return {
      out: `Sorting... Done\nFull Text Search... Done\n${hits.map((item) => `${paint(io, "32", item.name)}/noble ${item.version} amd64\n  ${item.summary}\n\n`).join("")}`,
    };
  }
  const found = findSnap(io, name);
  if (action === "show")
    return found
      ? {
          out: `Package: ${found.name}\nVersion: ${found.version}\nSection: universe/gnome\nMaintainer: Ubuntu Developers <ubuntu-devel-discuss@lists.ubuntu.com>\nDescription: ${found.summary}\n`,
        }
      : fail(io, `E: No packages found`, 100);
  if (action !== "install" && action !== "remove" && action !== "purge")
    return fail(io, `E: Invalid operation ${action}`, 100);
  if (!found) {
    const present = name in COMMANDS || Object.values(EXECUTABLES).includes(name);
    if (present && action === "install") return { out: `${READING}${name} is already the newest version.\n${NOTHING}` };
    if (present) return fail(io, `E: ${name} is part of this desktop and cannot be removed`, 100);
    io.err(`E: Unable to locate package ${name}`);
    return { out: READING, code: 100 };
  }
  const installed = isInstalled(io, found);
  if (action === "install") {
    if (installed)
      return { out: `${READING}${found.name} is already the newest version (${found.version}).\n${NOTHING}` };
    io.effects.push({ type: "snap", action: "install", id: found.id });
    return {
      out: `${READING}The following NEW packages will be installed:\n  ${found.name}\n0 upgraded, 1 newly installed, 0 to remove and 0 not upgraded.\nSetting up ${found.name} (${found.version}) ...\nProcessing triggers for desktop-file-utils (0.27-2build1) ...\n`,
    };
  }
  if (!installed) return { out: `${READING}Package '${found.name}' is not installed, so not removed\n${NOTHING}` };
  io.effects.push({ type: "snap", action: "remove", id: found.id });
  return {
    out: `${READING}The following packages will be REMOVED:\n  ${found.name}\n0 upgraded, 0 newly installed, 1 to remove and 0 not upgraded.\nRemoving ${found.name} (${found.version}) ...\n`,
  };
};

// --- Processes and machine ----------------------------------------------------------------------------------------

const clock = (time: number) => new Date(time).toTimeString().slice(0, 5);

const ps: Command = (args, io) => {
  const { processes = [], startedAt, memory } = io.ctx.env;
  const text = args.join("");
  if (/u/.test(text) || /f/.test(text)) {
    const total = (memory?.total ?? 8e9) / 1024 ** 2;
    return {
      out: table(
        [
          ["USER", "PID", "%CPU", "%MEM", "RSS", "START", "COMMAND"],
          ...processes.map((item) => [
            item.user,
            String(item.pid),
            item.cpu.toFixed(1),
            ((item.memory / total) * 100).toFixed(1),
            String(Math.round(item.memory * 1024)),
            clock(startedAt),
            item.command,
          ]),
        ],
        [1, 2, 3, 4],
      ),
    };
  }
  const every = /[eAx]/.test(text);
  const rows = every
    ? processes.map((item) => [String(item.pid), "?", "00:00:00", item.name])
    : [
        ["4242", "pts/0", "00:00:00", "bash"],
        ["4311", "pts/0", "00:00:00", "ps"],
      ];
  return { out: table([["PID", "TTY", "TIME", "CMD"], ...rows], [0]) };
};

const up = (io: IO) => {
  const minutes = Math.floor((Date.now() - io.ctx.env.startedAt) / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
};
const uptimeLine = (io: IO) =>
  `${new Date().toTimeString().slice(0, 8)} up ${up(io)},  1 user,  load average: 0.${10 + ((io.ctx.env.windows * 7) % 80)}, 0.12, 0.09`;

const top: Command = (args, io) => {
  const { values, flags } = options(args, "ndo");
  const sort = values.o?.toUpperCase() ?? "%CPU";
  if (io.tty && !flags.has("b")) {
    io.effects.push({ type: "program", call: { name: "top", seconds: Math.max(Number(values.d) || 3, 0.5), sort } });
    return { out: "" };
  }
  const { processes = [], memory = { total: 8e9, used: 2.6e9 } } = io.ctx.env;
  const mib = (bytes: number) => (bytes / 1024 ** 2).toFixed(1);
  const busy = processes.reduce((sum, item) => sum + item.cpu, 0) / Math.max(1, io.ctx.env.cores);
  return {
    out: `top - ${uptimeLine(io)}
Tasks: ${processes.length} total,   1 running, ${processes.length - 1} sleeping,   0 stopped,   0 zombie
%Cpu(s): ${busy.toFixed(1)} us,  0.3 sy,  0.0 ni, ${(99.7 - busy).toFixed(1)} id
MiB Mem : ${mib(memory.total)} total, ${mib(memory.total - memory.used)} free, ${mib(memory.used)} used

${table(
  [
    ["PID", "USER", "%CPU", "%MEM", "COMMAND"],
    ...[...processes]
      .sort((a, b) =>
        sort === "PID" ? a.pid - b.pid : sort === "%MEM" ? b.memory - a.memory : b.cpu - a.cpu || b.memory - a.memory,
      )
      .map((item) => [
        String(item.pid),
        item.user,
        item.cpu.toFixed(1),
        (((item.memory * 1024 ** 2) / memory.total) * 100).toFixed(1),
        item.name,
      ]),
  ],
  [0, 2, 3],
)}`,
  };
};

/** Ends a window's process; the session daemons belong to the desktop and refuse. */
function terminate(io: IO, label: string, pid: number): boolean {
  const target = io.ctx.env.processes?.find((item) => item.pid === pid);
  if (target && pid >= 3000) {
    io.effects.push({ type: "kill", pid });
    return true;
  }
  io.err(`${label} - ${target ? "Operation not permitted" : "No such process"}`);
  return false;
}

const kill: Command = (args, io) => {
  const pids = args.filter((arg) => !arg.startsWith("-"));
  if (!pids.length)
    return fail(io, "kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]", 2);
  return {
    out: "",
    code: pids.map((pid) => terminate(io, `bash: kill: (${pid})`, Number(pid))).every(Boolean) ? 0 : 1,
  };
};

const killall: Command = (args, io) => {
  const names = args.filter((arg) => !arg.startsWith("-"));
  let code = 0;
  for (const name of names) {
    const found = (io.ctx.env.processes ?? []).filter((item) => item.name === name);
    if (!found.length) io.err(`${name}: no process found`);
    if (!found.length || !found.every((item) => terminate(io, `${name}(${item.pid})`, item.pid))) code = 1;
  }
  return { out: "", code };
};

const free: Command = (args, io) => {
  const { flags } = parseFlags(args);
  const { total, used } = io.ctx.env.memory ?? { total: 8e9, used: 2.6e9 };
  const size = (bytes: number) =>
    flags.has("h") ? `${humanSize(bytes)}i` : String(Math.round(bytes / (flags.has("m") ? 1024 ** 2 : 1024)));
  const cache = (total - used) * 0.4;
  return {
    out: table(
      [
        ["", "total", "used", "free", "shared", "buff/cache", "available"],
        [
          "Mem:",
          size(total),
          size(used),
          size(total - used - cache),
          size(total * 0.01),
          size(cache),
          size(total - used),
        ],
        ["Swap:", size(4 * 1024 ** 3), flags.has("h") ? "0B" : "0", size(4 * 1024 ** 3), "", "", ""],
      ],
      [1, 2, 3, 4, 5, 6],
      "   ",
    ).replace(/ +$/gm, ""),
  };
};

const df: Command = (args, io) => {
  const { flags } = parseFlags(args);
  const total = io.ctx.env.disk ?? 5 * 1024 ** 2;
  const used = usage(io.ctx.fs);
  const size = (bytes: number) => (flags.has("h") ? humanSize(bytes) : String(Math.ceil(bytes / 1024)));
  return {
    out: table(
      [
        ["Filesystem", flags.has("h") ? "Size" : "1K-blocks", "Used", "Avail", "Use%", "Mounted on"],
        [
          "/dev/vfs0",
          size(total),
          size(used),
          size(Math.max(0, total - used)),
          `${Math.ceil((used / total) * 100)}%`,
          "/",
        ],
      ],
      [1, 2, 3, 4],
      " ",
    ),
  };
};

const PRIORITIES = ["emerg", "alert", "crit", "err", "warning", "0", "1", "2", "3", "4"];

/** journalctl -f follows the log; what does not fit on the screen goes through the pager. */
const journalctl: Command = (args, io) => {
  const { flags, values } = options(args, "npt");
  const kept = args.filter((arg) => !/^(-f|--follow|--no-pager)$/.test(arg));
  if (flags.has("f") || flags.has("follow")) {
    if (io.tty)
      io.effects.push({
        type: "program",
        call: { name: "follow", command: ["journalctl", ...kept.map(quote)].join(" ") },
      });
    return journal(values.n ? kept : [...kept, "-n", "10"], io);
  }
  const result = journal(kept, io);
  if (!io.tty || flags.has("no-pager")) return result;
  io.effects.push({ type: "program", call: { name: "pager", text: result.out, label: "", short: true } });
  return { ...result, out: "" };
};

const journal: Command = (args, io) => {
  const { values } = options(args, "npt");
  let entries = io.ctx.env.journal ?? [];
  if (values.p && PRIORITIES.includes(values.p)) entries = entries.filter((entry) => entry.important);
  if (values.t) entries = entries.filter((entry) => entry.source === values.t);
  if (values.n) entries = entries.slice(-Number(values.n));
  if (!entries.length) return { out: "-- No entries --\n" };
  return {
    out: joined(
      entries.map(({ time, source, message, important }) => {
        const date = new Date(time);
        const stamp = `${date.toLocaleString("en-US", { month: "short" })} ${String(date.getDate()).padStart(2, "0")} ${date.toTimeString().slice(0, 8)}`;
        return `${stamp} ${io.ctx.env.host} ${source}: ${important ? paint(io, "1;31", message) : message}`;
      }),
    ),
  };
};

const lsbRelease: Command = (args) => {
  const { flags } = parseFlags(args);
  const all = flags.has("a") || flags.has("all");
  const rows: [string, string, string][] = [
    ["i", "Distributor ID", "Ubuntu"],
    ["d", "Description", "Ubuntu 24.04.1 LTS"],
    ["r", "Release", "24.04"],
    ["c", "Codename", "noble"],
  ];
  const shown = rows.filter(([flag]) => all || flags.has(flag));
  const short = flags.has("s");
  return {
    out: `No LSB modules are available.\n${joined(shown.map(([, name, value]) => (short ? value : `${name}:\t${value}`)))}`,
  };
};

const uname: Command = (args, io) => {
  const { flags } = parseFlags(args);
  const parts: [string, string][] = [
    ["s", "Linux"],
    ["n", io.ctx.env.host],
    ["r", KERNEL],
    ["v", "#45-Ubuntu SMP PREEMPT_DYNAMIC Fri Aug 30 12:02:04 UTC 2024"],
    ["m", "x86_64"],
    ["p", "x86_64"],
    ["i", "x86_64"],
    ["o", "GNU/Linux"],
  ];
  const shown = parts.filter(([flag]) => flags.has("a") || flags.has(flag) || (!flags.size && flag === "s"));
  return { out: `${shown.map(([, value]) => value).join(" ")}\n` };
};

const FORMATS: Record<string, (date: Date) => string> = {
  Y: (date) => String(date.getFullYear()),
  y: (date) => String(date.getFullYear()).slice(-2),
  m: (date) => String(date.getMonth() + 1).padStart(2, "0"),
  d: (date) => String(date.getDate()).padStart(2, "0"),
  e: (date) => String(date.getDate()).padStart(2),
  H: (date) => String(date.getHours()).padStart(2, "0"),
  M: (date) => String(date.getMinutes()).padStart(2, "0"),
  S: (date) => String(date.getSeconds()).padStart(2, "0"),
  F: (date) => `${FORMATS.Y!(date)}-${FORMATS.m!(date)}-${FORMATS.d!(date)}`,
  T: (date) => date.toTimeString().slice(0, 8),
  A: (date) => date.toLocaleDateString("en-US", { weekday: "long" }),
  a: (date) => date.toLocaleDateString("en-US", { weekday: "short" }),
  B: (date) => date.toLocaleDateString("en-US", { month: "long" }),
  b: (date) => date.toLocaleDateString("en-US", { month: "short" }),
  s: (date) => String(Math.floor(date.getTime() / 1000)),
  "%": () => "%",
};

const date: Command = ([format], io) => {
  const now = new Date();
  if (format?.startsWith("+"))
    return { out: `${format.slice(1).replace(/%(.)/g, (match, key: string) => FORMATS[key]?.(now) ?? match)}\n` };
  if (format) return fail(io, `date: cannot set date: Operation not permitted`);
  const zone = /GMT([+-]\d{2})/.exec(now.toString())?.[1] ?? "UTC";
  const time = now.toLocaleTimeString("en-US");
  return {
    out: `${FORMATS.a!(now)} ${FORMATS.b!(now)} ${FORMATS.e!(now)} ${time.padStart(11, "0")} ${zone} ${now.getFullYear()}\n`,
  };
};

const cal: Command = (args, io) => {
  const now = new Date();
  const [first, second] = args.map(Number);
  const [month, year] = args.length > 1 ? [first! - 1, second!] : [now.getMonth(), now.getFullYear()];
  if (args.length === 1 || !(month >= 0 && month < 12) || !year)
    return fail(io, "Usage: cal [month year]", args.length ? 1 : 0);
  const start = new Date(year, month, 1);
  const days = new Date(year, month + 1, 0).getDate();
  const title = `${FORMATS.B!(start)} ${year}`;
  const cells = [
    ...Array<string>(start.getDay()).fill("  "),
    ...Array.from({ length: days }, (_, i) => {
      const today = now.getFullYear() === year && now.getMonth() === month && now.getDate() === i + 1;
      return today ? paint(io, "7", String(i + 1).padStart(2)) : String(i + 1).padStart(2);
    }),
  ];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, week) =>
    cells.slice(week * 7, week * 7 + 7).join(" "),
  );
  return {
    out: `${" ".repeat(Math.max(0, Math.floor((20 - title.length) / 2)))}${title}\nSu Mo Tu We Th Fr Sa\n${weeks.join("\n")}\n`,
  };
};

// --- Shell builtins -----------------------------------------------------------------------------------------------

const echo: Command = (args) => {
  let end = 0;
  while (/^-[neE]+$/.test(args[end] ?? "")) end++;
  const flags = args.slice(0, end).join("");
  const text = args.slice(end).join(" ");
  const shown = flags.includes("e")
    ? text.replace(
        /\\(n|t|\\|e|033)/g,
        (_, key: string) => ({ n: "\n", t: "\t", "\\": "\\", e: "\x1b", "033": "\x1b" })[key]!,
      )
    : text;
  return { out: flags.includes("n") ? shown : `${shown}\n` };
};

const setAll =
  (kind: "vars" | "aliases", name: string): Command =>
  (args, io) => {
    const values = io.ctx[kind];
    const line = (key: string) =>
      kind === "vars" ? `declare -x ${key}="${values[key]}"` : `alias ${key}='${values[key]}'`;
    if (!args.length) return { out: joined(Object.keys(values).sort().map(line)) };
    const out: string[] = [];
    let code = 0;
    for (const arg of args) {
      const at = arg.indexOf("=");
      if (at > 0) values[arg.slice(0, at)] = arg.slice(at + 1);
      else if (kind === "aliases" && values[arg] !== undefined) out.push(line(arg));
      else if (kind === "aliases") {
        io.err(`bash: ${name}: ${arg}: not found`);
        code = 1;
      }
    }
    return { out: joined(out), code };
  };

const unset =
  (kind: "vars" | "aliases"): Command =>
  (args, io) => {
    for (const arg of args) {
      delete io.ctx[kind][arg];
      if (kind === "vars") delete io.ctx.scope.functions[arg];
    }
    return { out: "" };
  };

const printenv: Command = (args, io) => {
  const { vars } = io.ctx;
  if (!args.length)
    return {
      out: joined(
        Object.entries(vars)
          .filter(([name]) => /^\w+$/.test(name))
          .map(([name, value]) => `${name}=${value}`),
      ),
    };
  return { out: joined(args.flatMap((name) => vars[name] ?? [])), code: args.every((name) => name in vars) ? 0 : 1 };
};

const which: Command = (args) => {
  const found = args.filter((name) => COMMANDS[name] && !BUILTINS.includes(name));
  return {
    out: joined(
      found.map((name) => (name === "snap" || name !== "firefox" ? `/usr/bin/${name}` : "/snap/bin/firefox")),
    ),
    code: found.length === args.length ? 0 : 1,
  };
};

const type: Command = (args, io) => {
  let code = 0;
  const out = args.flatMap((name) => {
    if (io.ctx.aliases[name] !== undefined) return [`${name} is aliased to \`${io.ctx.aliases[name]}'`];
    if (KEYWORDS.includes(name)) return [`${name} is a shell keyword`];
    if (io.ctx.scope.functions[name]) return [`${name} is a function`];
    if (BUILTINS.includes(name)) return [`${name} is a shell builtin`];
    if (COMMANDS[name]) return [`${name} is /usr/bin/${name}`];
    io.err(`bash: type: ${name}: not found`);
    code = 1;
    return [];
  });
  return { out: joined(out), code };
};

const man: Command = (args, io) => {
  const name = args.find((arg) => !/^\d$/.test(arg));
  if (!name) return fail(io, "What manual page do you want?\nFor example, try 'man man'.");
  const page = MANUAL[name];
  if (!page) return fail(io, `No manual entry for ${name}`, 16);
  const [synopsis, summary] = page;
  const title = `${name.toUpperCase()}(1)`;
  const heading = (text: string) => paint(io, "1", text);
  const footer = `\n${"Ubuntu 24.04".padEnd(34)}${"April 2024".padEnd(20)}${title.padStart(26)}\n`;
  const text = `${title}${"User Commands".padStart(34)}${title.padStart(40 - title.length + 6)}\n\n${heading("NAME")}\n       ${name} - ${summary}\n\n${heading("SYNOPSIS")}\n       ${synopsis}\n${footer}`;
  if (!io.tty) return { out: text };
  io.effects.push({ type: "program", call: { name: "pager", text, label: `Manual page ${name}(1)` } });
  return { out: "" };
};

// --- Programs that run in the terminal ---------------------------------------------------------------------------

const nano: Command = (args, io) => {
  const { flags, rest } = parseFlags(args);
  const position = rest.find((arg) => /^\+\d/.test(arg));
  const target = rest.find((arg) => arg !== position);
  if (!io.tty) return fail(io, "Too many errors from stdin");
  const path = target ? resolve(io.ctx.cwd, target) : null;
  if (path && !io.ctx.fs[path] && io.ctx.fs[path.slice(0, path.lastIndexOf("/")) || "/"]?.type !== "dir")
    return fail(io, `Directory '${path.slice(0, path.lastIndexOf("/"))}' does not exist`);
  const line = Number(position?.slice(1).split(",")[0] ?? 1);
  io.effects.push({ type: "program", call: { name: "nano", path: target ?? null, line, numbers: flags.has("l") } });
  return { out: "" };
};

/** sleep 5, sleep 1.5m, sleep 1h 30m. */
const sleep: Command = (args, io) => {
  if (!args.length) return fail(io, "sleep: missing operand\nTry 'sleep --help' for more information.");
  const units: Record<string, number> = { "": 1, s: 1, m: 60, h: 3600, d: 86400 };
  let seconds = 0;
  for (const arg of args) {
    const [, value, unit] = /^(\d*\.?\d+)([smhd]?)$/.exec(arg) ?? [];
    if (!value) return fail(io, `sleep: invalid time interval ‘${arg}’\nTry 'sleep --help' for more information.`);
    seconds += Number(value) * units[unit!]!;
  }
  if (io.tty) io.effects.push({ type: "program", call: { name: "sleep", ms: Math.min(seconds * 1000, 2 ** 31 - 1) } });
  return { out: "" };
};

const watch: Command = (args, io) => {
  let seconds = 2;
  let plain = false;
  let index = 0;
  for (; args[index]?.startsWith("-"); index++) {
    const arg = args[index]!;
    if (/^(-n|--interval)$/.test(arg)) seconds = Number(args[++index]);
    else if (/^(-n|--interval=)\d/.test(arg)) seconds = Number(arg.replace(/^\D+/, ""));
    else if (/^(-t|--no-title)$/.test(arg)) plain = true;
  }
  const command = args.slice(index);
  if (!command.length || !(seconds > 0)) return fail(io, "Usage:\n watch [options] command");
  // One quoted argument is a command line of its own; several are one command and its arguments.
  const line = command.length === 1 ? command[0]! : command.map(quote).join(" ");
  if (!io.tty) return io.run(line);
  io.effects.push({ type: "program", call: { name: "watch", seconds: Math.max(seconds, 0.1), command: line, plain } });
  return { out: "" };
};

const ping: Command = (args, io) => {
  const { values, rest } = options(args, "ciWw");
  const [name] = rest;
  if (!name) return fail(io, "ping: usage error: Destination address required");
  const target = pingTarget(name, io.ctx.env.host);
  const local = target?.address === "127.0.0.1";
  if (!target || (io.ctx.env.online === false && !local))
    return target && target.name === target.address
      ? fail(io, "ping: connect: Network is unreachable", 2)
      : fail(io, `ping: ${name}: ${target ? "Temporary failure in name resolution" : "Name or service not known"}`, 2);
  const count = Number(values.c) || Infinity;
  const seconds = Math.max(Number(values.i) || 1, 0.2);
  if (io.tty) {
    io.effects.push({ type: "program", call: { name: "ping", target, count, seconds } });
    return { out: pingHeader(target) };
  }
  // Without a terminal nothing could stop it, so it ends after a few replies.
  const replies = Array.from({ length: Math.min(count, 4) }, (_, index) => pingReply(target, index + 1));
  const times = replies.map((reply) => reply.time);
  return {
    out: `${pingHeader(target)}${replies.map((reply) => reply.text).join("")}${pingStatistics(target, times, (times.length - 1) * 1001)}`,
  };
};

const ADDRESS = "192.168.1.42";
const ip: Command = (args, io) => {
  const what = args.find((arg) => !arg.startsWith("-")) ?? "";
  const up = io.ctx.env.online !== false;
  if ("route".startsWith(what) && what)
    return {
      out: up
        ? `default via 192.168.1.1 dev wlp2s0 proto dhcp src ${ADDRESS} metric 600\n192.168.1.0/24 dev wlp2s0 proto kernel scope link src ${ADDRESS} metric 600\n`
        : "",
    };
  if (!what || !["address", "link"].some((name) => name.startsWith(what)))
    return fail(
      io,
      "Usage: ip [ OPTIONS ] OBJECT { COMMAND | help }\nwhere  OBJECT := { address | link | route }",
      255,
    );
  const inet = (text: string) => ("address".startsWith(what) ? text : "");
  return {
    out: `1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000
    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00
${inet("    inet 127.0.0.1/8 scope host lo\n       valid_lft forever preferred_lft forever\n")}2: wlp2s0: <BROADCAST,MULTICAST,${up ? "UP,LOWER_UP" : "NO-CARRIER"}> mtu 1500 qdisc noqueue state ${up ? "UP" : "DOWN"} group default qlen 1000
    link/ether 3c:58:c2:1a:7e:42 brd ff:ff:ff:ff:ff:ff
${up ? inet(`    inet ${ADDRESS}/24 brd 192.168.1.255 scope global dynamic noprefixroute wlp2s0\n       valid_lft 86024sec preferred_lft 86024sec\n`) : ""}`,
  };
};

const time: Command = (args, io) => {
  const started = performance.now();
  const result = args.length ? io.run(args.map(quote).join(" ")) : { out: "", code: 0 };
  const seconds = ((performance.now() - started) / 1000).toFixed(3);
  io.err(`\nreal\t0m${seconds}s\nuser\t0m${seconds}s\nsys\t0m0.000s`);
  return result;
};

/** Every app's executable starts it: `gnome-calculator`, `baobab`, `yelp`… Optional apps must be installed first. */
const LAUNCHERS: Record<string, Command> = Object.fromEntries(
  Object.entries(EXECUTABLES).map(([appId, name]): [string, Command] => [
    name,
    (args, io) => {
      const optional = io.ctx.env.snaps?.find((item) => item.id === appId);
      if (optional && !isInstalled(io, optional))
        return fail(
          io,
          `Command '${name}' not found, but can be installed with:\nsudo snap install ${optional.name}`,
          127,
        );
      if (args[0]) return openFile(name, appId)(args, io);
      io.effects.push({ type: "open", appId });
      return { out: "" };
    },
  ]),
);

export const SYSTEM_COMMANDS: Record<string, Command> = {
  ...SCRIPT_COMMANDS,
  ...LAUNCHERS,
  echo,
  neofetch,
  sudo,
  firefox,
  snap,
  apt,
  "apt-get": apt,
  ps,
  top,
  kill,
  killall,
  free,
  df,
  journalctl,
  dmesg: (_args, io) => journal(["-t", "kernel"], io),
  uptime: (args, io) => ({
    out: args.includes("-p") ? `up ${up(io).replace(" min", " minutes")}\n` : ` ${uptimeLine(io)}\n`,
  }),
  lsb_release: lsbRelease,
  uname,
  date,
  cal,
  id: (_args, io) => ({
    out: io.ctx.scope.root
      ? "uid=0(root) gid=0(root) groups=0(root)\n"
      : "uid=1000(ubuntu) gid=1000(ubuntu) groups=1000(ubuntu),4(adm),24(cdrom),27(sudo),30(dip),46(plugdev),100(users)\n",
  }),
  groups: () => ({ out: "ubuntu adm cdrom sudo dip plugdev users\n" }),
  lscpu: (_args, io) => ({
    out: table(
      [
        ["Architecture:", "x86_64"],
        ["CPU op-mode(s):", "32-bit, 64-bit"],
        ["CPU(s):", String(io.ctx.env.cores)],
        ["Model name:", "Virtual CPU"],
      ],
      [],
      "   ",
    ),
  }),
  hostnamectl: (_args, io) => ({
    out: ` Static hostname: ${io.ctx.env.host}\n       Icon name: computer-vm\n         Chassis: vm\nOperating System: Ubuntu 24.04.1 LTS\n          Kernel: Linux ${KERNEL}\n    Architecture: x86-64\n`,
  }),
  hostname: ([flag], io) => ({ out: `${flag === "-I" ? `${ADDRESS} ` : io.ctx.env.host}\n` }),
  ip,
  ping,
  sleep,
  watch,
  time,
  whoami: (_args, io) => ({ out: `${io.ctx.scope.root ? "root" : io.ctx.env.user}\n` }),
  gsettings,
  reboot: endSession("restart"),
  poweroff: endSession("poweroff"),
  shutdown: (args, io) => endSession(args.includes("-r") ? "restart" : "poweroff")(args, io),
  "gnome-session-quit": (args, io) =>
    endSession(args.includes("--power-off") ? "poweroff" : args.includes("--reboot") ? "restart" : "logout")(args, io),
  loginctl: (args, io) =>
    args[0] === "lock-session"
      ? endSession("lock")(args, io)
      : fail(io, "loginctl: only lock-session is supported in this terminal"),
  clear: effect("clear"),
  history: (_args, io) => ({
    out: io.ctx.history.map((line, index) => `${String(index + 1).padStart(5)}  ${line}\n`).join(""),
  }),
  alias: setAll("aliases", "alias"),
  unalias: unset("aliases"),
  export: setAll("vars", "export"),
  unset: unset("vars"),
  env: printenv,
  printenv,
  which,
  type,
  man,
  whatis: (args, io) => {
    const known = args.filter((name) => MANUAL[name]);
    for (const name of args) if (!MANUAL[name]) io.err(`${name}: nothing appropriate.`);
    return {
      out: joined(known.map((name) => `${`${name} (1)`.padEnd(20)} - ${MANUAL[name]![1]}`)),
      code: known.length === args.length ? 0 : 16,
    };
  },
  help: () => ({
    out: `GNU bash, version 5.2.21(1)-release (x86_64-pc-linux-gnu)\nAvailable commands (try 'man name'):\n  ${Object.keys(COMMANDS).sort().join("  ")}\n`,
  }),
  gedit: openFile("gedit", "text-editor", true),
  nano,
  editor: nano,
  pico: nano,
  "gnome-text-editor": openFile("gnome-text-editor", "text-editor", true),
  "xdg-open": (args, io) => (/^https?:/.test(args[0] ?? "") ? firefox : openFile("xdg-open"))(args, io),
  nautilus: openFile("nautilus", "files"),
};
