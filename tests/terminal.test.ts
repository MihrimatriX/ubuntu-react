// The programs that take over a terminal, driven key by key with a fake terminal instead of xterm.
import { describe, expect, test } from "bun:test";
import { nano } from "../src/apps/terminal/nano";
import { pager, wrapRows } from "../src/apps/terminal/pager";
import { splitKeys, type Program, type ProgramHost } from "../src/apps/terminal/program";

/** A terminal that remembers the last screen (escape sequences removed) and the files that were written. */
function terminal(files: Record<string, string> = {}) {
  const state = { screen: "", done: false, files };
  const host: ProgramHost = {
    cols: 60,
    rows: 12,
    write: (text) => {
      state.screen = text.replace(/\x1b\[[?\d;]*[A-Za-z]/g, "");
    },
    run: () => "",
    read: (path) => files[path] ?? null,
    save: (path, text) => {
      if (path.includes("/")) return "No such file or directory";
      files[path] = text;
      return null;
    },
    done: () => void (state.done = true),
  };
  const type = (program: Program, ...keys: string[]) =>
    keys.forEach((data) => splitKeys(data, program.grouped).forEach((key) => program.key(key)));
  return { host, state, type };
}
const [CTRL, UP, DOWN, END] = [(letter: string) => String.fromCharCode(letter.charCodeAt(0) - 64), "\x1b[A", "\x1b[B", "\x1b[F"]; // prettier-ignore

describe("nano", () => {
  test("types, saves under a new name and exits", () => {
    const { host, state, type } = terminal();
    const program = nano(host, null);
    type(program, "first line\rsecond");
    expect(state.screen).toContain("Modified");
    type(program, CTRL("X"), "y", "todo.txt\r");
    expect(state).toMatchObject({ done: true, files: { "todo.txt": "first line\nsecond\n" } });
  });
  test("cut, paste, undo and redo work on whole lines", () => {
    const { host, state, type } = terminal({ a: "one\ntwo\nthree\n" });
    const program = nano(host, "a");
    expect(state.screen).toContain("[ Read 3 lines ]");
    type(program, CTRL("K"), CTRL("K"), DOWN, CTRL("U"), CTRL("O"), "\r");
    expect(state.files.a).toBe("three\none\ntwo\n");
    type(program, "\x1bu", "\x1bu", CTRL("O"), "\r");
    expect(state.files.a).toBe("two\nthree\n");
    type(program, "\x1be", CTRL("O"), "\r");
    expect(state.files.a).toBe("three\n");
  });
  test("searching wraps and replacing asks for each match", () => {
    const { host, state, type } = terminal({ a: "foo bar foo\nFoo\n" });
    const program = nano(host, "a");
    type(program, CTRL("W"), "foo\r", CTRL("C"));
    expect(state.screen).toContain("line 1/3 (33%), col 9/12");
    type(program, CTRL("W"), "nope\r");
    expect(state.screen).toContain('"nope" not found');
    type(program, "\x1b\\", "\x1c", "foo\r", "x\r", "y", "n", "y", CTRL("O"), "\r");
    expect(state.files.a).toBe("x bar foo\nx\n");
  });
  test("a word is one undo step; long lines scroll sideways", () => {
    const { host, state, type } = terminal({ a: "" });
    const program = nano(host, "a");
    type(program, "a", "b", "c", "\x1bu");
    expect(state.screen).toContain("Undid addition");
    expect(state.screen).not.toContain("abc");
    type(program, "x".repeat(70), "END");
    expect(state.screen).toContain("<xx");
    expect(state.screen).toContain("END");
  });
  test("a failed write keeps the editor open", () => {
    const { host, state, type } = terminal();
    const program = nano(host, null);
    type(program, "text", CTRL("X"), "y", "/no/where\r");
    expect(state.done).toBe(false);
    expect(state.screen).toContain("Error writing /no/where: No such file or directory");
    type(program, CTRL("X"), "n");
    expect(state).toMatchObject({ done: true, files: {} });
  });
});

describe("less", () => {
  const text = Array.from({ length: 40 }, (_, index) => `line ${index + 1}`).join("\n");
  test("moves by line, page and number, and stops at the end", () => {
    const { host, state, type } = terminal();
    const program = pager(host, text, "notes");
    expect(state.screen).toStartWith("line 1\n");
    type(program, " ", "\r", UP);
    expect(state.screen).toStartWith("line 12\n");
    type(program, "20g");
    expect(state.screen).toStartWith("line 20\n");
    type(program, END);
    expect(state.screen).toContain("line 40\n(END)");
    type(program, "q");
    expect(state.done).toBe(true);
  });
  test("searches forwards and backwards", () => {
    const { host, state, type } = terminal();
    const program = pager(host, text, "notes");
    type(program, "/2\r");
    expect(state.screen).toStartWith("line 2\n");
    type(program, "n");
    expect(state.screen).toStartWith("line 12\n");
    type(program, "N");
    expect(state.screen).toStartWith("line 2\n");
    type(program, "/nothing\r");
    expect(state.screen).toContain("Pattern not found");
  });
  test("help opens over the text and closes back to it", () => {
    const { host, state, type } = terminal();
    const program = pager(host, text, "notes");
    type(program, "h");
    expect(state.screen).toContain("SUMMARY OF LESS COMMANDS");
    type(program, "q");
    expect(state.done).toBe(false);
    expect(state.screen).toStartWith("line 1\n");
  });
  test("wraps long lines, keeping colors and tabs", () => {
    const rows = wrapRows("\x1b[1mabcdef\x1b[0m\n\tx", 4).map((row) => row.text);
    expect(rows[1]).toBe("\x1b[1mef\x1b[0m");
    expect(wrapRows("a\tb", 20)[0]!.text).toBe("a       b");
  });
});
