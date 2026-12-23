// Nautilus 46's Properties sheet: icon and name on top, then what the item is, where it lives and when it changed.
// Folders count everything inside them; pictures also show their dimensions.
import { useEffect, useState } from "react";
import { contentUrl } from "../../os/blobs";
import { HOME, dirname, walk } from "../../os/fs";
import { fileIcon } from "../../os/icons";
import { useOS } from "../../os/store";
import { PrefGroup, PrefRow } from "../../shell/adw";
import { Dialog, Switch } from "../../shell/chrome";
import { formatSize, type Entry } from "./entries";
import { typeName } from "./types";

const when = (mtime: number) => new Date(mtime).toLocaleString("en-US", { dateStyle: "full", timeStyle: "medium" });

/** "1920 × 1080 pixels" once the picture has loaded. */
function useDimensions(entry: Entry): string {
  const [size, setSize] = useState("");
  const content = entry.node.mime?.startsWith("image/") ? entry.node.content : undefined;
  useEffect(() => {
    if (!content) return;
    const image = new Image();
    image.onload = () => setSize(`${image.naturalWidth} × ${image.naturalHeight} pixels`);
    image.src = contentUrl(content);
  }, [content]);
  return size;
}

export function Properties({
  entry,
  onClose,
  onOpenParent,
}: {
  entry: Entry;
  onClose: () => void;
  onOpenParent: (path: string) => void;
}) {
  const fs = useOS((state) => state.fs);
  const { node, path } = entry;
  const inside = node.type === "dir" ? walk(fs, path) : [];
  const bytes = inside.reduce((sum, item) => sum + (fs[item]!.type === "file" ? fs[item]!.size : 0), node.size);
  const parent = dirname(entry.origin ?? path);
  const dimensions = useDimensions(entry);
  // Files in the Trash have no path of their own to change.
  const canRun = node.type === "file" && !!node.mime?.startsWith("text/") && !entry.origin;
  const rows: [title: string, value: string][] = [
    ...(node.type === "dir"
      ? []
      : ([["Size", `${formatSize(node)} (${node.size.toLocaleString("en-US")} bytes)`]] as [string, string][])),
    ...(dimensions ? ([["Dimensions", dimensions]] as [string, string][]) : []),
    ["Modified", when(node.mtime)],
    ["Permissions", node.type === "dir" ? "Create and Delete Files" : "Read and Write"],
  ];
  return (
    <Dialog title={entry.name} onCancel={onClose} actions={[]}>
      <div className="mb-4 flex flex-col items-center gap-1 text-center text-sm">
        <img src={fileIcon(path, node)} alt="" className="size-24 object-contain" />
        <span className="text-fg-dim">{typeName(node)}</span>
        {node.type === "dir" && (
          <span className="text-fg-dim">
            {inside.length} item{inside.length === 1 ? "" : "s"}, with size{" "}
            {formatSize({ ...node, type: "file", size: inside.length ? bytes - node.size : 0 })}
          </span>
        )}
      </div>
      <div className="max-h-72 overflow-y-auto [&>section]:mt-0">
        <PrefGroup>
          <PrefRow
            title="Parent Folder"
            subtitle={parent.replace(HOME, "Home")}
            onActivate={() => onOpenParent(parent)}
            suffix={<img src={fileIcon(parent, fs[parent] ?? node)} alt="" className="size-6" />}
          />
          {rows.map(([title, value]) => (
            <PrefRow key={title} title={title} subtitle={value} />
          ))}
          {canRun && (
            <PrefRow title="Executable as Program">
              <Switch
                label="Executable as Program"
                checked={!!fs[path]?.exec}
                onChange={(exec) =>
                  useOS.getState().updateFs((current) => ({ ...current, [path]: { ...current[path]!, exec } }))
                }
              />
            </PrefRow>
          )}
        </PrefGroup>
      </div>
    </Dialog>
  );
}
