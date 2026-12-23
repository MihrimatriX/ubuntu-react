// Calculator engine without eval: tokenize → shunting-yard (operator precedence, right-assoc ^, prefix
// minus/NOT, postfix ! % ²) → evaluate the RPN queue. Functions take one parenthesised argument.
// `evaluate` works in floating point (Basic, Advanced, Financial); `evaluateInteger` works on BigInt in a
// given base and word size, as GNOME Calculator's Programming mode does.

export class CalcError extends Error {}

export type AngleUnit = "degrees" | "radians" | "gradians";
export type Base = 2 | 8 | 10 | 16;

type Token =
  | { kind: "num"; value: number; text: string }
  | { kind: "op"; value: string }
  | { kind: "fn"; value: string }
  | { kind: "paren"; value: "(" | ")" };

const TO_RADIANS: Record<AngleUnit, number> = { degrees: Math.PI / 180, radians: 1, gradians: Math.PI / 200 };

const FUNCTIONS: Record<string, (x: number, unit: number) => number> = {
  sin: (x, unit) => Math.sin(x * unit),
  cos: (x, unit) => Math.cos(x * unit),
  tan: (x, unit) => Math.tan(x * unit),
  asin: (x, unit) => Math.asin(x) / unit,
  acos: (x, unit) => Math.acos(x) / unit,
  atan: (x, unit) => Math.atan(x) / unit,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  sqrt: Math.sqrt,
  "√": Math.sqrt,
  "∛": Math.cbrt,
  ln: Math.log,
  log: Math.log10,
  abs: Math.abs,
};
/** Longest names first so "sinh" is not read as "sin" + "h". */
const WORDS = /^(asin|acos|atan|sinh|cosh|tanh|sqrt|sin|cos|tan|abs|ans|mod|log|ln|pi|π|√|∛|e)/;
const CONSTANTS: Record<string, number> = { π: Math.PI, pi: Math.PI, e: Math.E };

// [precedence, right-associative, arity]. Prefix operators (neg, ¬) never pop the stack when pushed.
const OPERATORS: Record<string, [number, boolean, number]> = {
  "∨": [-3, false, 2],
  "⊻": [-2, false, 2],
  "∧": [-1, false, 2],
  "<<": [0, false, 2],
  ">>": [0, false, 2],
  "+": [1, false, 2],
  "-": [1, false, 2],
  "*": [2, false, 2],
  "/": [2, false, 2],
  mod: [2, false, 2],
  neg: [3, true, 1],
  "¬": [3, true, 1],
  "^": [4, true, 2],
  "!": [5, false, 1],
  "%": [5, false, 1],
  "²": [5, false, 1],
};
const PREFIX = new Set(["neg", "¬"]);
const POSTFIX = new Set(["!", "%", "²"]);
const SYMBOLS = ["<<", ">>", "+", "-", "*", "/", "^", "!", "%", "²", "∧", "∨", "⊻", "¬"];
const DIGITS: Record<Base, RegExp> = {
  2: /^[01]+/,
  8: /^[0-7]+/,
  10: /^\d+/,
  16: /^[\dA-Fa-f]+/,
};

/** What letters stand for: the user's variables by name. */
export type Variables = Record<string, number>;
type TokenizeOptions = { base?: Base; ans?: number; variables?: Variables };

/** "name = sum" assigns the sum to a variable; names are letters that are not already a function or constant. */
export function parseAssignment(input: string): { name: string; value: string } | null {
  const parts = /^\s*([\p{L}_]+)\s*=\s*(.+)$/u.exec(input);
  if (!parts) return null;
  const [, name, value] = parts as unknown as [string, string, string];
  if (WORDS.exec(name)?.[0] === name) throw new CalcError(`“${name}” is reserved`);
  return { name, value };
}

