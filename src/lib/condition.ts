// Conditions: `test` / [ ] on finished arguments, and [[ ]] on raw words, which adds &&, ||, ( ), patterns and =~.
import { resolve, type Fs } from "../os/fs";
import { ShellError, expandValue, patternOf, type Expansion } from "./expand";

const NUMERIC: Record<string, (a: number, b: number) => boolean> = {
  "-eq": (a, b) => a === b,
  "-ne": (a, b) => a !== b,
  "-lt": (a, b) => a < b,
  "-le": (a, b) => a <= b,
  "-gt": (a, b) => a > b,
  "-ge": (a, b) => a >= b,
};

/** File checks, string and integer comparisons, ! and -a/-o. */
export function evaluateTest(args: string[], context: { fs: Fs; cwd: string }): boolean {
  if (args.length > 3)
    for (const joiner of ["-o", "-a"]) {
      const at = args.indexOf(joiner);
      if (at <= 0) continue;
      const [left, right] = [args.slice(0, at), args.slice(at + 1)].map((part) => evaluateTest(part, context));
      return joiner === "-o" ? left! || right! : left! && right!;
    }
  if (args[0] === "!" && args.length > 1) return !evaluateTest(args.slice(1), context);
  if (args.length < 2) return !!args[0];
  if (args.length === 2) {
    const [check, value] = args as [string, string];
    if (check === "-z") return !value;
    if (check === "-n") return !!value;
    const node = context.fs[resolve(context.cwd, value)];
    if (check === "-d") return node?.type === "dir";
    if (check === "-f") return node?.type === "file";
    if (check === "-s") return !!node?.content;
    if (check === "-x") return node?.type === "dir" || !!node?.exec;
    if (/^-[aerw]$/.test(check)) return !!node;
    if (/^-[Lhpbc]$/.test(check)) return false;
    throw new ShellError(`${check}: unary operator expected`);
  }
  const [left, operator, right] = args as [string, string, string];
  const numeric = NUMERIC[operator];
  if (numeric) {
    const wrong = [left, right].find((value) => !/^\s*[-+]?\d+\s*$/.test(value));
    if (wrong !== undefined) throw new ShellError(`${wrong}: integer expression expected`);
    return numeric(Number(left), Number(right));
  }
  if (operator === "=" || operator === "==") return left === right;
  if (operator === "!=") return left !== right;
  if (operator === "<") return left < right;
  if (operator === ">") return left > right;
  throw new ShellError(args.length > 3 ? "too many arguments" : `${operator}: binary operator expected`);
}

export function evaluateCondition(words: string[], context: Expansion): boolean {
  let at = 0;
  const value = (word = "") => expandValue(word, context);
  const either = (): boolean => {
    let result = both();
    for (; words[at] === "||"; result = both() || result) at++;
    return result;
  };
  const both = (): boolean => {
    let result = single();
    for (; words[at] === "&&"; result = single() && result) at++;
    return result;
  };
  const single = (): boolean => {
    const first = words[at++] ?? "";
    if (first === "!") return !single();
    if (first === "(") {
      const result = either();
      at++;
      return result;
    }
    const next = words[at];
    if (next === undefined || /^(&&|\|\||\))$/.test(next)) return !!value(first);
    if (/^-[a-zA-Z]$/.test(first)) return evaluateTest([first, value(words[at++])], context);
    at++;
    const right = words[at++] ?? "";
    if (next === "=~") return new RegExp(value(right)).test(value(first));
    if (next === "=" || next === "==" || next === "!=")
      return new RegExp(`^(?:${patternOf(right, context)})$`, "s").test(value(first)) === (next !== "!=");
    const numbers = next in NUMERIC;
    const [a, b] = [value(first), value(right)];
    return evaluateTest([numbers ? a || "0" : a, next, numbers ? b || "0" : b], context);
  };
  return either();
}
