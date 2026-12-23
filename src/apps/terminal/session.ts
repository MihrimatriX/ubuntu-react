// One terminal tab: an xterm instance plus a readline-style line editor (cursor and word keys, persistent history,
// Ctrl+R search, Tab completion, Ctrl+C/D/L/A/E/K/U/W, hidden sudo password prompt) that keeps the cursor right on
// commands that wrap past the right edge. Enter runs the pure shell against the store's VFS, commits the resulting fs
// and applies returned effects (open app, install a snap, clear, exit…). Profile preferences (scheme, font size,
// cursor) and GNOME Terminal's Find live here too.
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { displayPath } from "../../lib/commands";
import { assignLine, quote } from "../../lib/expand";
import {
  complete,
  run,
  unwind,
  type Effect,
  type ProgramCall,
  type ShellContext,
  type ShellResult,
} from "../../lib/shell";
import { needsMore, onOneLine } from "../../lib/syntax";
import { isBlobRef } from "../../os/blobs";
import { FsError, HOME, read, resolve, write } from "../../os/fs";
import { log, useJournal } from "../../os/journal";
import { openPath } from "../../os/launch";
import { defaultSettings, isOnline } from "../../os/settings";
import { QUOTA_CHARS } from "../../os/storage";
import { EXECUTABLES } from "../../os/executables";
import { useOS } from "../../os/store";
import { endSession } from "../../shell/EndSession";
import { processes } from "../monitor/model";
import { APPS } from "../registry";
import { follow, ping, readLine, sleep, top, watch } from "./monitors";
import { nano } from "./nano";
import { pager, wrapRows } from "./pager";
import { splitKeys, type Program, type ProgramHost } from "./program";

/** Tango palette, as GNOME Terminal's built-in palette; schemes only change background/foreground. */
const PALETTE = {
  black: "#171421",
  red: "#c01c28",
  green: "#26a269",
  yellow: "#a2734c",
  blue: "#12488b",
  magenta: "#a347ba",
  cyan: "#2aa1b3",
  white: "#d0cfcc",
  brightBlack: "#5e5c64",
  brightRed: "#f66151",
  brightGreen: "#33da7a",
  brightYellow: "#e9ad0c",
  brightBlue: "#2a7bde",
  brightMagenta: "#c061cb",
  brightCyan: "#33c7de",
  brightWhite: "#ffffff",
};

/** GNOME Terminal's built-in schemes; "yaru" is Ubuntu's default profile (aubergine). */
export const SCHEMES = {
  yaru: { label: "Ubuntu (Yaru)", background: "#300a24", foreground: "#ffffff" },
  "tango-dark": { label: "Tango Dark", background: "#2e3436", foreground: "#d3d7cf" },
  "tango-light": { label: "Tango Light", background: "#eeeeec", foreground: "#2e3436" },
  "solarized-dark": { label: "Solarized Dark", background: "#002b36", foreground: "#839496" },
  "solarized-light": { label: "Solarized Light", background: "#fdf6e3", foreground: "#657b83" },
  "gnome-dark": { label: "GNOME Dark", background: "#1e1e1e", foreground: "#ffffff" },
  "white-on-black": { label: "White on Black", background: "#000000", foreground: "#ffffff" },
  "black-on-white": { label: "Black on White", background: "#ffffff", foreground: "#000000" },
} as const;
export type SchemeId = keyof typeof SCHEMES;
export type TermPrefs = { scheme: SchemeId; fontSize: number; cursor: "block" | "bar" | "underline"; blink: boolean };

const themeOf = (scheme: SchemeId) => {
  const { background, foreground } = SCHEMES[scheme] ?? SCHEMES.yaru;
  const light = scheme.endsWith("light") || scheme === "black-on-white";
  return {
    ...PALETTE,
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: light ? "#3584e455" : "#b5d5ff66",
  };
};
const SUDO_MS = 15 * 60_000;
const startedAt = Date.now();
let sudoUntil = 0;

/** Ubuntu's first-terminal hint; like the real one it goes away once sudo has been used. */
const SUDO_HINT_FILE = `${HOME}/.sudo_as_admin_successful`;
const SUDO_HINT =
  'To run a command as administrator (user "root"), use "sudo <command>".\r\nSee "man sudo_root" for details.\r\n\r\n';

