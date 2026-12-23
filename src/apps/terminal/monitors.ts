// Programs that keep running until they are told to stop: live `top`, `watch`, `tail -f` / `journalctl -f`, `ping` and
// `sleep`. All of them end with Ctrl+C.
import { pingReply, pingStatistics, type PingTarget } from "../../lib/ping";
import { cells, CTRL_C, ENTER_SCREEN, inverse, LEAVE_SCREEN, type Program, type ProgramHost } from "./program";

const clip = (lines: string[], host: ProgramHost, rows: number) =>
  lines.slice(0, rows).map((line) => line.slice(0, host.cols));

/** procps top: refreshes every `seconds`; P sorts by CPU, M by memory, N by PID. */
export function top(host: ProgramHost, seconds: number, sort: string): Program {
  let field = sort;
  function draw() {
    const lines = host.run(`top -b -o ${field}`).trimEnd().split("\n");
    const visible = clip(lines, host, host.rows - 1).map((line) =>
      /^\s*PID\b/.test(line) ? inverse(line.padEnd(host.cols)) : line,
    );
    host.write(`\x1b[?25l\x1b[H${visible.map((line) => `${line}\x1b[K`).join("\n")}\n\x1b[J`);
  }
  host.write("\x1b[H\x1b[2J");
  draw();
  const timer = setInterval(draw, seconds * 1000);
  return {
    key(key) {
      const order = ({ P: "%CPU", M: "%MEM", N: "PID" } as Record<string, string>)[key];
      if (order) field = order;
      if (key === "q" || key === CTRL_C) {
        clearInterval(timer);
        host.write("\x1b[?25h");
        host.done(0, key === CTRL_C);
      } else if (order || key === " ") draw();
    },
    resize: draw,
    stop: () => clearInterval(timer),
  };
}

export function watch(host: ProgramHost, seconds: number, command: string, plain: boolean): Program {
  function draw() {
    const title = `Every ${seconds.toFixed(1)}s: ${command}`;
    const right = `${host.run("hostname").trim()}: ${new Date().toString().replace(/ GMT.*/, "")}`;
    const head = plain ? [] : [`${title.padEnd(Math.max(host.cols - right.length, title.length + 1))}${right}`, ""];
    const lines = [...head, ...host.run(command).trimEnd().split("\n")];
    const visible = clip(lines, host, host.rows);
    host.write(`\x1b[?25l\x1b[H${visible.map((line) => `${line}\x1b[K`).join("\n")}\x1b[J`);
  }
  host.write(ENTER_SCREEN);
  draw();
  const timer = setInterval(draw, seconds * 1000);
  return {
    key(key) {
      if (key !== CTRL_C) return;
      clearInterval(timer);
      host.write(LEAVE_SCREEN);
      host.done(0, true);
    },
    resize: draw,
    stop: () => clearInterval(timer),
  };
}

/** Prints what gets added to the output of `command` (the rest of it is already on the screen). */
export function follow(host: ProgramHost, command: string): Program {
  let seen = host.run(command);
  const timer = setInterval(() => {
    const now = host.run(command);
    if (now === seen) return;
    // The start may have been dropped (a rotated journal), so look for where the known text ends.
    const tail = seen.slice(-400);
    const at = now.startsWith(seen) ? seen.length : tail ? now.lastIndexOf(tail) + tail.length : 0;
    host.write(at >= tail.length ? now.slice(at) : now);
    seen = now;
  }, 500);
  return {
    key(key) {
      if (key === "\r") host.write("\n");
      if (key !== CTRL_C) return;
      clearInterval(timer);
      host.write("^C\n");
      host.done(130, true);
    },
    stop: () => clearInterval(timer),
  };
}

export function ping(host: ProgramHost, target: PingTarget, count: number, seconds: number): Program {
  const started = Date.now();
  const times: number[] = [];
  const end = (interrupted: boolean) => {
    clearInterval(timer);
    clearTimeout(first);
    host.write(`${interrupted ? "^C" : ""}${pingStatistics(target, times, Date.now() - started)}`);
    host.done(0, interrupted);
  };
  const send = () => {
    const { time, text } = pingReply(target, times.length + 1);
    times.push(time);
    host.write(text);
    if (times.length === count) end(false);
  };
  const timer: ReturnType<typeof setInterval> = setInterval(send, seconds * 1000);
  const first = setTimeout(send, target.distance);
  return {
    key: (key) => key === CTRL_C && end(true),
    stop() {
      clearInterval(timer);
      clearTimeout(first);
    },
  };
}

export function sleep(host: ProgramHost, ms: number, code = 0): Program {
  const timer = setTimeout(() => host.done(code), ms);
  return {
    key(key) {
      if (key !== CTRL_C) return;
      clearTimeout(timer);
      host.write("^C\n");
      host.done(130, true);
    },
    stop: () => clearTimeout(timer),
  };
}

/** `read`: one line from the keyboard. */
export function readLine(host: ProgramHost, prompt: string, hidden: boolean, assign: (line: string) => void): Program {
  let line = "";
  if (prompt) host.write(prompt);
  return {
    key(key) {
      if (key === CTRL_C) {
        host.write("^C\n");
        host.done(130, true);
      } else if (key === "\r" || key === "\n") {
        host.write("\n");
        assign(line);
        host.done();
      } else if (key === "\x04") {
        if (line) return;
        assign("");
        host.done(1);
      } else if (key === "\x7f") {
        const last = [...line].at(-1);
        if (!last) return;
        line = line.slice(0, -last.length);
        if (!hidden) host.write("\b \b".repeat(cells(last)));
      } else if (!/^[\x00-\x1f]/.test(key)) {
        line += key;
        if (!hidden) host.write(key);
      }
    },
  };
}
