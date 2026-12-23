// Integer arithmetic of $((…)), ((…)) and `let`, by precedence climbing. Names are variables (unset ones count as 0)
// and may be assigned: i = 5, i += 2, i++. $name and $(command) inside are already expanded (see expand.ts).
import { ShellError } from "./expand";

const divide = (b: number, result: number) => {
  if (b === 0) throw new ShellError("division by 0");
  return result;
};

/** Longer symbols come first, so that "<=" is not read as "<". */
const OPERATORS: [symbol: string, level: number, apply: (a: number, b: number) => number][] = [
  ["**", 10, (a, b) => a ** b],
  ["<<", 7, (a, b) => a << b],
  [">>", 7, (a, b) => a >> b],
  ["<=", 6, (a, b) => Number(a <= b)],
  [">=", 6, (a, b) => Number(a >= b)],
  ["==", 5, (a, b) => Number(a === b)],
  ["!=", 5, (a, b) => Number(a !== b)],
  ["&&", 1, (a, b) => Number(!!a && !!b)],
  ["||", 0, (a, b) => Number(!!a || !!b)],
  ["*", 9, (a, b) => a * b],
  ["/", 9, (a, b) => divide(b, Math.trunc(a / b))],
  ["%", 9, (a, b) => divide(b, a % b)],
  ["+", 8, (a, b) => a + b],
  ["-", 8, (a, b) => a - b],
  ["<", 6, (a, b) => Number(a < b)],
  [">", 6, (a, b) => Number(a > b)],
  ["&", 4, (a, b) => a & b],
  ["^", 3, (a, b) => a ^ b],
  ["|", 2, (a, b) => a | b],
];

export function arithmetic(source: string, vars: Record<string, string>): number {
  let at = 0;
  const fail = () => new ShellError(`${source.trim()}: syntax error in expression`);
  /** Takes the next token when it matches. */
  const take = (pattern: RegExp) => {
    const match = pattern.exec(source.slice(at));
    if (match) at += match[0].length;
    return match;
  };
  const skip = () => take(/^\s+/);
  const get = (name: string) => Number.parseInt(vars[name] ?? "0") || 0;
  const set = (name: string, value: number) => {
    vars[name] = String(value);
    return value;
  };

  const operand = (): number => {
    skip();
    const step = take(/^(\+\+|--)\s*([A-Za-z_]\w*)/);
    if (step) return set(step[2]!, get(step[2]!) + (step[1] === "++" ? 1 : -1));
    const sign = take(/^[-+!~]/)?.[0];
    if (sign) {
      const value = operand();
      return sign === "-" ? -value : sign === "!" ? Number(!value) : sign === "~" ? ~value : value;
    }
    if (take(/^\(/)) {
      const value = list();
      skip();
      if (!take(/^\)/)) throw fail();
      return value;
    }
    const number = take(/^(0x[\da-f]+|\d+)/i)?.[0];
    if (number) return Number(number);
    const name = take(/^[A-Za-z_]\w*/)?.[0];
    if (!name) throw fail();
    const after = take(/^\s*(\+\+|--)/)?.[1];
    if (after) {
      const value = get(name);
      set(name, value + (after === "++" ? 1 : -1));
      return value;
    }
    const assignment = take(/^\s*(\*\*|<<|>>|[-+*/%&|^]?)=(?!=)/);
    if (!assignment) return get(name);
    const value = choice();
    const operator = OPERATORS.find(([symbol]) => symbol === assignment[1]);
    return set(name, operator ? operator[2](get(name), value) : value);
  };
  const expression = (minimum: number): number => {
    let left = operand();
    for (;;) {
      skip();
      const operator = OPERATORS.find(([symbol]) => source.startsWith(symbol, at));
      if (!operator || operator[1] < minimum) return left;
      at += operator[0].length;
      left = operator[2](left, expression(operator[1] + (operator[0] === "**" ? 0 : 1)));
    }
  };
  const choice = (): number => {
    const condition = expression(0);
    skip();
    if (!take(/^\?/)) return condition;
    const yes = choice();
    skip();
    if (!take(/^:/)) throw fail();
    const no = choice();
    return condition ? yes : no;
  };
  const list = (): number => {
    let value = choice();
    for (skip(); take(/^,/); skip()) value = choice();
    return value;
  };

  if (!source.trim()) return 0;
  const value = list();
  skip();
  if (at < source.length) throw fail();
  return value;
}