/** What this desktop tells the shell about itself. */
function environment(columns: number): ShellContext["env"] {
  const { settings, windows } = useOS.getState();
  const total = ((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8) * 0.965 * 1024 ** 3;
  const idle = { cpu: new Map(), stopped: new Set<number>(), nice: new Map(), killed: new Set<number>() };
  const table = processes(windows, idle, startedAt).sort((a, b) => a.pid - b.pid);
  return {
    user: "ubuntu",
    host: settings.deviceName,
    startedAt,
    resolution: `${innerWidth}x${innerHeight}`,
    cores: navigator.hardwareConcurrency || 4,
    windows: windows.length,
    columns,
    settings,
    defaults: defaultSettings(),
    online: isOnline(settings),
    processes: table,
    journal: useJournal.getState().entries,
    snaps: APPS.filter((app) => app.optional).map((app) => ({
      id: app.id,
      name: EXECUTABLES[app.id] ?? app.id,
      version: app.about.version,
      developer: app.about.developer,
      summary: app.description,
    })),
    installed: settings.snaps,
    memory: { total, used: table.reduce((sum, item) => sum + item.memory * 1024 ** 2, 1.6 * 1024 ** 3) },
    disk: QUOTA_CHARS,
  };
}

export class TermSession {
  readonly term = new Terminal({
    fontFamily: '"Ubuntu Sans Mono Variable", monospace',
    fontSize: 15,
    cursorBlink: true,
    theme: themeOf("yaru"),
    allowProposedApi: true,
  });
  private fit = new FitAddon();
  private line = "";
  private cursor = 0;
  /** Visible width of the current prompt, so cursor moves can account for wrapped command lines. */
  private promptLength = 0;
  private lastMatch: { row: number; col: number } | null = null;
  private historyIndex = -1;
  private sudoCommand: string | null = null;
  /** Ctrl+R: what has been typed so far and how many matches back we are. */
  private reverse: { query: string; skip: number } | null = null;
  private shell: Pick<ShellContext, "vars" | "aliases" | "code" | "scope"> = {};
  /** The lines so far of a command that goes on (an open quote, a loop without its `done`). */
  private pending: string[] = [];
  /** nano, less, top…: gets every key until it ends, then `rest` of its command line runs. */
  private program: Program | null = null;
  private rest: ShellResult["rest"] = [];
  private closed = false;
  /** The web address under the pointer; Ctrl+click opens it. */
  link: string | null = null;

  constructor(
    host: HTMLElement,
    public cwd: string,
    private hooks: { onTitle: (title: string) => void; onExit: () => void; onBusy: (busy: boolean) => void },
    prefs?: TermPrefs,
  ) {
    if (prefs) this.applyPrefs(prefs);
    this.term.loadAddon(this.fit);
    this.term.open(host);
    this.useWebgl();
    this.term.onData((data) => this.onData(data));
    this.term.onResize(() => this.program?.resize?.());
    this.findLinks();
    this.resize();
    const { fs } = useOS.getState();
    if (!fs[SUDO_HINT_FILE]) this.term.write(SUDO_HINT);
    if (fs[`${HOME}/.bashrc`]) this.evaluate("source ~/.bashrc");
    this.prompt();
  }

  /** The prompt and title use Settings › About's device name as the hostname, like a real install. */
  private get host() {
    return useOS.getState().settings.deviceName;
  }

  get title() {
    return `ubuntu@${this.host}: ${displayPath(this.cwd)}`;
  }

  applyPrefs({ scheme, fontSize, cursor, blink }: TermPrefs) {
    this.term.options.theme = themeOf(scheme);
    this.term.options.fontSize = fontSize;
    this.term.options.cursorStyle = cursor;
    this.term.options.cursorBlink = blink;
    this.resize();
  }

  /**
   * GNOME Terminal's Find: selects the next (or previous) match and scrolls it into view, wrapping around.
   * Returns false when the text does not occur at all.
   */
  find(query: string, { backwards = false, matchCase = false } = {}): boolean {
    if (!query) return false;
    const buffer = this.term.buffer.active;
    const needle = matchCase ? query : query.toLowerCase();
    const lines: string[] = [];
    for (let row = 0; row < buffer.length; row++) {
      const text = buffer.getLine(row)?.translateToString(true) ?? "";
      lines.push(matchCase ? text : text.toLowerCase());
    }
    const matches: { row: number; col: number }[] = [];
    lines.forEach((text, row) => {
      for (let col = text.indexOf(needle); col !== -1; col = text.indexOf(needle, col + 1)) matches.push({ row, col });
    });
    if (!matches.length) {
      this.term.clearSelection();
      this.lastMatch = null;
      return false;
    }
    // The first search lands on the newest match (the bottom of the output); then step through, wrapping around.
    const index = matches.findIndex((match) => match.row === this.lastMatch?.row && match.col === this.lastMatch.col);
    const next =
      index === -1 ? matches.at(-1)! : matches[(index + (backwards ? -1 : 1) + matches.length) % matches.length]!;
    this.lastMatch = next;
    this.term.select(next.col, next.row, query.length);
    this.term.scrollToLine(Math.max(next.row - Math.floor(this.term.rows / 2), 0));
    return true;
  }

  resetFind() {
    this.lastMatch = null;
    this.term.clearSelection();
  }

  /**
   * GPU renderer draws every glyph into its cell (the DOM renderer drifts on some fonts); DOM stays as fallback. It keeps
   * its drawing buffer so the dock's window previews can copy it.
   */
  private useWebgl() {
    try {
      const webgl = new WebglAddon(true);
      webgl.onContextLoss(() => webgl.dispose());
      this.term.loadAddon(webgl);
    } catch {
      // No WebGL2 (e.g. happy-dom or old GPUs): keep the DOM renderer.
    }
  }

  resize() {
    if (this.term.element?.offsetWidth) this.fit.fit();
  }

  /** Web addresses are underlined under the pointer, like GNOME Terminal's. */
  private findLinks() {
    this.term.registerLinkProvider({
      provideLinks: (y, callback) => {
        const text = this.term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
        const links = [...text.matchAll(/https?:\/\/[^\s"'<>]*[^\s"'<>.,;:!?)\]]/g)].map((match) => ({
          text: match[0],
          range: { start: { x: match.index + 1, y }, end: { x: match.index + match[0].length, y } },
          activate: (event: MouseEvent, url: string) => event.ctrlKey && this.openLink(url),
          hover: (_event: MouseEvent, url: string) => void (this.link = url),
          leave: () => void (this.link = null),
        }));
        callback(links.length ? links : undefined);
      },
    });
  }

  openLink(url: string) {
    useOS.getState().openApp("firefox", { args: [url] });
  }

  /** Runs a command as if it had been typed ("Run as a Program"). */
  launch(command: string) {
    this.redraw(command);
    this.submit();
  }

  dispose() {
    this.closed = true;
    this.program?.stop?.();
    this.term.dispose();
  }

  private prompt() {
    this.pending = [];
    this.line = "";
    this.cursor = 0;
    this.historyIndex = -1;
    const path = displayPath(this.cwd);
    this.promptLength = `ubuntu@${this.host}:${path}$ `.length;
    this.term.write(`\x1b[1;32mubuntu@${this.host}\x1b[0m:\x1b[1;34m${path}\x1b[0m$ `);
    this.hooks.onTitle(this.title);
  }

  /** Escape sequence moving the cursor between two offsets of the command line, across wrapped rows. */
  private move(from: number, to: number) {
    const cols = this.term.cols;
    const a = this.promptLength + from;
    const b = this.promptLength + to;
    const rows = Math.floor(b / cols) - Math.floor(a / cols);
    return `${rows > 0 ? `\x1b[${rows}B` : rows < 0 ? `\x1b[${-rows}A` : ""}\x1b[${(b % cols) + 1}G`;
  }

  /** Rewrites the editable part of the line and puts the cursor back where it belongs, wrapped rows included. */
  private redraw(line: string, cursor = line.length) {
    const end = this.promptLength + line.length;
    // Text ending exactly at the right edge leaves xterm's cursor waiting to wrap; push it onto the next row
    // so the row arithmetic in move() holds.
    const settle = line.length && end % this.term.cols === 0 ? " \x1b[1D" : "";
    this.term.write(`${this.move(this.cursor, 0)}\x1b[J${line}${settle}${this.move(line.length, cursor)}`);
    this.line = line;
    this.cursor = cursor;
  }

  /** Leaves the cursor after the command before output starts on the next line. */
  private toEnd() {
    return this.move(this.cursor, this.line.length);
  }

  private onData(data: string) {
    if (this.program) {
      for (const key of splitKeys(data, this.program.grouped)) this.program?.key(key);
      return;
    }
    // Pasted text with several lines runs them one by one, like typing them.
    if (data.length > 1 && /[\r\n]/.test(data)) {
      for (const part of data.replace(/\r\n?|\n/g, "\r").split(/(\r)/)) if (part) this.onData(part);
      return;
    }
    if (this.sudoCommand !== null) return this.onPassword(data);
    if (this.reverse && this.onReverseSearch(data)) return;
    const { line, cursor } = this;
    const wordStart = line.slice(0, cursor).search(/\S+\s*$/);
    const wordEnd = cursor + (/^\s*\S+/.exec(line.slice(cursor))?.[0].length ?? 0);
    const history = useOS.getState().termHistory;
    const keys: Record<string, () => void> = {
      "\r": () => this.submit(),
      "\x7f": () => cursor && this.redraw(line.slice(0, cursor - 1) + line.slice(cursor), cursor - 1),
      "\x1b[3~": () => this.redraw(line.slice(0, cursor) + line.slice(cursor + 1), cursor),
      "\x1b[D": () => cursor && this.redraw(line, cursor - 1),
      "\x1b[C": () => cursor < line.length && this.redraw(line, cursor + 1),
      "\x1b[H": () => this.redraw(line, 0),
      "\x01": () => this.redraw(line, 0),
      "\x1b[F": () => this.redraw(line, line.length),
      "\x05": () => this.redraw(line, line.length),
      "\x15": () => this.redraw(line.slice(cursor), 0),
      "\x0b": () => this.redraw(line.slice(0, cursor)),
      "\x17": () => wordStart >= 0 && this.redraw(line.slice(0, wordStart) + line.slice(cursor), wordStart),
      "\x1b[1;5D": () => this.redraw(line, Math.max(wordStart, 0)),
      "\x1b[1;5C": () => this.redraw(line, wordEnd),
      "\x1bb": () => this.redraw(line, Math.max(wordStart, 0)),
      "\x1bf": () => this.redraw(line, wordEnd),
      "\x12": () => this.searchHistory("", 0),
      "\x04": () => {
        if (line) return void this.redraw(line.slice(0, cursor) + line.slice(cursor + 1), cursor);
        if (this.pending.length) {
          this.term.write("\r\nbash: syntax error: unexpected end of file\r\n");
          return this.prompt();
        }
        this.term.write("exit\r\n");
        this.hooks.onExit();
      },
      "\x1b[A": () => this.browseHistory(history, 1),
      "\x1b[B": () => this.browseHistory(history, -1),
      "\t": () => this.tab(),
      "\x03": () => {
        this.term.write(`${this.toEnd()}^C\r\n`);
        this.prompt();
      },
      "\x0c": () => {
        this.term.clear();
        this.term.write("\x1b[H\x1b[2J");
        this.prompt();
        this.redraw(line, cursor);
      },
    };
    const handler = keys[data];
    if (handler) return void handler();
    const text = data.replace(/[\x00-\x1f\x7f]|\x1b\[[0-9;]*[A-Za-z~]/g, "");
    if (text) this.redraw(line.slice(0, cursor) + text + line.slice(cursor), cursor + text.length);
  }

  /** Newest history entry containing `query`, `skip` matches back. */
  private searchHistory(query: string, skip: number) {
    const matches = query
      ? useOS
          .getState()
          .termHistory.filter((entry) => entry.includes(query))
          .reverse()
      : [];
    const at = Math.min(skip, Math.max(matches.length - 1, 0));
    const start = this.move(this.cursor, 0) + "\r";
    const label = `(${query && !matches.length ? "failed " : ""}reverse-i-search)\`${query}': `;
    this.term.write(`${start}\x1b[J${label}`);
    this.reverse = { query, skip: at };
    this.promptLength = label.length;
    this.line = "";
    this.cursor = 0;
    this.redraw(matches[at] ?? "");
  }

  /** Keys while searching: text narrows, Ctrl+R goes further back, anything else takes the match and acts on it. */
  private onReverseSearch(data: string): boolean {
    const { query, skip } = this.reverse!;
    if (data === "\x12") this.searchHistory(query, skip + 1);
    else if (data === "\x7f") this.searchHistory(query.slice(0, -1), 0);
    else if (/^[^\x00-\x1f\x7f]+$/.test(data)) this.searchHistory(query + data, 0);
    else {
      const match = data === "\x03" || data === "\x07" ? "" : this.line;
      this.reverse = null;
      this.term.write(`${this.move(this.cursor, 0)}\r\x1b[J`);
      this.prompt();
      this.redraw(match);
      return data === "\x03" || data === "\x07" || data === "\x1b";
    }
    return true;
  }

  private browseHistory(history: string[], step: number) {
    const index = Math.min(Math.max(this.historyIndex + step, -1), history.length - 1);
    this.redraw(index === -1 ? "" : (history[history.length - 1 - index] ?? ""));
    this.historyIndex = index;
  }

  private tab() {
    if (this.cursor !== this.line.length) return;
    const result = complete(this.line, this.cwd, useOS.getState().fs);
    if (result.options.length > 1) {
      this.term.write(`\r\n${result.options.join("  ")}\r\n`);
      const kept = result.line;
      this.prompt();
      this.redraw(kept);
    } else this.redraw(result.line);
  }

  private onPassword(data: string) {
    if (data === "\x03") {
      this.sudoCommand = null;
      this.term.write("^C\r\n");
      return this.prompt();
    }
    if (data !== "\r") return;
    const command = this.sudoCommand!;
    this.sudoCommand = null;
    sudoUntil = Date.now() + SUDO_MS;
    this.term.write("\r\n");
    if (!useOS.getState().fs[SUDO_HINT_FILE]) useOS.getState().updateFs((fs) => write(fs, SUDO_HINT_FILE, ""));
    this.execute(command);
  }

  private submit() {
    const lines = [...this.pending, this.line];
    const typed = lines.length > 1 ? lines.join("\n") : this.line.trim();
    this.term.write(`${this.toEnd()}\r\n`);
    if (!typed.trim()) return this.prompt();
    // !! is the previous command; bash echoes what it stands for.
    const input = typed.replaceAll("!!", () => useOS.getState().termHistory.at(-1) ?? "!!");
    if (input !== typed) this.term.write(`${input}\r\n`);
    if (needsMore(input)) return this.continueOn(lines);
    const entry = lines.length > 1 ? onOneLine(lines) : input;
    for (const line of entry === null ? lines.filter((item) => item.trim()) : [entry])
      useOS.getState().pushHistory(line);
    if (/^sudo\s/.test(input) && Date.now() > sudoUntil) {
      this.sudoCommand = input;
      return void this.term.write("[sudo] password for ubuntu: ");
    }
    this.execute(input);
  }

  /** Asks for the next line of an unfinished command. */
  private continueOn(lines: string[]) {
    this.pending = lines;
    this.line = "";
    this.cursor = 0;
    this.historyIndex = -1;
    this.promptLength = 2;
    this.term.write("> ");
  }

  private execute(input: Parameters<typeof run>[0]) {
    const command = typeof input === "string" && /^sudo\s+(.+)/.exec(input)?.[1];
    if (command) log("sudo", `ubuntu : TTY=pts/0 ; PWD=${this.cwd} ; USER=root ; COMMAND=${command}`);
    if (!this.evaluate(input)) this.prompt();
  }

  private context(): ShellContext {
    const { fs, termHistory: history } = useOS.getState();
    return { fs, cwd: this.cwd, history, env: environment(this.term.cols), ...this.shell };
  }

  /** Runs a line, prints its output and applies its effects; returns true when no prompt should follow (yet). */
  private evaluate(input: Parameters<typeof run>[0]): boolean {
    const context = this.context();
    const result = run(input, context);
    if (result.fs !== context.fs) useOS.getState().updateFs(() => result.fs);
    this.cwd = result.cwd;
    const { vars, aliases, scope, code } = result;
    this.shell = { vars, aliases, scope, code };
    this.term.write(result.output.replace(/\n/g, "\r\n"));
    this.rest = result.rest;
    result.effects.forEach((effect) => this.apply(effect));
    return (
      this.program !== null || result.effects.some((effect) => effect.type === "exit" || effect.type === "program")
    );
  }

  /** Hands the terminal to a program; when it ends the waiting part of the command line runs, then the prompt. */
  private start(call: ProgramCall) {
    let ended = false;
    const { term } = this;
    const path = (file: string) => resolve(this.cwd, file);
    const host: ProgramHost = {
      get cols() {
        return term.cols;
      },
      get rows() {
        return term.rows;
      },
      write: (text) => {
        if (!this.closed) term.write(text.replace(/\r?\n/g, "\r\n"));
      },
      run: (command) => run(`bash -c ${quote(command)}`, this.context()).output,
      read: (file) => {
        const { fs } = useOS.getState();
        if (!fs[path(file)]) return null;
        const text = read(fs, path(file));
        if (isBlobRef(text)) throw new FsError("Binary file, not shown");
        return text;
      },
      save: (file, text) => {
        try {
          useOS.getState().updateFs((fs) => write(fs, path(file), text));
          return null;
        } catch (error) {
          if (!(error instanceof FsError)) throw error;
          return error.message;
        }
      },
      done: (code = 0, interrupted = false) => {
        ended = true;
        this.program = null;
        this.hooks.onBusy(false);
        this.shell.code = code;
        const { rest } = this;
        this.rest = [];
        // A program may end while it starts (a short text in the pager), before evaluate() has returned.
        queueMicrotask(() => {
          if (this.closed) return;
          // An interrupted line stops, but its functions and scripts still put the shell back as it was.
          const left = interrupted ? unwind(rest) : rest;
          if (left.length) this.execute(left);
          else this.prompt();
        });
      },
    };
    const program = this.create(call, host);
    this.program = ended ? null : program;
    if (!ended) this.hooks.onBusy(true);
  }

  private create(call: ProgramCall, host: ProgramHost): Program {
    switch (call.name) {
      case "nano":
        return nano(host, call.path, call.line, call.numbers);
      case "pager":
        if (call.short && wrapRows(call.text, host.cols).length < host.rows) {
          host.write(call.text);
          host.done();
          return { key: () => undefined };
        }
        return pager(host, call.text, call.label, { numbers: call.numbers });
      case "top":
        return top(host, call.seconds, call.sort);
      case "watch":
        return watch(host, call.seconds, call.command, call.plain);
      case "follow":
        return follow(host, call.command);
      case "ping":
        return ping(host, call.target, call.count, call.seconds);
      case "sleep":
        return sleep(host, call.ms);
      case "pause":
        return sleep(host, 0, this.shell.code);
      case "read":
        return readLine(host, call.prompt, call.hidden, (line) => {
          this.shell.vars = { ...this.shell.vars };
          assignLine(this.shell.vars, call.names, line);
        });
    }
  }

  private apply(effect: Effect) {
    const os = useOS.getState();
    switch (effect.type) {
      case "program":
        return this.start(effect.call);
      case "clear":
        return this.term.write("\x1b[H\x1b[2J\x1b[3J");
      case "exit":
        return this.hooks.onExit();
      case "snap":
        return effect.action === "install" ? os.installSnap(effect.id) : os.removeSnap(effect.id);
      case "setting":
        return os.setSetting(effect.key, effect.value as never);
      case "session":
        return effect.kind === "lock" ? os.setLocked(true) : endSession(effect.kind);
      case "kill": {
        const target = environment(0).processes!.find((item) => item.pid === effect.pid) as { windowId?: string };
        return target?.windowId && os.closeWindow(target.windowId);
      }
      case "open":
        if (effect.appId) os.openApp(effect.appId, { filePath: effect.path, args: effect.args });
        else if (effect.path) openPath(effect.path);
    }
  }
}