export function tokenize(input: string, { base, ans = 0, variables = {} }: TokenizeOptions = {}): Token[] {
  const names = Object.keys(variables).sort((a, b) => b.length - a.length);
  const source = input.replace(/×/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/\s+/g, "");
  const tokens: Token[] = [];
  for (let index = 0; index < source.length;) {
    const rest = source.slice(index);
    // Words before numbers: in hexadecimal "mod" must not start a number, and "e" is a digit, not Euler's.
    // The user's names win over shorter built-in ones: "energy" is not e × n × …
    const builtIn = rest.match(base ? /^(mod|ans)/ : WORDS);
    const variable = base
      ? undefined
      : names.find((name) => rest.startsWith(name) && name.length > (builtIn?.[0].length ?? 0));
    const word = variable ? null : builtIn;
    const number =
      word || variable ? null : base ? rest.match(DIGITS[base]) : rest.match(/^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/);
    const previous = tokens.at(-1);
    const afterOperand = previous && (previous.kind === "num" || previous.value === ")" || POSTFIX.has(previous.value));
    if (variable) {
      if (afterOperand) tokens.push({ kind: "op", value: "*" });
      tokens.push({ kind: "num", value: variables[variable]!, text: variable });
      index += variable.length;
    } else if (number) {
      if (afterOperand) tokens.push({ kind: "op", value: "*" });
      const text = number[0];
      tokens.push({ kind: "num", value: base ? parseInt(text, base) : Number(text), text });
      index += text.length;
    } else if (word && word[0] === "mod") {
      if (!afterOperand) throw new CalcError("Malformed expression");
      tokens.push({ kind: "op", value: "mod" });
      index += 3;
    } else if (word) {
      const name = word[0];
      if (afterOperand) tokens.push({ kind: "op", value: "*" }); // implicit multiplication: 2π, 3sin(x)
      if (name === "ans") tokens.push({ kind: "num", value: ans, text: "ans" });
      else if (name in CONSTANTS) tokens.push({ kind: "num", value: CONSTANTS[name]!, text: name });
      else tokens.push({ kind: "fn", value: name });
      index += name.length;
    } else if ("()".includes(rest[0]!)) {
      if (rest[0] === "(" && afterOperand) tokens.push({ kind: "op", value: "*" });
      tokens.push({ kind: "paren", value: rest[0] as "(" | ")" });
      index++;
    } else {
      const symbol = SYMBOLS.find((candidate) => rest.startsWith(candidate));
      if (!symbol) throw new CalcError(`Unknown symbol “${rest[0]}”`);
      if (symbol === "¬" && afterOperand) tokens.push({ kind: "op", value: "*" });
      const unaryMinus = symbol === "-" && !afterOperand;
      if (!(symbol === "+" && !afterOperand)) tokens.push({ kind: "op", value: unaryMinus ? "neg" : symbol });
      index += symbol.length;
    }
  }
  return tokens;
}

/** Shunting-yard: infix tokens → reverse Polish notation. */
function toRpn(tokens: Token[]): Token[] {
  const output: Token[] = [];
  const stack: Token[] = [];
  for (const token of tokens) {
    if (token.kind === "num") output.push(token);
    else if (token.kind === "fn" || token.value === "(") stack.push(token);
    else if (token.value === ")") {
      while (stack.length && stack.at(-1)!.value !== "(") output.push(stack.pop()!);
      if (!stack.pop()) throw new CalcError("Mismatched parentheses");
      if (stack.at(-1)?.kind === "fn") output.push(stack.pop()!);
    } else {
      const [precedence, rightAssoc] = OPERATORS[token.value]!;
      while (stack.length && !PREFIX.has(token.value)) {
        const top = stack.at(-1)!;
        if (top.kind === "fn") {
          output.push(stack.pop()!);
          continue;
        }
        if (top.kind !== "op") break;
        const [topPrecedence] = OPERATORS[top.value]!;
        if (topPrecedence > precedence || (topPrecedence === precedence && !rightAssoc)) output.push(stack.pop()!);
        else break;
      }
      stack.push(token);
    }
  }
  while (stack.length) {
    const token = stack.pop()!;
    if (token.kind === "paren") throw new CalcError("Mismatched parentheses");
    output.push(token);
  }
  return output;
}

const factorial = (n: number) => {
  if (n < 0 || !Number.isInteger(n) || n > 170) throw new CalcError("Factorial is only defined for integers 0…170");
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
};

const bits = (value: number) => {
  if (!Number.isInteger(value)) throw new CalcError("Boolean operations are only defined for integers");
  return BigInt(value);
};

function apply(op: string, args: number[]): number {
  const [a = 0, b = 0] = args;
  switch (op) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
      if (b === 0) throw new CalcError("Division by zero is undefined");
      return a / b;
    case "mod":
      if (b === 0) throw new CalcError("Division by zero is undefined");
      return ((a % b) + b) % b;
    case "^":
      return a ** b;
    case "neg":
      return -a;
    case "!":
      return factorial(a);
    case "²":
      return a * a;
    case "∧":
      return Number(bits(a) & bits(b));
    case "∨":
      return Number(bits(a) | bits(b));
    case "⊻":
      return Number(bits(a) ^ bits(b));
    case "¬":
      return Number(~bits(a));
    case "<<":
      return Number(bits(a) << bits(b));
    case ">>":
      return Number(bits(a) >> bits(b));
    default:
      return a / 100; // "%"
  }
}

