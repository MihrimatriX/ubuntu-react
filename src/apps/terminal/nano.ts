// GNU nano 7.2, the default $EDITOR on Ubuntu: title bar, edit area with nano's sideways scrolling, status bar and the
// two lines of shortcuts. Covers writing out, reading a file in, search and replace, cut/copy/paste of lines, undo and
// redo, going to a line, the cursor position and line numbers.
import { cells, CTRL_C, ENTER_SCREEN, inverse, LEAVE_SCREEN, type Program, type ProgramHost } from "./program";

const HELP: [string, string][] = [
  ["^G  (F1)", "Display this help text"],
  ["^X  (F2)", "Close the current buffer / Exit from nano"],
  ["^O  (F3)", "Write the current buffer (or the marked region) to disk"],
  ["^R  (Ins)", "Insert another file into current buffer"],
  ["^W  (F6)", "Search forward for a string"],
  ["^\\  (M-R)", "Replace a string"],
  ["^K  (F9)", "Cut current line and store it in cutbuffer"],
  ["^U  (F10)", "Paste the contents of cutbuffer at current cursor position"],
  ["^C  (F11)", "Report the position of the cursor"],
  ["^/  (M-G)", "Go to line and column number"],
  ["M-U", "Undo the last operation"],
  ["M-E", "Redo the last undone operation"],
  ["M-6", "Copy current line and store it in cutbuffer"],
  ["M-W", "Repeat the last search"],
  ["M-N", "Turn line numbers on or off"],
  ["^A  (Home)", "Go to beginning of current line"],
  ["^E  (End)", "Go to end of current line"],
  ["^Y  (PgUp)", "Go one screenful up"],
  ["^V  (PgDn)", "Go one screenful down"],
  ["M-\\", "Go to the first line of the file"],
  ["M-/", "Go to the last line of the file"],
];
type Hint = [key: string, label: string];
const MAIN: Hint[][] = [
  [["^G", "Help"], ["^O", "Write Out"], ["^W", "Where Is"], ["^K", "Cut"], ["^C", "Location"], ["M-U", "Undo"]], // prettier-ignore
  [["^X", "Exit"], ["^R", "Read File"], ["^\\", "Replace"], ["^U", "Paste"], ["^/", "Go To Line"], ["M-E", "Redo"]], // prettier-ignore
];
const CANCEL: Hint[][] = [[["^C", "Cancel"]], []];
const YES_NO: Hint[][] = [[[" Y", "Yes"]], [[" N", "No"], ["^C", "Cancel"]]]; // prettier-ignore
const YES_NO_ALL: Hint[][] = [[[" Y", "Yes"], [" A", "All"]], [[" N", "No"], ["^C", "Cancel"]]]; // prettier-ignore

type Prompt = {
  label: string;
  hints: Hint[][];
  /** Text prompts have a value; single-key questions only answer. */
  value?: string;
  enter?: (value: string) => void;
  answer?: (key: string) => void;
};
type State = { lines: string[]; x: number; y: number };
type Step = State & { label: string; modified: boolean };

const FKEYS: Record<string, string> = {
  "\x1bOP": "\x07",
  "\x1bOQ": "\x18",
  "\x1bOR": "\x0f",
  "\x1b[2~": "\x12",
  "\x1b[17~": "\x17",
  "\x1b[20~": "\x0b",
  "\x1b[21~": "\x15",
  "\x1b[23~": "\x03",
  "\x1br": "\x1c",
  "\x1bg": "\x1f",
};
const UNDO_LIMIT = 300;

