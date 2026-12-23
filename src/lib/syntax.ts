// Bash grammar: text → tokens (words keep their quotes) → a list of `|` pipelines joined by ; & && || or newlines.
// Besides simple commands a pipeline may hold if, for, while, until, case, { …; }, ( … ), [[ … ]], (( … )) and
// function definitions. Nothing is expanded or run here (see shell.ts).
import { closing, IncompleteError, ShellError, spanEnd } from "./expand";

/** Longer symbols come first. */
const OPERATORS = [
  ...["2>&1", "1>&2", "<<<", "<<-", "2>>", "&>>", ">&2", "&>", "&&", "||", ";;", ">>", "<<", "2>"],
  ...["|", "&", ";", ">", "<", "(", ")", "\n"],
] as const;
type Operator = (typeof OPERATORS)[number];
export type Token =
  | { op: Operator }
  | { word: string }
  /** <<END … END; the body of a quoted END is taken literally. */
  | { document: string; literal: boolean }
  /** The words of [[ … ]] and the text of (( … )). */
  | { test: string[] }
  | { arithmetic: string };

export type Redirect =
  | { op: ">" | ">>" | "<" | "<<<" | "2>" | "2>>" | "&>" | "&>>" | "2>&1" | ">&2"; target: string }
  | { op: "<<"; target: string; literal: boolean };
export type Simple = { words: string[]; redirects: Redirect[] };
export type Compound = { redirects: Redirect[] } & (
  | { type: "if"; branches: { test: Step[]; body: Step[] }[]; otherwise: Step[] | null }
  | { type: "while"; until: boolean; test: Step[]; body: Step[] }
  | { type: "for"; name: string; words: string[] | null; body: Step[] }
  | { type: "count"; parts: string[]; body: Step[] }
  | { type: "case"; word: string; clauses: { patterns: string[]; body: Step[] }[] }
  | { type: "group"; subshell: boolean; body: Step[] }
  | { type: "function"; name: string; body: Compound }
  | { type: "test"; words: string[] }
  | { type: "arithmetic"; source: string }
);
export type Step = {
  pipeline: (Simple | Compound)[];
  when: "always" | "success" | "failure";
  background?: boolean;
  /** `! command` turns its exit status around. */
  negate?: boolean;
};

