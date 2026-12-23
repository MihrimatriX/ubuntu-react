// What Files calls a file's type (shared-mime-info's descriptions), and the groups its search filter offers.
import type { FsNode } from "../../os/fs";

const NAMES: Record<string, string> = {
  "text/plain": "Plain text document",
  "text/markdown": "Markdown document",
  "text/html": "HTML document",
  "text/css": "CSS stylesheet",
  "text/csv": "CSV document",
  "text/javascript": "JavaScript program",
  "text/typescript": "TypeScript program",
  "text/x-python": "Python script",
  "text/x-shellscript": "Shell script",
  "text/calendar": "VCS/ICS calendar",
  "application/json": "JSON document",
  "application/pdf": "PDF document",
  "application/zip": "Zip archive",
  "image/svg+xml": "SVG image",
  "audio/mpeg": "MP3 audio",
  "video/mp4": "MPEG-4 video",
};

export function typeName(node: FsNode): string {
  if (node.type === "dir") return "Folder";
  const mime = node.mime ?? "";
  const [family, kind = ""] = mime.split("/");
  if (NAMES[mime]) return NAMES[mime];
  if (family === "text") return "Text";
  if (["image", "audio", "video"].includes(family!)) return `${kind.replace(/^x-/, "").toUpperCase()} ${family}`;
  return "Binary";
}

export const KINDS = {
  any: "Anything",
  folders: "Folders",
  documents: "Documents",
  pictures: "Pictures",
  music: "Music",
  videos: "Videos",
} as const;
export type Kind = keyof typeof KINDS;

export function isKind(node: FsNode, kind: Kind): boolean {
  const mime = node.mime ?? "";
  if (kind === "any") return true;
  if (kind === "folders") return node.type === "dir";
  if (node.type === "dir") return false;
  if (kind === "documents") return /^text\/|^application\/(pdf|json)$/.test(mime);
  return mime.startsWith({ pictures: "image/", music: "audio/", videos: "video/" }[kind]);
}

/** Search's "When": days back from now, 0 for any time. */
export const AGES: [days: number, label: string][] = [
  [0, "Any time"],
  [1, "Today"],
  [7, "Last 7 days"],
  [30, "Last 30 days"],
  [365, "Last year"],
];
