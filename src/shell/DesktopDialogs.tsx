// The dialogs of the desktop icons, above every window: Properties, Compress, Extract To, permanent deletion and
// "Find Files on Desktop". Loaded when the first one opens, because they bring parts of Files along.
import { useState } from "react";
import { CompressDialog } from "../apps/files/CompressDialog";
import { Properties } from "../apps/files/Properties";
import { undoable } from "../apps/files/undo";
import { basename, dirname, emptyTrash, rm } from "../os/fs";
import { openPath } from "../os/launch";
import { tryFs, useOS } from "../os/store";
import { compress, extract } from "../os/transfer";
import { Dialog } from "./chrome";
import { DESKTOP, desktopPaths, labelOf } from "./desktopGrid";
import { FilePicker } from "./FilePicker";

export type DesktopDialog =
  | { kind: "properties" | "compress" | "extract" | "delete"; paths: string[] }
  | { kind: "empty-trash" }
  | { kind: "find"; text: string };

function Find({ text, onSelect, onClose }: { text: string; onSelect: (paths: string[]) => void; onClose: () => void }) {
  const [query, setQuery] = useState(text);
  const { fs, settings } = useOS.getState();
  const matches = (value: string) =>
    value
      ? desktopPaths(fs, settings).filter((path) => labelOf(fs, path).toLowerCase().includes(value.toLowerCase()))
      : [];
  const missing = !!query && !matches(query).length;
  return (
    <Dialog
      title="Find Files on Desktop"
      onCancel={() => {
        onSelect([]);
        onClose();
      }}
      actions={[{ label: "OK", style: "accent", disabled: !matches(query).length, run: onClose }]}
    >
      <input
        autoFocus
        aria-label="File name"
        className={`field w-full ${missing ? "ring-2 ring-[#c01c28]" : ""}`}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          onSelect(matches(e.target.value));
        }}
      />
    </Dialog>
  );
}

export default function DesktopDialogs({
  dialog,
  onSelect,
  onClose,
}: {
  dialog: DesktopDialog;
  onSelect: (paths: string[]) => void;
  onClose: () => void;
}) {
  const fs = useOS((state) => state.fs);
  const content = () => {
    if (dialog.kind === "find") return <Find text={dialog.text} onSelect={onSelect} onClose={onClose} />;
    if (dialog.kind === "empty-trash")
      return (
        <Dialog
          title="Empty All Items From Trash?"
          body="All items in the Trash will be permanently deleted."
          onCancel={onClose}
          actions={[
            {
              label: "Empty Trash",
              style: "danger",
              run: () => {
                undoable(() => tryFs(emptyTrash, "Empty Trash"));
                onClose();
              },
            },
          ]}
        />
      );
    const { paths } = dialog;
    const path = paths[0]!;
    const node = fs[path];
    if (!node) return null;
    switch (dialog.kind) {
      case "properties":
        return (
          <Properties
            entry={{ path, name: labelOf(fs, path), node }}
            onClose={onClose}
            onOpenParent={() => {
              openPath(dirname(path));
              onClose();
            }}
          />
        );
      case "compress":
        return (
          <CompressDialog
            paths={paths}
            onDone={(name) => {
              onClose();
              if (name) void compress(paths, DESKTOP, name).then((archive) => archive && onSelect([archive]));
            }}
          />
        );
      case "extract":
        return (
          <FilePicker
            mode="folder"
            title="Extract To"
            initialDir={DESKTOP}
            onCancel={onClose}
            onPick={(dir) => {
              onClose();
              void extract(path, dir).then(onSelect);
            }}
          />
        );
      case "delete":
        return (
          <Dialog
            title={`Permanently Delete ${paths.length === 1 ? `“${basename(path)}”` : `${paths.length} Items`}?`}
            body="If you delete an item, it will be permanently lost."
            onCancel={onClose}
            actions={[
              {
                label: "Delete",
                style: "danger",
                run: () => {
                  undoable(() => tryFs((next) => paths.reduce((acc, item) => rm(acc, item, true), next), "Delete"));
                  onSelect([]);
                  onClose();
                },
              },
            ]}
          />
        );
    }
  };
  return <div className="fixed inset-0 z-[8500]">{content()}</div>;
}
