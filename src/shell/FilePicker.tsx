// GTK-style file chooser over the VFS, shown as a sheet inside the calling window: places on the left, a folder list
// on the right. "open" picks an existing file (optionally filtered by MIME, or brought in from the real computer),
// "save" picks a folder + typed name, "folder" picks a folder. Reuses Files' entry logic.
import { useState } from "react";
import { ArrowUp, Plus } from "../os/symbolic";
import { entriesFor, sortEntries } from "../apps/files/entries";
import { HOME, basename, dirname, resolve } from "../os/fs";
import { fileIcon } from "../os/icons";
import { createIn } from "../os/launch";
import { useOS } from "../os/store";
import { pickFiles } from "../os/transfer";

type Props = {
  mode: "open" | "save" | "folder";
  title: string;
  initialDir?: string;
  initialName?: string;
  accept?: (mime: string) => boolean;
  /** Label of the confirm button when "Open", "Save" or "Select" is not what happens. */
  confirmLabel?: string;
  onPick: (path: string) => void;
  onCancel: () => void;
};

const PLACES = ["", "/Desktop", "/Documents", "/Downloads", "/Music", "/Pictures", "/Videos"].map((dir) => HOME + dir);

export function FilePicker({
  mode,
  title,
  initialDir = HOME,
  initialName = "",
  accept,
  confirmLabel = { open: "Open", save: "Save", folder: "Select" }[mode],
  onPick,
  onCancel,
}: Props) {
  const fs = useOS((state) => state.fs);
  const bookmarks = useOS((state) => state.settings.filesBookmarks);
  const [dir, setDir] = useState(fs[initialDir]?.type === "dir" ? initialDir : HOME);
  const [name, setName] = useState(initialName);
  const [selected, setSelected] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const entries = sortEntries(entriesFor(fs, dir, { hidden: false, starred: [] }), "name", false).filter(
    (entry) => entry.node.type === "dir" || (mode !== "folder" && (!accept || accept(entry.node.mime ?? ""))),
  );
  const target = { open: selected, save: name.trim() ? resolve(dir, name.trim()) : null, folder: selected ?? dir }[
    mode
  ];
  const go = (path: string) => {
    setDir(path);
    setSelected(null);
  };
  const confirm = () => {
    if (!target) return;
    if (mode === "save" && fs[target] && !replacing) setReplacing(true);
    else onPick(target);
  };
  const importHere = () =>
    void pickFiles(dir).then((paths) => {
      const usable = paths.find((path) => !accept || accept(useOS.getState().fs[path]?.mime ?? ""));
      if (usable) onPick(usable);
    });

  return (
    <div
      className="absolute inset-0 z-40 grid place-items-center bg-black/40 p-4"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onCancel();
      }}
    >
      <div
        role="dialog"
        aria-label={title}
        className="anim-pop flex h-full max-h-[500px] w-full max-w-[680px] flex-col overflow-hidden rounded-xl bg-window text-fg shadow-2xl"
      >
        <header className="flex items-center gap-2 border-b border-line bg-header p-2">
          <button className="btn" onClick={onCancel}>
            Cancel
          </button>
          <h3 className="flex-1 truncate text-center text-sm font-bold">{title}</h3>
          <button className="btn btn-accent" disabled={!target} onClick={confirm}>
            {replacing ? "Replace" : confirmLabel}
          </button>
        </header>
        {mode === "save" && (
          <label className="flex items-center gap-2 border-b border-line px-3 py-2 text-sm">
            Name
            <input
              autoFocus
              className="field flex-1"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setReplacing(false);
              }}
              onKeyDown={(e) => e.key === "Enter" && confirm()}
            />
          </label>
        )}
        {replacing && (
          <p role="alert" className="border-b border-line bg-accent/15 px-3 py-2 text-sm">
            A file named “{basename(target!)}” already exists. Replacing it will overwrite its content.
          </p>
        )}
        <div className="flex min-h-0 flex-1">
          <nav aria-label="Places" className="flex w-40 shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-1.5">
            {[...PLACES, ...bookmarks]
              .filter((path) => fs[path]?.type === "dir")
              .map((path) => (
                <button
                  key={path}
                  aria-current={path === dir}
                  className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${path === dir ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
                  onClick={() => go(path)}
                >
                  <img src={fileIcon(path, fs[path]!)} alt="" className="size-5" />
                  <span className="truncate">{path === HOME ? "Home" : basename(path)}</span>
                </button>
              ))}
          </nav>
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex items-center gap-2 p-2">
              <button
                aria-label="Parent folder"
                className="btn"
                disabled={dir === "/"}
                onClick={() => go(dirname(dir))}
              >
                <ArrowUp className="size-4" />
              </button>
              <span className="field flex min-w-0 flex-1 items-center truncate">{dir.replace(HOME, "~")}</span>
              {mode === "open" ? (
                <button className="btn" onClick={importHere}>
                  From Your Computer…
                </button>
              ) : (
                <button
                  className="btn"
                  aria-label="New Folder"
                  title="New Folder"
                  onClick={() => {
                    const path = createIn(dir, "dir");
                    if (path) go(path);
                  }}
                >
                  <Plus className="size-4" />
                </button>
              )}
            </div>
            <div role="listbox" className="min-h-0 flex-1 overflow-y-auto bg-view p-1">
              {entries.map((entry) => (
                <button
                  key={entry.path}
                  role="option"
                  aria-selected={selected === entry.path}
                  className={`flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm ${selected === entry.path ? "bg-accent/20" : "hover:bg-hover"}`}
                  onClick={() => {
                    if (entry.node.type === "dir") return go(entry.path);
                    if (mode === "save") setName(entry.name);
                    else setSelected(entry.path);
                  }}
                  onDoubleClick={() => entry.node.type === "file" && mode === "open" && onPick(entry.path)}
                >
                  <img src={fileIcon(entry.path, entry.node)} alt="" className="size-6 object-contain" />
                  <span className="truncate">{entry.name}</span>
                </button>
              ))}
              {!entries.length && (
                <p className="mt-10 text-center text-sm text-fg-dim">
                  {mode === "folder" ? "No folders in here" : "No matching files"}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
