// One terminal tab: an xterm instance plus a readline-style line editor (cursor keys, persistent history,
// Tab completion, Ctrl+C/L/A/E/U, hidden sudo password prompt) that keeps the cursor right on commands that
// wrap past the right edge. Enter runs the pure shell against the store's VFS, commits the resulting fs and
// applies returned effects (open app, clear, exit). Profile preferences (scheme, font size, cursor) and
// GNOME Terminal's Find live here too.
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { displayPath } from "../../lib/commands";
import { complete, run, type Effect } from "../../lib/shell";
import { openPath } from "../../os/launch";
import { useOS } from "../../os/store";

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

export class TermSession {
  readonly term = new Terminal({
    fontFamily: '"Ubuntu Mono", monospace',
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

  constructor(
    host: HTMLElement,
    public cwd: string,
    private hooks: { onTitle: (title: string) => void; onExit: () => void },
    prefs?: TermPrefs,
  ) {
    if (prefs) this.applyPrefs(prefs);
    this.term.loadAddon(this.fit);
    this.term.open(host);
    this.useWebgl();
    this.term.onData((data) => this.onData(data));
    this.resize();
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

  /** GPU renderer draws every glyph into its cell (the DOM renderer drifts on some fonts); DOM stays as fallback. */
  private useWebgl() {
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => webgl.dispose());
      this.term.loadAddon(webgl);
    } catch {
      // No WebGL2 (e.g. happy-dom or old GPUs): keep the DOM renderer.
    }
  }

  resize() {
    if (this.term.element?.offsetWidth) this.fit.fit();
  }

  dispose() {
    this.term.dispose();
  }

  private prompt() {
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
    if (this.sudoCommand !== null) return this.onPassword(data);
    const { line, cursor } = this;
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
    this.execute(command);
  }

  private submit() {
    const input = this.line.trim();
    this.term.write(`${this.toEnd()}\r\n`);
    if (!input) return this.prompt();
    useOS.getState().pushHistory(input);
    if (/^sudo\s/.test(input) && Date.now() > sudoUntil) {
      this.sudoCommand = input;
      return void this.term.write("[sudo] password for ubuntu: ");
    }
    this.execute(input);
  }

  private execute(input: string) {
    const os = useOS.getState();
    const env = {
      user: "ubuntu",
      host: os.settings.deviceName,
      startedAt,
      resolution: `${innerWidth}x${innerHeight}`,
      cores: navigator.hardwareConcurrency || 4,
      windows: os.windows.length,
    };
    const result = run(input, { fs: os.fs, cwd: this.cwd, history: os.termHistory, env });
    if (result.fs !== os.fs) os.updateFs(() => result.fs);
    this.cwd = result.cwd;
    this.term.write(result.output.replace(/\n/g, "\r\n"));
    result.effects.forEach((effect) => this.apply(effect));
    if (!result.effects.some((effect) => effect.type === "exit")) this.prompt();
  }

  private apply(effect: Effect) {
    if (effect.type === "clear") this.term.write("\x1b[H\x1b[2J\x1b[3J");
    else if (effect.type === "exit") this.hooks.onExit();
    else if (effect.appId) useOS.getState().openApp(effect.appId, { filePath: effect.path, args: effect.args });
    else if (effect.path) openPath(effect.path);
  }
}
