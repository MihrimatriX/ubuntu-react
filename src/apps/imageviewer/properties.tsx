// Loupe's Image Properties sidebar: location, image size and format, file size, and file dates.
import { useEffect, useState } from "react";
import { contentUrl } from "../../os/blobs";
import { FolderOpen } from "../../os/symbolic";
import { basename, dirname, HOME, type FsNode } from "../../os/fs";
import { formatBytes } from "../../lib/units";

const FORMATS: Record<string, string> = {
  "image/png": "PNG",
  "image/jpeg": "JPEG",
  "image/gif": "GIF",
  "image/svg+xml": "SVG",
  "image/webp": "WebP",
};

/** "~/Pictures" style, as GNOME shows locations under the home folder. */
export const prettyLocation = (path: string) =>
  path === HOME || path.startsWith(`${HOME}/`) ? `~${path.slice(HOME.length)}` : path;

/** Bytes in a data: URL's payload; null for other URLs (which have to be fetched). */
export function dataUrlBytes(url: string): number | null {
  const match = url.match(/^data:[^,]*?(;base64)?,(.*)$/s);
  if (!match) return null;
  if (match[1]) return Math.floor((match[2]!.length * 3) / 4) - (match[2]!.match(/=*$/)?.[0].length ?? 0);
  try {
    return new TextEncoder().encode(decodeURIComponent(match[2]!)).length;
  } catch {
    return match[2]!.length;
  }
}

function Row({ title, value, suffix }: { title: string; value: string; suffix?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-3 py-2">
      <div className="min-w-0 flex-1">
        <div className="text-xs text-fg-dim">{title}</div>
        <div className="break-words text-sm">{value}</div>
      </div>
      {suffix}
    </div>
  );
}

export function Properties({
  path,
  node,
  size,
  onShowInFolder,
}: {
  path: string;
  node: FsNode;
  size: { w: number; h: number };
  onShowInFolder: () => void;
}) {
  const url = contentUrl(node.content ?? "");
  const [bytes, setBytes] = useState<number | null>(() => dataUrlBytes(url));

  useEffect(() => {
    const inline = dataUrlBytes(url);
    setBytes(inline);
    if (inline !== null || !url) return;
    let cancelled = false;
    fetch(url)
      .then((response) => response.blob())
      .then((blob) => !cancelled && setBytes(blob.size))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url]);

  const date = (time: number) => new Date(time).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short" });
  const megapixels = (size.w * size.h) / 1e6;

  return (
    <aside aria-label="Image Properties" className="w-72 shrink-0 overflow-y-auto border-l border-line bg-sidebar p-4">
      <h2 className="mb-1 truncate text-sm font-bold" title={basename(path)}>
        {basename(path)}
      </h2>
      <div className="mt-3 divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
        <Row
          title="Folder"
          value={prettyLocation(dirname(path))}
          suffix={
            <button
              aria-label="Show in Folder"
              title="Show in Folder"
              className="btn btn-flat"
              onClick={onShowInFolder}
            >
              <FolderOpen className="size-4" />
            </button>
          }
        />
      </div>
      <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
        <Row
          title="Image Size"
          value={`${size.w} × ${size.h}${megapixels >= 0.1 ? ` (${megapixels.toFixed(1)} MP)` : ""}`}
        />
        <Row title="Image Format" value={FORMATS[node.mime ?? ""] ?? node.mime ?? "Unknown"} />
        <Row title="File Size" value={bytes === null ? "…" : formatBytes(bytes)} />
      </div>
      <div className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
        <Row title="File Modified" value={date(node.mtime)} />
      </div>
    </aside>
  );
}
