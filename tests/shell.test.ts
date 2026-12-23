import { describe, expect, test } from "bun:test";
import { HOME, read } from "../src/os/fs";
import { seedFs } from "../src/os/seed";
import { defaultSettings } from "../src/os/settings";
import { applyCompletion, complete, run, type ShellContext } from "../src/lib/shell";
import { parse, tokenize } from "../src/lib/syntax";

const env = { user: "ubuntu", host: "ubuntu", startedAt: Date.now(), resolution: "1920x1080", cores: 8, windows: 1 };
const snaps = [
  { id: "mines", name: "gnome-mines", version: "40.1", developer: "The GNOME Project", summary: "Clear mines" },
  { id: "sudoku", name: "gnome-sudoku", version: "46.0", developer: "The GNOME Project", summary: "Number puzzle" },
];
const processes = [
  { pid: 1, user: "root", cpu: 0, memory: 12, name: "systemd", command: "/sbin/init splash" },
  { pid: 3456, user: "ubuntu", cpu: 2, memory: 90, name: "gnome-calculator", command: "/usr/bin/gnome-calculator" },
];
const fresh = (): ShellContext => ({
  fs: seedFs(),
  cwd: HOME,
  history: [],
  env: { ...env, snaps, processes, installed: ["mines"], settings: defaultSettings() },
});

/** Runs several command lines in sequence, threading the shell's state through like a terminal session. */
function session(...lines: string[]) {
  let ctx = fresh();
  let last = run("", ctx);
  for (const line of lines) {
    last = run(line, ctx);
    ctx = { ...ctx, ...last };
  }
  return last;
}

describe("tokenize/parse", () => {
  test("words keep their quotes, operators split them", () => {
    expect(tokenize(`echo "a b" 'c|d' e\\ f>>x&&ls|wc # note`)).toEqual([
      { word: "echo" },
      { word: '"a b"' },
      { word: "'c|d'" },
      { word: "e\\ f" },
      { op: ">>" },
      { word: "x" },
      { op: "&&" },
      { word: "ls" },
      { op: "|" },
      { word: "wc" },
    ]);
    expect(session(`echo "a b" 'c|d' e\\ f "" g`).output).toBe("a b c|d e f  g\n");
  });
  test("syntax errors", () => {
    expect(run(`echo "open`, fresh()).output).toContain("unexpected EOF");
    expect(run("| ls", fresh()).output).toContain("syntax error near unexpected token `|'");
    expect(run("echo hi >", fresh()).output).toContain("`newline'");
    expect(run("ls &&", fresh()).output).toContain("`newline'");
    expect(run("echo $(ls", fresh()).output).toContain("unexpected EOF");
    expect(parse(tokenize("a | b && c"))).toHaveLength(2);
  });
});

describe("file commands", () => {
  test("the e2e scenario: mkdir && cd && echo > file", () => {
    const result = session("mkdir test && cd test && echo hi > a.txt");
    expect(result.cwd).toBe(`${HOME}/test`);
    expect(read(result.fs, `${HOME}/test/a.txt`)).toBe("hi\n");
    expect(session("mkdir test && cd test && echo hi > a.txt", "cat a.txt").output).toBe("hi\n");
  });
  test(">> appends, pipes feed stdin", () => {
    expect(session("echo one > f", "echo two >> f", "cat f").output).toBe("one\ntwo\n");
    expect(session("cat README.txt | grep -n Terminal | wc -l").output).toBe("2\n");
    expect(session("ls Documents | head -n 1").output).toBe("hello.py\n");
  });
  test("ls flags and errors", () => {
    expect(session("ls -a").output).toContain(".local");
    expect(session("ls").output).not.toContain(".local");
    expect(session("ls -l Documents").output).toMatch(/^total 8\n-rw-r--r-- 1 ubuntu ubuntu/);
    expect(session("ls -d Documents Music | cat").output).toBe("Documents\nMusic\n");
    const missing = session("ls nope");
    expect(missing.output).toBe("ls: cannot access 'nope': No such file or directory\n");
    expect(missing.code).toBe(2);
  });
  test("cd, pwd, rm -r, mv, cp -r", () => {
    expect(session("cd Documents", "pwd").output).toBe(`${HOME}/Documents\n`);
    expect(session("cd /nope").output).toBe("bash: cd: /nope: No such file or directory\n");
    expect(session("rm Documents").output).toBe("rm: cannot remove 'Documents': Is a directory\n");
    expect(session("rm -r Documents", "ls Documents").code).toBe(2);
    expect(session("mv README.txt r.txt", "cat r.txt").output).toContain("Welcome");
    expect(session("cp -r Documents D2", "ls D2").output).toBe("hello.py  notes.md\n");
  });
  test("&& stops at the first failure", () => {
    const result = session("cat nope && echo never");
    expect(result.output).toBe("cat: nope: No such file or directory\n");
    expect(result.code).toBe(1);
  });
  test("tree, touch, head/tail, wc", () => {
    expect(session("tree Documents").output).toContain("└── notes.md\n\n0 directories, 2 files");
    expect(read(session("touch new.txt").fs, `${HOME}/new.txt`)).toBe("");
    expect(session("tail -n 1 Documents/notes.md").output).toBe(
      "- [ ] Change the wallpaper (right-click the desktop)\n",
    );
    expect(session("echo a b c | wc -w").output).toBe("3\n");
  });
});

