// Bash as a language: control structures, functions, scripts, here-documents and ${…} forms.
import { describe, expect, test } from "bun:test";
import { seedFs } from "../src/os/seed";
import { run, unwind, type ShellContext, type ShellResult } from "../src/lib/shell";
import { needsMore, onOneLine } from "../src/lib/syntax";

const env = { user: "ubuntu", host: "ubuntu", startedAt: Date.now(), resolution: "800x600", cores: 4, windows: 0 };
const fresh = (): ShellContext => ({ fs: seedFs(), cwd: "/home/ubuntu", history: [], env });
/** Runs lines one after the other in one shell and returns the last result. */
function session(...lines: string[]): ShellResult {
  let context = fresh();
  let result!: ShellResult;
  for (const line of lines) {
    result = run(line, context);
    context = { ...context, ...result };
  }
  return result;
}
const out = (...lines: string[]) => session(...lines).output;

describe("control structures", () => {
  test("if, elif and else", () => {
    const check = (n: number) => out(`n=${n}; if [ $n -gt 9 ]; then echo big; elif [[ $n == 5 ]]; then echo five; else echo small; fi`); // prettier-ignore
    expect([check(12), check(5), check(1)]).toEqual(["big\n", "five\n", "small\n"]);
    expect(out("if false; then echo no; fi; echo $?")).toBe("0\n");
    expect(out("if ! false && true; then echo yes; fi")).toBe("yes\n");
  });
  test("for over words, ranges, files and counters", () => {
    expect(out("for i in 1 2 'a b'; do echo \"<$i>\"; done")).toBe("<1>\n<2>\n<a b>\n");
    expect(out("for i in {3..1}; do echo -n $i; done; echo")).toBe("321\n");
    expect(out("touch b.txt a.txt; for f in [ab].txt; do echo ${f%.txt}; done")).toBe("a\nb\n");
    expect(out("for ((i = 0; i < 3; i++)); do echo -n $i,; done")).toBe("0,1,2,");
    expect(out("for i in; do echo $i; done; echo end")).toBe("end\n");
  });
  test("while, until, break and continue", () => {
    expect(out("n=3; while [ $n -gt 0 ]; do echo $n; n=$((n - 1)); done")).toBe("3\n2\n1\n");
    expect(out("n=0; until ((n >= 2)); do ((n++)); done; echo $n")).toBe("2\n");
    expect(out("for i in 1 2 3 4 5; do [ $i = 2 ] && continue; [ $i = 4 ] && break; echo $i; done; echo after")).toBe("1\n3\nafter\n"); // prettier-ignore
    expect(out("for a in 1 2; do for b in x y; do echo $a$b; continue 2; done; done")).toBe("1x\n2x\n");
    expect(out("for a in 1 2; do for b in x y; do echo $a$b; break 2; done; done; echo z")).toBe("1x\nz\n");
    expect(out("break")).toContain("only meaningful in a");
  });
  test("case", () => {
    const kind = (name: string) => out(`case ${name} in *.jpg|*.png) echo image;; [0-9]*) echo number;; "") echo none;; *) echo other; esac`); // prettier-ignore
    expect(["a.png", "42", "''", "x"].map(kind)).toEqual(["image\n", "number\n", "none\n", "other\n"]);
  });
  test("pipes and redirections around a loop", () => {
    expect(out("printf 'b 1\\na 2\\n' | while read name value; do echo $value-$name; done | sort")).toBe("1-b\n2-a\n");
    expect(out("for i in 1 2; do echo $i; done > list; cat list | wc -l")).toBe("2\n");
    expect(out("printf 'x\\ny\\n' > in; while read -r line; do echo [$line]; done < in")).toBe("[x]\n[y]\n");
    expect(out("n=0; echo 1 | while read x; do n=5; done; echo $n")).toBe("0\n");
    expect(out("(cd /tmp; A=1; pwd); pwd; echo -$A-")).toBe("/tmp\n/home/ubuntu\n--\n");
    expect(out("{ echo a; echo b >&2; } 2>/dev/null")).toBe("a\n");
    expect(out("ls nope > all 2>&1; wc -l < all")).toBe("1\n");
  });
});

