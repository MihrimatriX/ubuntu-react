// Text Editor's documents outside the editor itself: which files count as recent, reading one (also from IndexedDB),
// statistics, printing, and the drafts that bring unsaved text back after the page was closed.
import { contentBlob, isBlobRef } from "../../os/blobs";
import { HOME, type Fs, type FsNode } from "../../os/fs";
import { printPage } from "../../os/print";
import { useOS } from "../../os/store";

const RECENT_LIMIT = 12;
export const isText = (mime = "") =>
  mime.startsWith("text/") || mime === "application/json" || mime === "image/svg+xml";

/** Recently modified text files in the home folder, newest first (the "Open" popover). */
export const recentDocuments = (fs: Fs) =>
  Object.entries(fs)
    .filter(
      ([path, node]) =>
        node.type === "file" && path.startsWith(`${HOME}/`) && !path.includes("/.") && isText(node.mime),
    )
    .sort(([, a], [, b]) => b.mtime - a.mtime)
    .slice(0, RECENT_LIMIT)
    .map(([path]) => path);

/** A file's text, or null when it holds something else. Small files are read at once, stored blobs later. */
export function loadText(node: FsNode): string | null | Promise<string | null> {
  const content = node.content ?? "";
  if (isBlobRef(content) || (content.startsWith("data:") && !isText(node.mime)))
    return contentBlob(content, node.mime ?? "")
      .then((blob) => blob.text())
      .then((text) => (/[\0\ufffd]/.test(text.slice(0, 4096)) ? null : text));
  return content.includes("\0") ? null : content;
}

export type Statistics = { lines: number; words: number; characters: number; letters: number };
export const statisticsOf = (text: string): Statistics => ({
  lines: text ? text.split("\n").length : 0,
  words: text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu)?.length ?? 0,
  characters: [...text].length,
  letters: [...text.replace(/\s/g, "")].length,
});

// --- Drafts ---------------------------------------------------------------------------------------------------------
export type Draft = { path: string | null; text: string };
const DRAFT_LIMIT = 200_000;
/** Drafts found when the page loaded; the first editor window takes them. */
let recovered: Draft[] | null = null;
let owner: string | null = null;
const open = new Map<string, Draft[]>();
let timer: ReturnType<typeof setTimeout> | undefined;

export function takeDrafts(windowId: string): Draft[] {
  recovered ??= useOS.getState().settings.editorDrafts;
  owner ??= windowId;
  return owner === windowId ? recovered : [];
}

/** Remembers a window's unsaved text; null forgets the window, which has been closed. */
export function keepDrafts(windowId: string, drafts: Draft[] | null) {
  if (drafts)
    open.set(
      windowId,
      drafts.filter(({ text }) => text.length < DRAFT_LIMIT),
    );
  else open.delete(windowId);
  clearTimeout(timer);
  timer = setTimeout(
    () => {
      const next = [...open.values()].flat();
      const { settings, setSetting } = useOS.getState();
      if (JSON.stringify(next) !== JSON.stringify(settings.editorDrafts)) setSetting("editorDrafts", next);
    },
    drafts ? 600 : 0,
  );
}

/** Prints through the browser: the text alone, in a frame of its own. */
export const printText = (title: string, text: string) =>
  printPage(title, (page) => {
    const pre = page.createElement("pre");
    Object.assign(pre.style, { font: '11pt "Ubuntu Sans Mono", monospace', whiteSpace: "pre-wrap" });
    pre.textContent = text;
    return pre;
  });