describe("system commands", () => {
  test("unknown commands, sudo, info", () => {
    const missing = session("foo");
    expect(missing.output).toBe("foo: command not found\n");
    expect(missing.code).toBe(127);
    expect(session("sudo whoami").output).toBe("root\n");
    expect(session("uname -a").output).toContain("GNU/Linux");
    expect(session("neofetch").output).toContain("Ubuntu 24.04");
    expect(session("grep -i WELCOME README.txt").output).toContain("Welcome");
  });
  test("launchers return effects instead of acting", () => {
    expect(session("gedit notes.txt").effects).toEqual([
      { type: "open", appId: "text-editor", path: `${HOME}/notes.txt` },
    ]);
    expect(session("gedit notes.txt").fs[`${HOME}/notes.txt`]).toBeDefined();
    expect(session("xdg-open Pictures").effects).toEqual([
      { type: "open", appId: undefined, path: `${HOME}/Pictures` },
    ]);
    expect(session("firefox example.com").effects).toEqual([{ type: "open", appId: "firefox", args: ["example.com"] }]);
    expect(session("clear").effects).toEqual([{ type: "clear" }]);
  });
});

describe("expansion", () => {
  const out = (...lines: string[]) => session(...lines).output;
  test("variables, defaults, $? and assignments", () => {
    expect(out("name=World; echo Hello $name \"${name}s\" '$name'")).toBe("Hello World Worlds $name\n");
    expect(out("echo ${nothing:-fallback} ${#HOME} $USER")).toBe("fallback 12 ubuntu\n");
    expect(out("false", "echo $?")).toBe("1\n");
    expect(out("export A=1", "A=2", "echo $A", "unset A", "echo [$A]")).toBe("[]\n");
  });
  test("unquoted values split into words, quoted ones do not", () => {
    expect(out("x='a  b'; echo $x; echo \"$x\"")).toBe("a b\na  b\n");
  });
  test("command substitution and arithmetic", () => {
    expect(out("echo $(ls Documents | wc -l) files")).toBe("2 files\n");
    expect(out("n=4; echo $((n * (2 + 3) % 7)) $((2 ** 10)) $((7 / 2)) $((3 > 2))")).toBe("6 1024 3 1\n");
    expect(out("echo before; echo $((1 / 0)); echo after")).toBe("before\nbash: division by 0\n");
    expect(session("echo $(cd Documents; pwd)", "pwd").output).toBe(`${HOME}\n`);
  });
  test("globs match the file system and stay as typed without a match", () => {
    expect(out("echo Documents/*.md D*")).toBe("Documents/notes.md Desktop Documents Downloads\n");
    expect(out("echo */hello.??")).toBe("Documents/hello.py\n");
    expect(out("echo *.nothing '*' [xyz]*")).toBe("*.nothing * [xyz]*\n");
    expect(out("echo ~ ~/Music")).toBe(`${HOME} ${HOME}/Music\n`);
  });
  test("braces", () => {
    expect(out("mkdir -p a/{b,c}; ls a; echo {1..4} x{y,z}")).toMatch(/b.*c.*\n1 2 3 4 xy xz\n/);
  });
});

