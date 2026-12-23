// What a full-screen or long-running terminal program is, and what the terminal gives it. While one runs it owns the
// keyboard; it ends by calling host.done() (see session.ts).
export type ProgramHost = {
  readonly cols: number;
  readonly rows: number;
  write: (text: string) => void;
  /** Output of a command line, as another program would read it (no colors, no side effects). */
  run: (command: string) => string;
  /** A file's text, or null when it does not exist; throws the Linux error text for folders. */
  read: (path: string) => string | null;
  /** Writes a file; returns the Linux error text when that fails. */
  save: (path: string, text: string) => string | null;
  /** Ends the program. An interrupted one (Ctrl+C) also drops the rest of its command line, like bash. */
  done: (code?: number, interrupted?: boolean) => void;
};

export type Program = {
  /** Takes runs of plain text (a paste) as one key, so it redraws once. */
  grouped?: boolean;
  /** Keys as the terminal sends them: one character, or one escape sequence, at a time. */
  key: (key: string) => void;
  resize?: () => void;
  /** Called when the terminal closes under it. */
  stop?: () => void;
};

/** Splits what xterm sends (pasted text included) into single keys; `grouped` keeps plain text together. */
export const splitKeys = (data: string, grouped = false) =>
  data.match(
    grouped
      ? /\x1b(?:\[[0-9;]*[A-Za-z~]|O[A-Za-z]|[^[O])?|[^\x00-\x1f\x7f]+|[\s\S]/gu
      : /\x1b(?:\[[0-9;]*[A-Za-z~]|O[A-Za-z]|[^[O])?|[\s\S]/gu,
  ) ?? [];

export const CTRL_C = "\x03";
/** The alternate screen: the prompt and its scrollback come back untouched when the program ends. */
export const ENTER_SCREEN = "\x1b[?1049h\x1b[H\x1b[2J";
export const LEAVE_SCREEN = "\x1b[?1049l\x1b[?25h";
export const inverse = (text: string) => `\x1b[7m${text}\x1b[0m`;

const WIDE =
  /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u;
/** Terminal cells a character takes. */
export const cells = (char: string) => (WIDE.test(char) ? 2 : 1);
