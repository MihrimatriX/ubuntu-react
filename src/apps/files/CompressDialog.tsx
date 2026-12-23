// "Compress…" in Files and on the desktop: names the archive.
import { useState } from "react";
import { basename, extension } from "../../os/fs";
import { Dialog } from "../../shell/chrome";

export function CompressDialog({ paths, onDone }: { paths: string[]; onDone: (name?: string) => void }) {
  const suggestion =
    paths.length === 1 ? basename(paths[0]!).replace(new RegExp(`\\.${extension(paths[0]!)}$`, "i"), "") : "Archive";
  const [name, setName] = useState(suggestion || "Archive");
  const valid = !!name.trim() && !name.includes("/");
  return (
    <Dialog
      title="Compress Files"
      onCancel={() => onDone()}
      actions={[{ label: "Create", style: "accent", disabled: !valid, run: () => onDone(`${name.trim()}.zip`) }]}
    >
      <label className="flex items-center gap-2 text-sm">
        <span className="text-fg-dim">Archive name</span>
        <input
          autoFocus
          className="field min-w-0 flex-1"
          value={name}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setName(e.target.value)}
        />
        <b>.zip</b>
      </label>
    </Dialog>
  );
}
