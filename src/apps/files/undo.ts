// Nautilus-style undo/redo for file operations, shared by every Files window. Each step remembers the whole
// VFS before and after (the VFS is immutable, so this is two references). A step only applies while the VFS
// is exactly as it left it, so undo never clobbers changes another app made in the meantime.
import type { Fs } from "../../os/fs";
import { useOS } from "../../os/store";

type Step = { before: Fs; after: Fs };
const LIMIT = 20;
let undoStack: Step[] = [];
let redoStack: Step[] = [];

const fs = () => useOS.getState().fs;

/** Runs `operation`; if it changed the VFS, records it as one undoable step. Returns whether it did. */
export function undoable(operation: () => unknown): boolean {
  const before = fs();
  operation();
  return record(before);
}

/** Records the change from `before` to the current VFS (used when the change happened elsewhere, e.g. rename). */
export function record(before: Fs): boolean {
  const after = fs();
  if (after === before) return false;
  undoStack = [...undoStack.slice(-(LIMIT - 1)), { before, after }];
  redoStack = [];
  return true;
}

export const canUndo = () => undoStack.length > 0 && fs() === undoStack.at(-1)!.after;
export const canRedo = () => redoStack.length > 0 && fs() === redoStack.at(-1)!.before;

export function undo(): boolean {
  const step = undoStack.at(-1);
  if (!step || fs() !== step.after) return false;
  undoStack = undoStack.slice(0, -1);
  redoStack = [...redoStack, step];
  useOS.getState().updateFs(() => step.before);
  return true;
}

export function redo(): boolean {
  const step = redoStack.at(-1);
  if (!step || fs() !== step.before) return false;
  redoStack = redoStack.slice(0, -1);
  undoStack = [...undoStack, step];
  useOS.getState().updateFs(() => step.after);
  return true;
}

/** For tests. */
export function resetUndo() {
  undoStack = [];
  redoStack = [];
}
