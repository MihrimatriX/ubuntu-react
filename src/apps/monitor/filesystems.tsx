// The File Systems page: the desktop's own file system (the VFS kept in localStorage, against its quota)
// and the browser's storage for this site (StorageManager.estimate), with GNOME's usage bars.
import { useEffect, useMemo, useState } from "react";
import { useOS } from "../../os/store";
import { QUOTA_CHARS } from "../../os/storage";
import { formatBytes } from "./model";

type Mount = { device: string; directory: string; type: string; total: number; used: number };

export function FileSystems() {
  const fs = useOS((state) => state.fs);
  // localStorage holds UTF-16, two bytes per character.
  const vfsBytes = useMemo(() => JSON.stringify(fs).length * 2, [fs]);
  const [estimate, setEstimate] = useState<{ quota: number; usage: number } | null>(null);

  useEffect(() => {
    navigator.storage
      ?.estimate?.()
      .then(({ quota = 0, usage = 0 }) => quota && setEstimate({ quota, usage }))
      .catch(() => {});
  }, []);

  const mounts: Mount[] = [
    { device: "/dev/vfs0", directory: "/", type: "localStorage", total: QUOTA_CHARS * 2, used: vfsBytes },
    ...(estimate
      ? [
          {
            device: "/dev/origin",
            directory: "/run/browser",
            type: "StorageManager",
            total: estimate.quota,
            used: estimate.usage,
          },
        ]
      : []),
  ];

  return (
    <div className="min-h-0 flex-1 overflow-auto bg-view">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-view text-left text-xs text-fg-dim">
          <tr className="border-b border-line">
            {["Device", "Directory", "Type", "Total", "Available", "Used"].map((label, index) => (
              <th key={label} className={`px-3 py-1.5 font-normal ${index >= 3 && index < 5 ? "text-right" : ""}`}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {mounts.map((mount) => {
            const percent = mount.total ? Math.min(100, (mount.used / mount.total) * 100) : 0;
            return (
              <tr key={mount.device} className="hover:bg-hover">
                <td className="px-3 py-2">{mount.device}</td>
                <td className="px-3">{mount.directory}</td>
                <td className="px-3">{mount.type}</td>
                <td className="px-3 text-right tabular-nums">{formatBytes(mount.total)}</td>
                <td className="px-3 text-right tabular-nums">{formatBytes(Math.max(0, mount.total - mount.used))}</td>
                <td className="w-1/4 px-3">
                  <div className="flex items-center gap-2">
                    <span className="w-16 shrink-0 text-right tabular-nums">{formatBytes(mount.used)}</span>
                    <div
                      role="meter"
                      aria-label={`${mount.directory} usage`}
                      aria-valuenow={Math.round(percent)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      className="h-2 flex-1 overflow-hidden rounded-full bg-hover"
                    >
                      <div className="h-full rounded-full bg-accent" style={{ width: `${Math.max(percent, 1)}%` }} />
                    </div>
                    <span className="w-10 shrink-0 text-right text-xs text-fg-dim tabular-nums">
                      {Math.round(percent)}%
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