/** The words of [[ … ]] from `from`, and the index of the last bracket. */
function conditionWords(input: string, from: number): [words: string[], end: number] {
  const words: string[] = [];
  for (let at = from; at < input.length;) {
    if (/\s/.test(input[at]!)) {
      at++;
      continue;
    }
    const regex = words.at(-1) === "=~";
    const symbol = regex ? undefined : ["&&", "||", "(", ")"].find((item) => input.startsWith(item, at));
    let end = at + (symbol?.length ?? 0);
    if (!symbol)
      while (end < input.length && !/\s/.test(input[end]!)) {
        if (!regex && /^(&&|\|\||\))/.test(input.slice(end, end + 2))) break;
        end = spanEnd(input, end) + 1;
      }
    if (/^\]\]([\s;&|)]|$)/.test(input.slice(at, at + 3))) return [words, at + 1];
    const word = input.slice(at, end);
    words.push(word);
    at = end;
  }
  throw new IncompleteError("unexpected EOF while looking for `]]'");
}

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  const documents: { token: { document: string; literal: boolean }; end: string; tabs: boolean }[] = [];
  let word = "";
  const flush = () => {
    if (word) tokens.push({ word });
    word = "";
  };
  for (let index = 0; index < input.length; index++) {
    const char = input[index]!;
    if (!word && input.startsWith("((", index)) {
      const end = closing(input, index);
      if (closing(input, index + 1) === end - 1) {
        tokens.push({ arithmetic: input.slice(index + 2, end - 1) });
        index = end;
        continue;
      }
    }
    if (!word && /^\[\[\s/.test(input.slice(index, index + 3))) {
      const [test, end] = conditionWords(input, index + 2);
      tokens.push({ test });
      index = end;
      continue;
    }
    // "2>" is only a redirect at the start of a word: `echo a2>f` writes to f.
    const op = OPERATORS.find((symbol) => input.startsWith(symbol, index) && !(/^\d/.test(symbol) && word));
    if (op) {
      flush();
      index += op.length - 1;
      if (op === "<<" || op === "<<-") {
        const mark = /^[ \t]*((?:'[^']*'|"[^"]*"|\\.|[^\s;&|<>()'"\\])+)/.exec(input.slice(index + 1));
        if (!mark) throw new ShellError("syntax error near unexpected token `newline'");
        const token = { document: "", literal: /['"\\]/.test(mark[1]!) };
        tokens.push(token);
        documents.push({ token, end: mark[1]!.replace(/['"\\]/g, ""), tabs: op === "<<-" });
        index += mark[0].length;
        continue;
      }
      tokens.push({ op });
      if (op !== "\n") continue;
      // The lines after the one with << are its documents.
      for (const { token, end, tabs } of documents.splice(0)) {
        for (let done = false; !done;) {
          if (index + 1 >= input.length) throw new IncompleteError(`here-document needs a line with \`${end}'`);
          const next = input.indexOf("\n", index + 1);
          let line = input.slice(index + 1, next === -1 ? undefined : next);
          if (tabs) line = line.replace(/^\t+/, "");
          index = next === -1 ? input.length : next;
          done = line === end;
          if (!done) token.document += `${line}\n`;
        }
      }
    } else if (/\s/.test(char)) flush();
    else if (char === "#" && !word) index = (input.indexOf("\n", index) + 1 || input.length + 1) - 2;
    else if (char === "\\" && index === input.length - 1) throw new IncompleteError("unexpected end of file");
    else if (char === "\\" && input[index + 1] === "\n") index++;
    else {
      const end = spanEnd(input, index);
      word += input.slice(index, end + 1);
      index = end;
    }
  }
  flush();
  if (documents.length) throw new IncompleteError(`here-document needs a line with \`${documents[0]!.end}'`);
  return tokens;
}

/** Words after which a command starts, so that aliases still work there. */
const BEFORE_COMMAND = new Set(["if", "then", "elif", "else", "while", "until", "do", "{", "!", "sudo"]);

/** Replaces aliases in command position with their tokens; an alias is not expanded again inside itself. */
export function expandAliases(tokens: Token[], aliases: Record<string, string>, used: string[] = []): Token[] {
  let command = true;
  return tokens.flatMap((token, index) => {
    if (!("word" in token)) {
      command = "op" in token && /^(\||\|\||&&|&|;|;;|\(|\n)$/.test(token.op);
      return [token];
    }
    const next = tokens[index + 1];
    const pattern = next && "op" in next && /^[()]$/.test(next.op); // name() and the x) of `case`
    const alias = command && !pattern && !used.includes(token.word) ? aliases[token.word] : undefined;
    command = command && BEFORE_COMMAND.has(token.word);
    return alias === undefined ? [token] : expandAliases(tokenize(alias), aliases, [...used, token.word]);
  });
}

/** Words that only make sense inside a construct that is already open. */
const CLOSERS = new Set(["then", "elif", "else", "fi", "do", "done", "esac", "}"]);
const NAME = /^[A-Za-z_][\w-]*$/;

/** Groups tokens into steps: pipelines of commands and how each one depends on the previous exit status. */
export function parse(tokens: Token[]): Step[] {
  let at = 0;
  const op = (...symbols: Operator[]) => {
    const token = tokens[at];
    return token && "op" in token && symbols.includes(token.op) ? token.op : null;
  };
  const word = () => {
    const token = tokens[at];
    return token && "word" in token ? token.word : null;
  };
  const unexpected = () => {
    const token = tokens[at];
    if (!token) return new IncompleteError("syntax error near unexpected token `newline'");
    const text = "op" in token ? token.op : "word" in token ? token.word : "test" in token ? "[[" : "((";
    return new ShellError(`syntax error near unexpected token \`${text === "\n" ? "newline" : text}'`);
  };
  const skipLines = () => {
    while (op("\n")) at++;
  };
  const expect = (text: string) => {
    if (!tokens[at]) throw new IncompleteError("syntax error: unexpected end of file");
    if (word() !== text && !op(text as Operator)) throw unexpected();
    at++;
  };

  /** Steps up to one of `ends` (which stays the current token), or to the end of the input. */
  function list(ends: string[] = [], empty = false): Step[] {
    const steps: Step[] = [];
    let when: Step["when"] = "always";
    for (;;) {
      skipLines();
      const token = tokens[at];
      const ended = token
        ? ends.includes("op" in token ? token.op : "word" in token ? token.word : "")
        : ends.length === 0;
      if (ended && when === "always") {
        if (ends.length && !steps.length && !empty) throw unexpected();
        return steps;
      }
      if (!token && ends.length) throw new IncompleteError("syntax error: unexpected end of file");
      const step = pipeline(when);
      steps.push(step);
      when = "always";
      const joiner = op("&&", "||", ";", "&", "\n");
      if (joiner) at++;
      if (joiner === "&") step.background = true;
      else if (joiner === "&&" || joiner === "||") when = joiner === "&&" ? "success" : "failure";
      else if (!joiner && tokens[at] && !(ends.length && op(")", ";;"))) throw unexpected();
    }
  }

  function pipeline(when: Step["when"]): Step {
    const step: Step = { pipeline: [], when };
    for (; word() === "!"; at++) step.negate = !step.negate;
    step.pipeline.push(command());
    while (op("|")) {
      at++;
      skipLines();
      step.pipeline.push(command());
    }
    return step;
  }

  function redirect(): Redirect | null {
    const token = tokens[at];
    if (token && "document" in token) {
      at++;
      return { op: "<<", target: token.document, literal: token.literal };
    }
    const symbol = op(">", ">>", "<", "<<<", "2>", "2>>", "&>", "&>>", "2>&1", ">&2", "1>&2");
    if (!symbol) return null;
    at++;
    if (symbol === "2>&1") return { op: symbol, target: "" };
    if (symbol === ">&2" || symbol === "1>&2") return { op: ">&2", target: "" };
    const target = word();
    if (target === null) throw unexpected();
    at++;
    return { op: symbol as ">", target };
  }

  function command(): Simple | Compound {
    const node = compound();
    if (!node) return simple();
    for (let item = redirect(); item; item = redirect()) node.redirects.push(item);
    return node;
  }

  function simple(): Simple {
    const node: Simple = { words: [], redirects: [] };
    for (;;) {
      const token = tokens[at];
      const item = redirect();
      if (item) node.redirects.push(item);
      else if (token && "word" in token) node.words.push(token.word);
      else if (token && "test" in token) node.words.push("[[", ...token.test, "]]");
      else break;
      if (!item) at++;
    }
    if (!node.words.length && !node.redirects.length) throw unexpected();
    if (op("(")) throw unexpected();
    return node;
  }

  function loopBody(): Step[] {
    while (op(";", "\n")) at++;
    expect("do");
    const body = list(["done"]);
    at++;
    return body;
  }

  function compound(): Compound | null {
    const redirects: Redirect[] = [];
    const token = tokens[at];
    if (!token) return null;
    if ("test" in token) {
      at++;
      return { type: "test", words: token.test, redirects };
    }
    if ("arithmetic" in token) {
      at++;
      return { type: "arithmetic", source: token.arithmetic, redirects };
    }
    if (op("(")) {
      at++;
      const body = list([")"]);
      at++;
      return { type: "group", subshell: true, body, redirects };
    }
    const name = word();
    if (name === null) return null;
    if (CLOSERS.has(name)) throw unexpected();
    switch (name) {
      case "{": {
        at++;
        const body = list(["}"]);
        at++;
        return { type: "group", subshell: false, body, redirects };
      }
      case "if": {
        const branches: { test: Step[]; body: Step[] }[] = [];
        while (word() === "if" || word() === "elif") {
          at++;
          const test = list(["then"]);
          at++;
          branches.push({ test, body: list(["elif", "else", "fi"]) });
        }
        let otherwise: Step[] | null = null;
        if (word() === "else") {
          at++;
          otherwise = list(["fi"]);
        }
        at++;
        return { type: "if", branches, otherwise, redirects };
      }
      case "while":
      case "until": {
        at++;
        const test = list(["do"]);
        return { type: "while", until: name === "until", test, body: loopBody(), redirects };
      }
      case "for": {
        at++;
        const header = tokens[at];
        if (header && "arithmetic" in header) {
          at++;
          const parts = header.arithmetic.split(";");
          if (parts.length !== 3) throw new ShellError("syntax error: arithmetic expression required");
          return { type: "count", parts, body: loopBody(), redirects };
        }
        const variable = word();
        if (variable === null) throw unexpected();
        if (!/^[A-Za-z_]\w*$/.test(variable)) throw new ShellError(`\`${variable}': not a valid identifier`);
        at++;
        skipLines();
        let words: string[] | null = null;
        if (word() === "in") {
          at++;
          words = [];
          for (let item = word(); item !== null; item = word()) {
            words.push(item);
            at++;
          }
          if (tokens[at] && !op(";", "\n")) throw unexpected();
        }
        return { type: "for", name: variable, words, body: loopBody(), redirects };
      }
      case "case": {
        at++;
        const subject = word();
        if (subject === null) throw unexpected();
        at++;
        skipLines();
        expect("in");
        const clauses: { patterns: string[]; body: Step[] }[] = [];
        for (skipLines(); word() !== "esac"; skipLines()) {
          if (op("(")) at++;
          const patterns: string[] = [];
          do {
            if (op("|")) at++;
            const pattern = word();
            if (pattern === null) throw unexpected();
            patterns.push(pattern);
            at++;
          } while (op("|"));
          expect(")");
          clauses.push({ patterns, body: list([";;", "esac"], true) });
          if (op(";;")) at++;
        }
        at++;
        return { type: "case", word: subject, clauses, redirects };
      }
    }
    const start = at;
    let title = name;
    if (name === "function") {
      at++;
      title = word() ?? "";
    }
    at++;
    const brackets = !!op("(");
    if (brackets) {
      at++;
      if (NAME.test(title)) expect(")");
    }
    if (!NAME.test(title) || (!brackets && name !== "function")) {
      at = start;
      return null;
    }
    skipLines();
    const body = compound();
    if (!body) throw unexpected();
    return { type: "function", name: title, body, redirects };
  }

  return list();
}

/** Whether a command line goes on: an open quote, a loop without `done`, a trailing `|`… The terminal then shows "> ". */
export function needsMore(input: string): boolean {
  try {
    parse(tokenize(input));
    return false;
  } catch (error) {
    return error instanceof IncompleteError;
  }
}

/** A command typed over several lines as one line of history, or null when its line breaks matter (quotes, <<). */
export function onOneLine(lines: string[]): string | null {
  const joined = lines
    .map((line) => line.trim())
    .filter(Boolean)
    .reduce((text, line) => `${text}${/(^|[\s;])(then|do|else|in|\{|\()$|[;|&({\\]$/.test(text) ? " " : "; "}${line}`);
  try {
    const same = JSON.stringify(parse(tokenize(joined))) === JSON.stringify(parse(tokenize(lines.join("\n"))));
    return same ? joined : null;
  } catch {
    return null;
  }
}