describe("operators and redirects", () => {
  const out = (...lines: string[]) => session(...lines).output;
  test("; || && and &", () => {
    expect(out("false || echo a; true || echo b; false && echo c; echo d")).toBe("a\nd\n");
    expect(out("gnome-calculator &")).toMatch(/^\[1\] \d+\n$/);
  });
  test("<, 2>, 2>&1, &> and /dev/null", () => {
    expect(out("wc -l < Documents/notes.md")).toMatch(/^\d+\n$/);
    expect(out("ls nope 2>/dev/null")).toBe("");
    expect(out("ls nope 2> errors", "cat errors")).toContain("cannot access 'nope'");
    expect(out("ls nope 2>&1 | wc -l")).toBe("1\n");
    expect(out("ls nope &> all; cat all | wc -l")).toBe("1\n");
    expect(out("cat < missing")).toBe("bash: missing: No such file or directory\n");
  });
  test("aliases and ~/.bashrc", () => {
    expect(out("ll Documents")).toMatch(/^total 16\n.*\.\S*\/\n/); // -a counts "." and ".." too
    expect(out("echo \"alias hi='echo hello'\" >> .bashrc; source .bashrc", "hi there")).toBe("hello there\n");
    expect(out("alias ls='ls -1'", "ls Documents | cat")).toBe("hello.py\nnotes.md\n");
  });
  test("scripts get arguments and comments are ignored", () => {
    expect(out("printf '# demo\\necho $1-$2\\n\\nls nope || echo handled\\n' > s.sh; bash s.sh a b 2>/dev/null")).toBe(
      "a-b\nhandled\n",
    );
    expect(out("touch s.sh; ./s.sh")).toBe("bash: ./s.sh: Permission denied\n");
    expect(out("echo 'bash loop.sh' > loop.sh; bash loop.sh")).toContain("maximum nesting level exceeded");
  });
});

describe("text tools", () => {
  const out = (...lines: string[]) => session(...lines).output;
  test("grep options and regular expressions", () => {
    expect(out("printf 'one\\ntwo\\nthree\\n' > f; grep -c '^t' f")).toBe("2\n");
    expect(out("printf 'a1\\nb22\\n' | grep -oE '[0-9]+'")).toContain("22");
    expect(out("grep -rl Notes Documents | cat")).toBe("Documents/notes.md\n");
    expect(out("echo 'a+b' | grep -c 'a+b'")).toBe("1\n");
    expect(session("echo x | grep -E '('").code).toBe(2);
  });
  test("sort, uniq, cut, tr, sed, awk, seq", () => {
    expect(out("printf 'b\\na\\nb\\n' | sort | uniq -c | sort -rn | head -1")).toBe("      2 b\n");
    expect(out("echo a:b:c | cut -d: -f1,3")).toBe("a:c\n");
    expect(out("echo hello | tr a-z A-Z | tr -d L")).toBe("HEO\n");
    expect(out("echo 'cat cat' | sed 's/cat/[&]/g; s/\\[//'")).toBe("cat] [cat]\n");
    expect(out("seq 5 | sed -n '2,3p'")).toBe("2\n3\n");
    expect(out("seq 3 > n; sed -i 's/2/two/' n; cat n")).toBe("1\ntwo\n3\n");
    expect(out("echo 'x y z' | awk '{print $3, $1, NF}'")).toBe("z x 3\n");
    expect(out("seq 2 2 6 | tac")).toBe("6\n4\n2\n");
  });
  test("xargs, tee and diff", () => {
    expect(out("echo a b | xargs -n 1 echo -")).toBe("- a\n- b\n");
    expect(out("echo root | sudo tee t > /dev/null; cat t")).toBe("root\n");
    expect(out("seq 3 > a; printf '1\\n3\\n4\\n' > b; diff a b | cat")).toBe("2d1\n< 2\n3a3\n> 4\n");
  });
  test("find, du, stat and file", () => {
    expect(out("find . -name '*.py'")).toBe("./Documents/hello.py\n");
    expect(out("find Documents -type f | wc -l")).toBe("2\n");
    expect(out("du -sh Documents")).toMatch(/^[\d.]+K\tDocuments\n$/);
    expect(out("file Documents Documents/hello.py")).toContain("Python script");
  });
});

