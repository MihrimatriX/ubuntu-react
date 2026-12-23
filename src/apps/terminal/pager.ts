// less 590, the pager behind `less`, `more`, `man` and `journalctl`: scrolling by line, half page and page, going to a
// line, searching both ways with every match highlighted, line numbers and its help screen.
import { cells, CTRL_C, ENTER_SCREEN, inverse, LEAVE_SCREEN, type Program, type ProgramHost } from "./program";

const ANSI = /\x1b\[[0-9;]*m/g;
const HELP = `                   SUMMARY OF LESS COMMANDS

  h  H                 Display this help.
  q  :q  Q  :Q  ZZ     Exit.
 ---------------------------------------------------------------------------

                           MOVING

  e  ^E  j  ^N  CR     Forward  one line.
  y  ^Y  k  ^K  ^P     Backward one line.
  f  ^F  ^V  SPACE     Forward  one window.
  b  ^B  ESC-v         Backward one window.
  d  ^D                Forward  one half-window.
  u  ^U                Backward one half-window.
  g  <  HOME           Go to first line in file (or line N).
  G  >  END            Go to last line in file (or line N).
 ---------------------------------------------------------------------------

                          SEARCHING

  /pattern             Search forward for matching line.
  ?pattern             Search backward for matching line.
  n                    Repeat previous search.
  N                    Repeat previous search in reverse direction.
  -N                   Show or hide line numbers.
  =                    Show the position in the file.
`;

type Row = { text: string; line: number };

/** Lines cut to the screen width; colors carry over into the continuation rows. */
export function wrapRows(text: string, cols: number, numbers = false): Row[] {
  const rows: Row[] = [];
  const margin = numbers ? 8 : 0;
  text
    .replace(/\n$/, "")
    .split("\n")
    .forEach((line, index) => {
      let row = numbers ? `${String(index + 1).padStart(7)} ` : "";
      let [width, style] = [margin, ""];
      for (const [token] of line.matchAll(/\x1b\[[0-9;]*m|[\s\S]/gu)) {
        if (token.startsWith("\x1b[")) {
          style = token === "\x1b[0m" ? "" : token;
          row += token;
          continue;
        }
        const char = token === "\t" ? " ".repeat(8 - ((width - margin) % 8)) : token;
        const size = token === "\t" ? char.length : cells(token);
        if (width + size > cols) {
          rows.push({ text: `${row}\x1b[0m`, line: index });
          [row, width] = [`${" ".repeat(margin)}${style}`, margin];
        }
        row += char;
        width += size;
      }
      rows.push({ text: `${row}${style ? "\x1b[0m" : ""}`, line: index });
    });
  return rows;
}

type PagerOptions = { numbers?: boolean; /** Opened from another pager, which owns the screen. */ nested?: boolean };

export function pager(host: ProgramHost, text: string, label: string, options: PagerOptions = {}): Program {
  let numbers = !!options.numbers;
  let rows = wrapRows(text, host.cols, numbers);
  let top = 0;
  let started = false;
  let query: RegExp | null = null;
  let backwards = false;
  /** The command being typed on the bottom line ("/text", "?text", ":q", "-N"), and a count typed before a command. */
  let typing: string | null = null;
  let count = "";
  let message = "";
  let help: Program | null = null;

  const page = () => Math.max(1, host.rows - 1);
  const last = () => Math.max(0, rows.length - page());

  function status(): string {
    if (typing !== null) return typing;
    if (message) return inverse(message);
    const end = top >= last();
    if (label.startsWith("Manual page"))
      return inverse(
        ` ${label} line ${(rows[top]?.line ?? 0) + 1}${end ? "/END" : ""} (press h for help or q to quit)`,
      );
    if (label.startsWith("HELP")) return inverse(`${label}${end ? " END" : ""} -- Press q when done`);
    if (!started && label) return inverse(`${label}${end ? " (END)" : ""}`);
    return end ? inverse("(END)") : ":";
  }

  function draw() {
    const marked = (row: string) => {
      if (!query) return row;
      const plain = row.replace(ANSI, "");
      query.lastIndex = 0;
      return query.test(plain) ? plain.replace(query, (match) => (match ? inverse(match) : match)) : row;
    };
    const visible = Array.from({ length: page() }, (_, index) => {
      const row = rows[top + index];
      return `${row ? marked(row.text) : "~"}\x1b[K`;
    });
    host.write(`\x1b[?25l\x1b[H${visible.join("\n")}\n${status()}\x1b[K\x1b[?25h`);
  }

  const go = (to: number) => {
    top = Math.min(Math.max(to, 0), last());
    started = true;
    message = "";
  };

  function search(reverse: boolean) {
    if (!query) return void (message = "No previous regular expression  (press RETURN)");
    const step = reverse ? -1 : 1;
    for (let index = top + step; index >= 0 && index < rows.length; index += step) {
      query.lastIndex = 0;
      if (!query.test(rows[index]!.text.replace(ANSI, ""))) continue;
      go(index);
      return;
    }
    message = "Pattern not found  (press RETURN)";
  }

  /** Runs what was typed on the bottom line. */
  function command(line: string) {
    const pattern = line.slice(1);
    if (/^:[qQ]$/.test(line)) return quit();
    if (/^-N$/i.test(line)) {
      const at = rows[top]?.line ?? 0;
      numbers = !numbers;
      rows = wrapRows(text, host.cols, numbers);
      return go(rows.findIndex((row) => row.line === at));
    }
    if (!/^[/?]/.test(line)) return;
    backwards = line.startsWith("?");
    if (pattern) {
      try {
        query = new RegExp(pattern, pattern === pattern.toLowerCase() ? "gi" : "g");
      } catch {
        return void (message = "Invalid pattern  (press RETURN)");
      }
      // A match on the first screen counts too: searching starts just before the top line.
      if (!backwards && !started) top = -1;
    }
    search(backwards);
    if (top < 0) top = 0;
  }

  const quit = () => {
    if (!options.nested) host.write(LEAVE_SCREEN);
    host.done();
  };

  const line = (step: number) => () => go(top + step * Number(count || 1));
  const goTo = (fallback: number) => () => {
    const target = Number(count) - 1;
    go(
      count
        ? Math.max(
            rows.findIndex((row) => row.line >= target),
            0,
          )
        : fallback,
    );
  };
  const keys: Record<string, () => void> = {
    ...Object.fromEntries(["j", "e", "\r", "\n", "\x05", "\x0e", "\x1b[B", "\x1bOB"].map((key) => [key, line(1)])),
    ...Object.fromEntries(["k", "y", "\x19", "\x0b", "\x10", "\x1b[A", "\x1bOA"].map((key) => [key, line(-1)])),
    ...Object.fromEntries([" ", "f", "\x06", "\x16", "\x1b[6~"].map((key) => [key, () => go(top + page())])),
    ...Object.fromEntries(["b", "\x02", "\x1bv", "\x1b[5~"].map((key) => [key, () => go(top - page())])),
    ...Object.fromEntries(["d", "\x04"].map((key) => [key, () => go(top + Math.floor(page() / 2))])),
    ...Object.fromEntries(["u", "\x15"].map((key) => [key, () => go(top - Math.floor(page() / 2))])),
    ...Object.fromEntries(["g", "<", "\x1b[H", "\x1b[1~"].map((key) => [key, goTo(0)])),
    ...Object.fromEntries(["G", ">", "\x1b[F", "\x1b[4~"].map((key) => [key, goTo(rows.length)])),
    q: quit,
    Q: quit,
    n: () => search(backwards),
    N: () => search(!backwards),
    "=": () => {
      const bottom = rows[Math.min(top + page(), rows.length) - 1]?.line ?? 0;
      const total = (rows.at(-1)?.line ?? 0) + 1;
      message = `${label ? `${label} ` : ""}lines ${(rows[top]?.line ?? 0) + 1}-${bottom + 1}/${total} ${Math.round(((bottom + 1) / total) * 100)}%`;
    },
    h: () => openHelp(),
    H: () => openHelp(),
  };

  function openHelp() {
    if (label.startsWith("HELP")) return;
    const back = () => {
      help = null;
      draw();
    };
    help = pager(Object.assign(Object.create(host) as ProgramHost, { done: back }), HELP, "HELP", { nested: true });
  }

  if (!options.nested) host.write(ENTER_SCREEN);
  draw();
  return {
    key(key) {
      if (help) return help.key(key);
      if (typing !== null) {
        const typed: string = typing;
        if (key === "\r") {
          typing = null;
          command(typed);
          // Quitting has already handed the screen back.
          if (/^:[qQ]$/.test(typed)) return;
        } else if (key === "\x7f") typing = typed.length > 1 ? typed.slice(0, -1) : null;
        else if (key === CTRL_C || key === "\x1b") typing = null;
        else if (!/^[\x00-\x1f\x1b]/.test(key)) typing += key;
        if (typing === "-N" || typing === "-n") {
          typing = null;
          command("-N");
        }
        return draw();
      }
      if (/^\d$/.test(key)) return void (count += key);
      if (/^[/?:-]$/.test(key)) {
        typing = key;
        message = "";
        return draw();
      }
      if (message && key === "\r") message = "";
      else keys[key]?.();
      count = "";
      if (!/^[qQ]$/.test(key) && !help) draw();
    },
    resize() {
      const at = rows[top]?.line ?? 0;
      rows = wrapRows(text, host.cols, numbers);
      top = Math.min(
        Math.max(
          rows.findIndex((row) => row.line === at),
          0,
        ),
        last(),
      );
      if (help) help.resize?.();
      else draw();
    },
  };
}