export function nano(host: ProgramHost, file: string | null, startLine = 1, showNumbers = false): Program {
  let path = file;
  let lines = [""];
  let [x, y, goal, top] = [0, 0, 0, 0];
  let modified = false;
  let numbers = showNumbers;
  let message = "";
  let prompt: Prompt | null = null;
  let query = "";
  let buffer: string[] = [];
  /** Consecutive ^K presses collect lines in one buffer. */
  let cutting = false;
  const undo: Step[] = [];
  let redo: Step[] = [];
  /** What the last edit was and where it ended, so typing a word is one undo step. */
  let run: { label: string; x: number; y: number } | null = null;
  let helpTop: number | null = null;

  const height = () => Math.max(1, host.rows - 4);
  const margin = () => (numbers ? String(lines.length).length + 1 : 0);
  const line = () => lines[y]!;
  /** The lines as nano counts them: the empty one after a final newline is not shown in numbers. */
  const counted = () => (lines.length > 1 && !lines.at(-1) ? lines.length - 1 : lines.length);
  const plural = (count: number) => `${count} line${count === 1 ? "" : "s"}`;

  // --- Columns: tabs and wide characters take more than one cell -------------------------------------------------
  const after = (text: string, at: number) => at + (text.codePointAt(at)! > 0xffff ? 2 : 1);
  const before = (text: string, at: number) => at - (at > 1 && text.codePointAt(at - 2)! > 0xffff ? 2 : 1);
  const width = (text: string) =>
    [...text].reduce((sum, char) => sum + (char === "\t" ? 8 - (sum % 8) : cells(char)), 0);
  const column = () => width(line().slice(0, x));
  function indexAt(text: string, wanted: number) {
    let index = 0;
    while (index < text.length && width(text.slice(0, after(text, index))) <= wanted) index = after(text, index);
    return index;
  }

  /** One row of the screen, scrolled sideways like nano does: `<` and `>` mark text beyond the edges. */
  function row(text: string, room: number, scroll: number): string {
    let shown = "";
    let at = 0;
    for (const char of text) {
      const size = char === "\t" ? 8 - (at % 8) : cells(char);
      if (at >= scroll && at + size <= scroll + room) shown += char === "\t" ? " ".repeat(size) : char;
      at += size;
    }
    const right = at > scroll + room;
    if (scroll) shown = `${inverse("<")}${shown.slice(1)}`;
    return right ? `${shown.slice(0, -1)}${inverse(">")}` : shown;
  }

  function hints(rows: Hint[][]) {
    const size = Math.max(Math.floor(host.cols / Math.max(rows[0]!.length, rows[1]!.length, 6)), 12);
    return rows.map((list) =>
      list
        .slice(0, Math.max(1, Math.floor(host.cols / size)))
        .map(
          ([key, label]) => `${inverse(key)} ${label}${" ".repeat(Math.max(1, size - key.length - label.length - 1))}`,
        )
        .join(""),
    );
  }

  function draw() {
    const { cols } = host;
    const name = path ?? "New Buffer";
    const left = "  GNU nano 7.2";
    const state = modified ? "Modified  " : "";
    const title = helpTop === null ? name : "Main nano help text";
    const gap = Math.max(2, Math.floor((cols - title.length) / 2) - left.length);
    const bar = `${left}${" ".repeat(gap)}${title}`.padEnd(cols - state.length).slice(0, cols - state.length) + state;
    const rows: string[] = [];
    let cursor = "";
    if (helpTop !== null) {
      const text = ["", " Shortcuts are written as follows: ^ is the Ctrl key, M- is the Alt key.", ""].concat(
        HELP.map(([key, label]) => ` ${key.padEnd(14)}${label}`),
      );
      helpTop = Math.min(Math.max(helpTop, 0), Math.max(0, text.length - height()));
      for (let index = 0; index < height(); index++) rows.push((text[helpTop + index] ?? "").slice(0, cols));
    } else {
      if (y < top || y >= top + height()) top = Math.max(0, y - Math.floor(height() / 2));
      const room = cols - margin();
      const at = column();
      const scroll = at + 2 < room || room <= 8 ? 0 : at - 6 - ((at - 6) % (room - 8));
      for (let index = 0; index < height(); index++) {
        const text = lines[top + index];
        const label =
          numbers && text !== undefined ? inverse(String(top + index + 1).padStart(margin() - 1)) + " " : "";
        rows.push(text === undefined ? "" : label + row(text, room, top + index === y ? scroll : 0));
      }
      cursor = `\x1b[${y - top + 2};${margin() + at - scroll + 1}H\x1b[?25h`;
    }
    let status = "";
    if (prompt) {
      const text = `${prompt.label}${prompt.value === undefined ? "" : `: ${prompt.value}`}`;
      status = inverse(text.slice(-(cols - 1)).padEnd(cols));
      cursor = `\x1b[${host.rows - 2};${Math.min(text.length, cols - 1) + 1}H\x1b[?25h`;
    } else if (message) {
      const text = `[ ${message} ]`.slice(0, cols);
      status = `${" ".repeat(Math.max(0, Math.floor((cols - text.length) / 2)))}${inverse(text)}`;
    }
    const keys = hints(helpTop !== null ? [[["^X", "Close"], ["^Y", "Prev Page"]], [["^V", "Next Page"]]] : (prompt?.hints ?? MAIN)); // prettier-ignore
    host.write(
      `\x1b[?25l\x1b[H${[inverse(bar), ...rows, status, ...keys].map((text) => `${text}\x1b[K`).join("\n")}${cursor}`,
    );
  }

  // --- Editing -----------------------------------------------------------------------------------------------------
  /** Remembers the text before an edit; edits of the same kind that continue each other share one step. */
  function record(label: string, joinable = false) {
    if (!(joinable && run?.label === label && run.x === x && run.y === y)) {
      undo.push({ lines, x, y, label, modified });
      if (undo.length > UNDO_LIMIT) undo.shift();
    }
    redo = [];
    modified = true;
    lines = [...lines];
  }
  const settle = (label: string) => {
    run = { label, x, y };
    goal = column();
  };

  function insert(text: string, label = "addition") {
    record(label, label === "addition");
    const parts = text.split("\n");
    const [head, tail] = [line().slice(0, x), line().slice(x)];
    const last = parts.length - 1;
    const added = parts.map((part, index) => `${index ? "" : head}${part}${index === last ? tail : ""}`);
    lines.splice(y, 1, ...added);
    x = (last ? 0 : head.length) + parts[last]!.length;
    y += last;
    settle(label);
  }

  function erase(forward: boolean) {
    if (forward && x === line().length && y === lines.length - 1) return;
    if (!forward && !x && !y) return;
    record("deletion", true);
    if (!forward && !x) {
      x = lines[y - 1]!.length;
      lines.splice(y - 1, 2, lines[y - 1]! + line());
      y--;
    } else if (forward && x === line().length) lines.splice(y, 2, line() + lines[y + 1]!);
    else {
      const [from, to] = forward ? [x, after(line(), x)] : [before(line(), x), x];
      lines[y] = line().slice(0, from) + line().slice(to);
      x = from;
    }
    settle("deletion");
  }

  function cut(copy: boolean) {
    if (y === lines.length - 1 && !line()) return;
    if (!cutting) buffer = [];
    buffer.push(line());
    if (copy) {
      if (y < lines.length - 1) y++;
    } else {
      record("cut");
      if (y === lines.length - 1) lines[y] = "";
      else lines.splice(y, 1);
    }
    x = goal = 0;
    run = null;
    cutting = true;
  }

  function travel(from: Step[], to: Step[], verb: string) {
    const step = from.pop();
    if (!step) return void (message = `Nothing to ${verb}`);
    to.push({ lines, x, y, label: step.label, modified });
    ({ lines, x, y, modified } = step);
    goal = column();
    run = null;
    message = `${verb === "undo" ? "Undid" : "Redid"} ${step.label}`;
  }

  // --- Files -------------------------------------------------------------------------------------------------------
  const split = (text: string) => text.replace(/\r\n/g, "\n").split("\n");
  function open(target: string) {
    try {
      const text = host.read(target);
      if (text === null) return void (message = "New File");
      lines = split(text);
      message = `Read ${plural(text ? counted() : 0)}`;
    } catch (error) {
      path = null;
      message = `${target}: ${(error as Error).message}`;
    }
  }

  function write(target: string): boolean {
    if (!target) return false;
    if (lines.at(-1)) lines = [...lines, ""];
    const error = host.save(target, lines.join("\n"));
    if (error) {
      message = `Error writing ${target}: ${error}`;
      return false;
    }
    path = target;
    modified = false;
    message = `Wrote ${plural(lines.length === 1 ? 0 : counted())}`;
    return true;
  }

  const ask = (label: string, value: string, enter: (value: string) => void) =>
    void (prompt = { label, value, enter, hints: CANCEL });
  const writeOut = (then?: () => void) =>
    ask("File Name to Write", path ?? "", (value) => {
      if (write(value)) then?.();
    });

  let closed = false;
  function quit() {
    closed = true;
    host.write(LEAVE_SCREEN);
    host.done();
  }
  function exit() {
    if (!modified) return quit();
    prompt = {
      label: "Save modified buffer? ",
      hints: YES_NO,
      answer: (key) => (key === "y" ? writeOut(quit) : key === "n" ? quit() : undefined),
    };
  }

  // --- Searching ---------------------------------------------------------------------------------------------------
  /** Moves to the next match after the cursor, wrapping around the end of the file. */
  function find(announce = true): boolean {
    const needle = query.toLowerCase();
    for (let step = 0; step <= lines.length; step++) {
      const at = (y + step) % lines.length;
      const index = lines[at]!.toLowerCase().indexOf(needle, step ? 0 : x + 1);
      if (index < 0 || (step === lines.length && index > x)) continue;
      if (announce) message = at < y || step === lines.length ? "Search Wrapped" : "";
      if (announce && at === y && index === x) message = "This is the only occurrence";
      [x, y] = [index, at];
      goal = column();
      return true;
    }
    if (announce) message = `"${query}" not found`;
    return false;
  }
  const askQuery = (label: string, then: () => void) =>
    ask(`${label}${query ? ` [${query}]` : ""}`, "", (value) => {
      if (value) query = value;
      if (query) then();
      else message = "Cancelled";
    });

  function replace(value: string) {
    let count = 0;
    let all = false;
    const total = lines.reduce((sum, text) => sum + text.toLowerCase().split(query.toLowerCase()).length - 1, 0);
    const finish = () => void (message = `Replaced ${count} occurrence${count === 1 ? "" : "s"}`);
    let left = total;
    const swap = () => {
      if (!count) record("replacement");
      else lines = [...lines];
      lines[y] = line().slice(0, x) + value + line().slice(x + query.length);
      count++;
      // The next search starts right after the replacement.
      x += value.length - 1;
    };
    const next = () => {
      while (left > 0 && find(false)) {
        left--;
        if (!all) {
          prompt = {
            label: "Replace this instance?",
            hints: YES_NO_ALL,
            answer(key) {
              if (key === "a") all = true;
              if (key === "y" || key === "a") swap();
              next();
            },
          };
          return;
        }
        swap();
      }
      if (x < 0) x = 0;
      run = null;
      finish();
    };
    if (!total) return void (message = `"${query}" not found`);
    // Start at the cursor itself, so a match under it counts.
    x--;
    next();
  }

  function location() {
    const chars = lines.slice(0, y).reduce((sum, text) => sum + text.length + 1, 0) + x;
    const total = lines.join("\n").length;
    const percent = (part: number, whole: number) => `${Math.round((part / Math.max(1, whole)) * 100)}%`;
    const [col, cols] = [column() + 1, width(line()) + 1];
    message = `line ${y + 1}/${lines.length} (${percent(y + 1, lines.length)}), col ${col}/${cols} (${percent(col, cols)}), char ${chars}/${total} (${percent(chars, total)})`;
  }

  const goTo = (target: number, col = 1) => {
    y = Math.min(Math.max(target < 0 ? lines.length + target : target - 1, 0), lines.length - 1);
    x = indexAt(line(), Math.max(col - 1, 0));
    goal = column();
  };

  // --- Keys --------------------------------------------------------------------------------------------------------
  const vertical = (step: number) => {
    y = Math.min(Math.max(y + step, 0), lines.length - 1);
    x = indexAt(line(), goal);
  };
  const horizontal = (to: () => void) => () => {
    to();
    goal = column();
  };
  const left = horizontal(() => {
    if (x) x = before(line(), x);
    else if (y) x = lines[--y]!.length;
  });
  const right = horizontal(() => {
    if (x < line().length) x = after(line(), x);
    else if (y < lines.length - 1) [x, y] = [0, y + 1];
  });
  const start = horizontal(() => (x = 0));
  const end = horizontal(() => (x = line().length));
  const word = (forward: boolean) =>
    horizontal(() => {
      if (forward) {
        const next = /^\S*\s*/.exec(line().slice(x))![0].length;
        if (x + next >= line().length && y < lines.length - 1) [x, y] = [0, y + 1];
        else x += next;
      } else if (!x && y) x = lines[--y]!.length;
      else
        x = Math.max(
          line()
            .slice(0, x)
            .search(/\S+\s*$/),
          0,
        );
    });
  const page = (step: number) => () => {
    top = Math.max(0, Math.min(top + step * (height() - 2), Math.max(0, lines.length - 1)));
    vertical(step * (height() - 2));
  };

  const keys: Record<string, () => void> = {
    "\x07": () => (helpTop = 0),
    "\x18": exit,
    "\x0f": () => writeOut(),
    "\x13": () => (path ? void write(path) : writeOut()),
    "\x12": () =>
      ask("File to insert [from ./]", "", (value) => {
        try {
          const text = host.read(value);
          if (text === null) message = `File "${value}" not found`;
          else {
            insert(text, "insertion");
            message = `Inserted ${plural(split(text).length - (text.endsWith("\n") ? 1 : 0))}`;
          }
        } catch (error) {
          message = `${value}: ${(error as Error).message}`;
        }
      }),
    "\x17": () => askQuery("Search", () => void find()),
    "\x1bw": () => (query ? void find() : void (message = "No current search pattern")),
    "\x1c": () => askQuery("Search (to replace)", () => ask("Replace with", "", replace)),
    "\x0b": () => cut(false),
    "\x1b6": () => cut(true),
    "\x15": () => buffer.length && insert(`${buffer.join("\n")}\n`, "paste"),
    "\x03": location,
    "\x1f": () =>
      ask("Enter line number, column number", "", (value) => {
        const [target, col] = value.split(/[\s,.]+/).map(Number);
        if (!value || Number.isNaN(target)) message = "Invalid line or column number";
        else goTo(target || y + 1, col || 1);
      }),
    "\x1bu": () => travel(undo, redo, "undo"),
    "\x1be": () => travel(redo, undo, "redo"),
    "\x1bn": () => {
      numbers = !numbers;
      message = `Line numbering ${numbers ? "enabled" : "disabled"}`;
    },
    "\r": () => insert("\n", "line break"),
    "\t": () => insert("\t"),
    "\x7f": () => erase(false),
    "\x08": () => erase(false),
    "\x1b[3~": () => erase(true),
    "\x04": () => erase(true),
    "\x1b[A": () => vertical(-1),
    "\x10": () => vertical(-1),
    "\x1b[B": () => vertical(1),
    "\x0e": () => vertical(1),
    "\x1b[D": left,
    "\x02": left,
    "\x1b[C": right,
    "\x06": right,
    "\x1b[1;5D": word(false),
    "\x1b[1;5C": word(true),
    "\x1b[H": start,
    "\x01": start,
    "\x1b[F": end,
    "\x05": end,
    "\x1b[5~": page(-1),
    "\x19": page(-1),
    "\x1b[6~": page(1),
    "\x16": page(1),
    "\x1b\\": () => goTo(1),
    "\x1b[1;5H": () => goTo(1),
    "\x1b/": () => goTo(lines.length, Infinity),
    "\x1b[1;5F": () => goTo(lines.length, Infinity),
  };

  function promptKey(key: string) {
    const current = prompt!;
    if (key === CTRL_C) {
      prompt = null;
      message = "Cancelled";
    } else if (current.answer) {
      if (!/^[yna]$/i.test(key)) return;
      prompt = null;
      current.answer(key.toLowerCase());
    } else if (key === "\r") {
      prompt = null;
      current.enter!(current.value!);
    } else if (key === "\x7f") current.value = [...current.value!].slice(0, -1).join("");
    else if (key === "\x15") current.value = "";
    else if (!/^[\x00-\x1f\x1b]/.test(key)) current.value += key;
  }

  host.write(ENTER_SCREEN);
  if (path !== null) open(path);
  if (startLine !== 1) goTo(startLine);
  draw();
  return {
    grouped: true,
    key(raw) {
      const key = FKEYS[raw] ?? raw;
      message = "";
      if (helpTop !== null) {
        const step = { "\x19": -1, "\x1b[5~": -1, "\x16": 1, "\x1b[6~": 1, " ": 1 }[key];
        if (step) helpTop += step * height();
        else if (key === "\x1b[A" || key === "\x1b[B") helpTop += key === "\x1b[A" ? -1 : 1;
        else if (/^[\x18\x07\x03q]$/.test(key)) helpTop = null;
      } else if (prompt) promptKey(key);
      else {
        if (key !== "\x0b" && key !== "\x1b6") cutting = false;
        if (keys[key]) keys[key]();
        else if (!/^[\x00-\x1f\x1b]/.test(key)) insert(key);
      }
      if (!closed) draw();
    },
    resize: draw,
  };
}
