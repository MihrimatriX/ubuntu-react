// Files crossing the desktop's edge: importing from the real computer (a file dialog, or dropping them on a folder or
// the desktop), downloading to it, and packing or unpacking .zip archives inside the VFS.
import { unzip, zip, type ZipEntry } from "../lib/zip";
import { contentBlob, storeBlob } from "./blobs";
import { basename, dirname, extension, mimeOf, mkdir, uniqueName, walk, write, writeBlob, type Fs } from "./fs";
import { notify, tryFs, useOS } from "./store";

/** Text above this size goes to IndexedDB like binary data, to keep it out of localStorage. */
const TEXT_LIMIT = 512 * 1024;

type Incoming = { name: string; blob: Blob; mtime?: number };

/** The text of `blob`, or null when it is binary (or too big to keep as text). */
async function textOf(blob: Blob, mime: string): Promise<string | null> {
  if (blob.size > TEXT_LIMIT || /^(image|audio|video)\/(?!svg)/.test(mime)) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(await blob.arrayBuffer());
    return text.includes("\0") ? null : text;
  } catch {
    return null;
  }
}

/** Stores one file's bytes; the returned change writes it to the VFS. */
async function prepare({ name, blob }: Incoming): Promise<(fs: Fs, path: string) => Fs> {
  const known = mimeOf(name);
  const mime = known === "application/octet-stream" ? blob.type || known : known;
  const text = await textOf(blob, mime);
  // An SVG is an image first: pictures are kept as something <img> can show.
  if (text !== null && mime !== "image/svg+xml")
    return (fs, path) => write(fs, path, text, false, mime === "application/octet-stream" ? "text/plain" : mime);
  const ref = await storeBlob(blob.type === mime ? blob : new Blob([blob], { type: mime }));
  return (fs, path) => writeBlob(fs, path, ref, mime, blob.size);
}

/** Writes files into `dir`; a name with "/" creates the folders on the way. Returns the new top-level paths. */
async function bringIn(dir: string, files: Incoming[], action: string): Promise<string[]> {
  const changes = await Promise.all(files.map(async (file) => ({ file, change: await prepare(file) })));
  const roots = new Map<string, string>();
  const done = tryFs(
    (fs) =>
      changes.reduce((next, { file, change }) => {
        const [top, ...rest] = file.name.split("/");
        if (!roots.has(top!)) roots.set(top!, `${dir}/${uniqueName(next, dir, top!)}`);
        const path = [roots.get(top!)!, ...rest].join("/");
        return change(rest.length ? mkdir(next, dirname(path), true) : next, path);
      }, fs),
    action,
  );
  return done ? [...roots.values()] : [];
}

const failed = (title: string) => (error: unknown) => {
  notify({ title, body: (error as Error).message });
  return [];
};

export const importFiles = (dir: string, files: File[]): Promise<string[]> =>
  bringIn(
    dir,
    files.map((file) => ({ name: file.webkitRelativePath || file.name, blob: file })),
    "Import",
  ).catch(failed("Import failed"));

/** Asks for files with the browser's own dialog and puts them into `dir`. */
export function pickFiles(dir: string, accept = ""): Promise<string[]> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement("input"), { type: "file", multiple: true, accept });
    input.onchange = () => resolve(importFiles(dir, [...(input.files ?? [])]));
    input.oncancel = () => resolve([]);
    input.click();
  });
}

const readAll = async (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => {
  const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
  return batch.length ? [...batch, ...(await readAll(reader))] : [];
};

/** A dropped file, or everything inside a dropped folder, with names relative to the drop. */
async function flatten(entry: FileSystemEntry): Promise<Incoming[]> {
  if (entry.isDirectory) {
    const children = await readAll((entry as FileSystemDirectoryEntry).createReader());
    return (await Promise.all(children.map(flatten))).flat();
  }
  const blob = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
  return [{ name: entry.fullPath.replace(/^\//, ""), blob }];
}

export const hasRealFiles = (data: DataTransfer) => data.types.includes("Files");

/** Imports what was dragged in from the real computer. The entries must be read before the drop event ends. */
export function importDrop(dir: string, data: DataTransfer): Promise<string[]> {
  const entries = [...data.items].map((item) => item.webkitGetAsEntry()).filter((entry) => entry !== null);
  return Promise.all(entries.map(flatten))
    .then((files) => bringIn(dir, files.flat(), "Import"))
    .catch(failed("Import failed"));
}

/** Files and folders below `paths` as archive entries, named relative to each path's own folder. */
async function entriesOf(fs: Fs, paths: string[]): Promise<ZipEntry[]> {
  const all = paths.flatMap((path) => [path, ...walk(fs, path)].map((item) => ({ item, base: dirname(path) })));
  return Promise.all(
    all.map(async ({ item, base }) => {
      const node = fs[item]!;
      const name = item.slice(base === "/" ? 1 : base.length + 1);
      if (node.type === "dir") return { name, data: new Uint8Array(), dir: true, mtime: node.mtime };
      const blob = await contentBlob(node.content ?? "", node.mime ?? "");
      return { name, data: new Uint8Array(await blob.arrayBuffer()), mtime: node.mtime };
    }),
  );
}

/** Saves to the real computer through the browser's downloads; several files or a folder arrive as one zip. */
export async function download(paths: string[]): Promise<void> {
  const { fs } = useOS.getState();
  const node = fs[paths[0] ?? ""];
  if (!node) return;
  const single = paths.length === 1 && node.type === "file";
  try {
    const blob = single
      ? await contentBlob(node.content ?? "", node.mime ?? "")
      : await zip(await entriesOf(fs, paths));
    const url = URL.createObjectURL(blob);
    const name = paths.length === 1 ? basename(paths[0]!) : "Files";
    Object.assign(document.createElement("a"), { href: url, download: single ? name : `${name}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (error) {
    failed("Download failed")(error);
  }
}

/** Packs `paths` into `dir`/`name` and returns the archive's path. */
export async function compress(paths: string[], dir: string, name: string): Promise<string | undefined> {
  const blob = await zip(await entriesOf(useOS.getState().fs, paths));
  return (await bringIn(dir, [{ name, blob }], "Compress").catch(failed("Compress failed")))[0];
}

/**
 * Unpacks an archive next to it (or into `dir`), as Files does: a single item lands there directly, anything else in
 * a folder named after the archive. Returns what was created.
 */
export async function extract(archive: string, dir = dirname(archive)): Promise<string[]> {
  const node = useOS.getState().fs[archive];
  if (!node) return [];
  try {
    const entries = await unzip(await contentBlob(node.content ?? "", node.mime ?? ""));
    // Names are data from outside: absolute paths and ".." must not escape the destination.
    const safe = entries
      .map((entry) => ({
        ...entry,
        name: entry.name
          .split("/")
          .filter((part) => part && !/^\.\.?$/.test(part))
          .join("/"),
      }))
      .filter((entry) => entry.name);
    const tops = new Set(safe.map((entry) => entry.name.split("/")[0]));
    const suffix = extension(archive);
    const folder = tops.size === 1 ? "" : `${basename(archive).slice(0, suffix ? -(suffix.length + 1) : undefined)}/`;
    const created = await bringIn(
      dir,
      safe.filter((entry) => !entry.dir).map((entry) => ({ name: folder + entry.name, blob: new Blob([entry.data]) })),
      "Extract",
    );
    if (!created.length && safe.length) notify({ title: "Extract", body: "The archive only holds empty folders." });
    return created;
  } catch (error) {
    return failed(`Could not extract “${basename(archive)}”`)(error);
  }
}