describe("functions and scripts", () => {
  test("arguments, local variables and return", () => {
    expect(out('greet() { local who=$1; echo "hi $who ($#)"; return 3; }; who=me; greet you 2; echo $? $who')).toBe("hi you (2)\n3 me\n"); // prettier-ignore
    expect(out("f() { echo one; }", "function g { f; echo two; }", "g | tr a-z A-Z")).toBe("ONE\nTWO\n");
    expect(out("fact() { if (( $1 < 2 )); then echo 1; else echo $(( $1 * $(fact $(( $1 - 1 ))) )); fi; }; fact 5")).toBe("120\n"); // prettier-ignore
    expect(out("f() { f; }; f")).toContain("maximum nesting level exceeded");
    expect(out("f() { :; }; type f")).toContain("f is a function");
  });
  test("a script is a shell of its own; exit only ends the script", () => {
    const file = "cat > s.sh <<'EOF'\n#!/bin/bash\ncd /tmp\nX=changed\nll\nfor a in \"$@\"; do echo \"$0:$a\"; done\nexit 4\necho never\nEOF"; // prettier-ignore
    const result = session(file, "chmod +x s.sh", './s.sh "a b" c; echo $? $X; pwd');
    expect(result.output).toBe("ll: command not found\n./s.sh:a b\n./s.sh:c\n4\n/home/ubuntu\n");
    expect(result.effects).toEqual([]);
    expect(session("exit").effects).toEqual([{ type: "exit" }]);
    expect(out("echo 'shift; echo $1; set -- x y; echo $2 $#' > p.sh; bash p.sh 1 2")).toBe("2\ny 2\n");
    expect(out("echo 'if true; then' > bad.sh; bash bad.sh; echo $?")).toBe(
      "bad.sh: syntax error: unexpected end of file\n2\n",
    );
  });
  test("set -e, -u and -x", () => {
    expect(out("bash -c 'set -e; false || echo kept; if false; then :; fi; false; echo never'; echo $?")).toBe("kept\n1\n"); // prettier-ignore
    expect(out("bash -c 'set -u; echo $nope; echo never'; echo $?")).toBe("bash: nope: unbound variable\n1\n");
    expect(out("bash -xc 'echo hi'")).toBe("+ echo hi\nhi\n");
  });
  test("a program suspends the loop or script it is in", () => {
    const first = session("for i in 1 2; do echo $i; sleep 1; done; echo end");
    expect(first.output).toBe("1\n");
    expect(first.effects).toEqual([{ type: "program", call: { name: "sleep", ms: 1000 } }]);
    const second = run(first.rest, { ...fresh(), ...first });
    expect(second.output).toBe("2\n");
    expect(run(second.rest, { ...fresh(), ...second }).output).toBe("end\n");
    const script = session("echo 'cd /tmp; sleep 9; echo x' > s.sh", "bash s.sh; echo y");
    expect(script.cwd).toBe("/tmp");
    // Ctrl+C: nothing else runs, but the shell is back in its folder.
    expect(run(unwind(script.rest), { ...fresh(), ...script })).toMatchObject({ output: "", cwd: "/home/ubuntu" });
  });
  test("an endless loop gives the terminal a turn", () => {
    const result = session("while true; do echo y; done");
    expect(result.effects.at(-1)).toEqual({ type: "program", call: { name: "pause" } });
    expect(result.rest.length).toBeGreaterThan(0);
    expect(out("x=$(while :; do :; done); echo stopped")).toContain("does not seem to end");
  });
  test("read asks at the terminal", () => {
    const [effect] = session('read -p "Name: " name').effects;
    expect(effect).toEqual({ type: "program", call: { name: "read", prompt: "Name: ", hidden: false, names: ["name"] } }); // prettier-ignore
    expect(out("IFS=: read a b <<< 'x:y:z'; echo $a $b")).toBe("x y:z\n");
  });
});