describe("machine", () => {
  test("snap installs and removes optional apps through effects", () => {
    const install = session("snap install gnome-sudoku && snap list | grep -c sudoku");
    expect(install.effects).toEqual([{ type: "snap", action: "install", id: "sudoku" }]);
    expect(install.output).toContain("gnome-sudoku 46.0 from The GNOME Project");
    expect(install.output).toEndWith("1\n");
    expect(session("snap remove mines").effects).toEqual([{ type: "snap", action: "remove", id: "mines" }]);
    expect(session("snap install nope").output).toBe('error: snap "nope" not found\n');
    expect(session("gnome-sudoku").output).toContain("sudo snap install gnome-sudoku");
  });
  test("apt needs root", () => {
    expect(session("apt install gnome-sudoku").output).toContain("are you root?");
    expect(session("sudo apt install gnome-sudoku").effects).toHaveLength(1);
    expect(session("sudo apt install nope").output).toContain("E: Unable to locate package nope");
    expect(session("sudo apt update").output).toContain("All packages are up to date.");
  });
  test("ps and kill see the windows, daemons are protected", () => {
    expect(session("ps aux | grep calculator | wc -l").output).toBe("1\n");
    expect(session("kill 3456").effects).toEqual([{ type: "kill", pid: 3456 }]);
    expect(session("kill 1").output).toContain("Operation not permitted");
    expect(session("killall gnome-calculator").effects).toEqual([{ type: "kill", pid: 3456 }]);
  });
  test("gsettings changes the desktop", () => {
    expect(session("gsettings set org.gnome.desktop.interface color-scheme prefer-dark").effects).toEqual([
      { type: "setting", key: "theme", value: "dark" },
    ]);
    expect(session("gsettings get org.gnome.desktop.interface color-scheme").output).toBe("'default'\n");
    const dock = "org.gnome.shell.extensions.dash-to-dock";
    expect(session(`gsettings set ${dock} click-action 'focus-or-previews'`).effects).toEqual([
      { type: "setting", key: "dockClickAction", value: "focus-or-previews" },
    ]);
    expect(session(`gsettings get ${dock} dock-fixed`).output).toBe("true\n");
    expect(session(`gsettings set ${dock} dash-max-icon-size 900`).output).toContain("outside of the valid range");
    expect(session(`gsettings reset ${dock} dock-position`).effects).toEqual([
      { type: "setting", key: "dockPosition", value: "left" },
    ]);
  });
  test("test, which, man, date and rm -rf /", () => {
    expect(session("[ -d Documents ] && [ 3 -gt 2 ] && echo yes").output).toBe("yes\n");
    expect(session("which ls cd").code).toBe(1);
    expect(session("man ls | cat").output).toContain("list directory contents");
    expect(session("man ls").effects).toMatchObject([{ call: { name: "pager", label: "Manual page ls(1)" } }]);
    expect(session("date +%Y").output).toBe(`${new Date().getFullYear()}\n`);
    expect(session("rm -rf /").output).toContain("dangerous");
  });
});

describe("programs that take over the terminal", () => {
  test("the rest of the line waits for them and sees their exit status", () => {
    const first = session("sleep 1.5 && echo after; echo $?");
    expect(first.effects).toEqual([{ type: "program", call: { name: "sleep", ms: 1500 } }]);
    expect(first.output).toBe("");
    expect(run(first.rest, { ...fresh(), code: 0 }).output).toBe("after\n0\n");
    expect(run(first.rest, { ...fresh(), code: 130 }).output).toBe("130\n");
  });
  test("in pipes, redirects, scripts and the background they do not", () => {
    for (const line of ["less Documents/notes.md | cat", "top -b | head -3", "bash -c 'sleep 5' | cat", "sleep 5 &"])
      expect(session(line).effects).toEqual([]);
    expect(session("watch -n 1 date | cat").output).toContain(String(new Date().getFullYear()));
    expect(session("ping -c 2 localhost | grep -c 'bytes from'").output).toBe("2\n");
  });
  test("chmod +x lets a script run by its path", () => {
    expect(session("echo 'echo hi $1' > a.sh", "./a.sh").output).toContain("Permission denied");
    expect(session("echo 'echo hi $1' > a.sh", "chmod +x a.sh", "./a.sh you").output).toBe("hi you\n");
    expect(session("echo 'echo hi' > a.sh", "chmod 755 a.sh", "echo 'echo yo' > a.sh", "ls -l a.sh").output).toMatch(/^-rwxr-xr-x/); // prettier-ignore
  });
});

describe("tab completion", () => {
  test("a single match completes fully (dirs get '/', files a space)", () => {
    expect(complete("neof", HOME, seedFs())).toEqual({ line: "neofetch ", options: [] });
    expect(complete("cd Doc", HOME, seedFs())).toEqual({ line: "cd Documents/", options: [] });
    expect(complete("cat Documents/no", HOME, seedFs())).toEqual({ line: "cat Documents/notes.md ", options: [] });
  });
  test("several matches extend to the common prefix and list the options", () => {
    expect(complete("cd D", HOME, seedFs())).toEqual({
      line: "cd D",
      options: ["Desktop/", "Documents/", "Downloads/"],
    });
    expect(applyCompletion("ls ", "M", ["Music/", "Music2/"])).toEqual({
      line: "ls Music",
      options: ["Music/", "Music2/"],
    });
  });
  test("cd offers folders only, spaces are escaped", () => {
    const { fs } = session("touch Downlist; mkdir 'My Files'");
    expect(complete("cd Down", HOME, fs).line).toBe("cd Downloads/");
    expect(complete("cd My", HOME, fs).line).toBe("cd My\\ Files/");
    expect(complete("ls; ech", HOME, fs).line).toBe("ls; echo ");
  });
  test("no match leaves the line alone", () => {
    expect(complete("cat zzz", HOME, seedFs())).toEqual({ line: "cat zzz", options: [] });
  });
});