export type EvalOptions = { degrees?: boolean; angle?: AngleUnit; ans?: number; variables?: Variables };

export function evaluate(input: string, options: EvalOptions = {}): number {
  const unit = TO_RADIANS[options.angle ?? (options.degrees ? "degrees" : "radians")];
  const stack: number[] = [];
  for (const token of toRpn(tokenize(input, { ans: options.ans, variables: options.variables }))) {
    if (token.kind === "num") stack.push(token.value);
    else if (token.kind === "fn") {
      if (!stack.length) throw new CalcError("Malformed expression");
      stack.push(FUNCTIONS[token.value]!(stack.pop()!, unit));
    } else if (token.kind === "op") {
      const arity = OPERATORS[token.value]![2];
      if (stack.length < arity) throw new CalcError("Malformed expression");
      stack.push(apply(token.value, stack.splice(-arity)));
    }
  }
  if (stack.length !== 1 || !Number.isFinite(stack[0]))
    throw new CalcError(stack.length ? "Result is not a finite number" : "Malformed expression");
  // Trigonometry leaves noise such as sin(180°) = 1.2e-16; GNOME shows 0.
  return Math.abs(stack[0]!) < 1e-15 ? 0 : stack[0]!;
}

const RADIX_PREFIX: Record<Base, string> = { 2: "0b", 8: "0o", 10: "", 16: "0x" };

/** Programming mode: integer arithmetic in `base`, wrapped to a signed `wordSize`-bit value. */
export function evaluateInteger(
  input: string,
  { base = 10, wordSize = 64, ans = 0n }: { base?: Base; wordSize?: number; ans?: bigint } = {},
): bigint {
  const wrap = (value: bigint) => BigInt.asIntN(wordSize, value);
  const stack: bigint[] = [];
  for (const token of toRpn(tokenize(input, { base }))) {
    if (token.kind === "num")
      stack.push(token.text === "ans" ? ans : wrap(BigInt(`${RADIX_PREFIX[base]}${token.text}`)));
    else if (token.kind === "fn") throw new CalcError("Functions are not available in Programming mode");
    else if (token.kind === "op") {
      const arity = OPERATORS[token.value]![2];
      if (stack.length < arity) throw new CalcError("Malformed expression");
      const [a = 0n, b = 0n] = stack.splice(-arity);
      stack.push(wrap(applyInteger(token.value, a, b)));
    }
  }
  if (stack.length !== 1) throw new CalcError("Malformed expression");
  return stack[0]!;
}

function applyInteger(op: string, a: bigint, b: bigint): bigint {
  switch (op) {
    case "+":
      return a + b;
    case "-":
      return a - b;
    case "*":
      return a * b;
    case "/":
    case "mod":
      if (b === 0n) throw new CalcError("Division by zero is undefined");
      return op === "/" ? a / b : ((a % b) + b) % b;
    case "^":
      if (b < 0n) throw new CalcError("Negative exponents need a non-programming mode");
      return a ** b;
    case "neg":
      return -a;
    case "²":
      return a * a;
    case "!": {
      if (a < 0n || a > 1000n) throw new CalcError("Factorial is only defined for integers 0…1000");
      let result = 1n;
      for (let i = 2n; i <= a; i++) result *= i;
      return result;
    }
    case "∧":
      return a & b;
    case "∨":
      return a | b;
    case "⊻":
      return a ^ b;
    case "¬":
      return ~a;
    case "<<":
      return a << b;
    case ">>":
      return a >> b;
    default:
      throw new CalcError("Percentages are not available in Programming mode");
  }
}

/** GNOME-style display: up to 12 significant digits, no float noise (0.1+0.2 → 0.3). */
export const formatNumber = (value: number) => String(Number(value.toPrecision(12)));

/** An integer in `base`, upper-case digits as GNOME shows them. */
export const formatInteger = (value: bigint, base: Base) =>
  (value < 0n ? "-" : "") + (value < 0n ? -value : value).toString(base).toUpperCase();