describe("expansion", () => {
  test("parameter forms", () => {
    const value = (form: string) => out(`f=/usr/lib/a.tar.gz; echo "\${${form}}"`).trim();
    expect(value("f##*/")).toBe("a.tar.gz");
    expect(value("f%/*}/x${f%%.*")).toBe("/usr/lib/x/usr/lib/a");
    expect(value("f#/usr")).toBe("/lib/a.tar.gz");
    expect(value("f/lib/bin")).toBe("/usr/bin/a.tar.gz");
    expect(value("f//[aeiou]/_")).toBe("/_sr/l_b/_.t_r.gz");
    expect(value("f:1:3")).toBe("usr");
    expect(value("f: -2")).toBe("gz");
    expect(value("f^^")).toBe("/USR/LIB/A.TAR.GZ");
    expect(value("#f")).toBe("17");
    expect(value("nope:-none")).toBe("none");
    expect(out("echo ${x:=5}; echo $x ${x:+set}")).toBe("5\n5 set\n");
    expect(out("echo ${x:?missing}")).toBe("bash: x: missing\n");
  });
  test("quotes inside substitutions, backticks and $'…'", () => {
    expect(out('x="$(echo "a  b")"; echo "$x"')).toBe("a  b\n");
    expect(out('echo `echo in` "`echo out`"')).toBe("in out\n");
    expect(out("echo $'a\\tb'")).toBe("a\tb\n");
    expect(out("if x=$(false); then echo yes; else echo no; fi")).toBe("no\n");
    expect(out('echo it\\\'s; echo "say \\"hi\\""')).toBe('it\'s\nsay "hi"\n');
  });
  test("arithmetic with assignments", () => {
    expect(out("i=2; ((i += 3, i *= 2)); echo $i $((i++)) $i $((i > 5 ? 1 : 0)) $((2 ** 3 ** 1)) $((7 & 3 | 8))")).toBe("10 10 11 1 8 11\n"); // prettier-ignore
    expect(out("let n=4+1; echo $n; expr 3 \\* 4")).toBe("5\n12\n");
    expect(out("echo $((1 / 0))")).toBe("bash: division by 0\n");
  });
  test("conditions", () => {
    const yes = (test: string) => session(`v="a b"; ${test}`).code === 0;
    expect(yes("[[ $v == a* && -d /tmp ]]")).toBe(true);
    expect(yes("[[ $v =~ ^a.(b|c)$ ]]")).toBe(true);
    expect(yes('[[ $v == "a*" ]]')).toBe(false);
    expect(yes("[[ ! ( -z $v || $v < a ) ]]")).toBe(true);
    expect(yes("[ -f .bashrc ] && [ ! -e nope ]")).toBe(true);
    expect(out("[ a -gt 1 ]")).toBe("bash: [: a: integer expression expected\n");
  });
  test("here-documents", () => {
    expect(out("n=5\ncat <<EOF\nhello $n $(echo \"q\")\n  'kept'\nEOF\necho done")).toBe("hello 5 q\n  'kept'\ndone\n");
    expect(out("cat <<'EOF' | wc -l\n$n\nEOF")).toBe("1\n");
    expect(out("cat <<-END\n\tindented\n\tEND")).toBe("indented\n");
  });
});

describe("a command over several lines", () => {
  test("knows when a line goes on", () => {
    const open = ["for i in 1 2; do", "if true", 'echo "a', "ls |", "ls &&", "f() {", "cat <<EOF\nx", "echo a \\", "echo $(ls", "case x in"]; // prettier-ignore
    expect(open.filter((line) => !needsMore(line))).toEqual([]);
    expect(["ls", "echo done", "fi", "| ls", "for i in 1; do echo; done", ""].filter(needsMore)).toEqual([]);
  });
  test("becomes one line of history", () => {
    expect(onOneLine(["for i in 1 2", "do", "  echo $i", "  ls", "done"])).toBe("for i in 1 2; do echo $i; ls; done");
    expect(onOneLine(['echo "a', 'b"'])).toBeNull();
  });
});
