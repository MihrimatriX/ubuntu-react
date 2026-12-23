// Sizes as GNOME shows them (System Monitor, Image Viewer properties).

/** "1.2 MB", "312.6 MB", "2.1 GB": GNOME uses decimal units, or "1.1 MiB" when asked for IEC ones. Input in bytes. */
export function formatBytes(bytes: number, iec = false): string {
  const step = iec ? 1024 : 1000;
  if (bytes < step) return `${Math.round(bytes)} bytes`;
  const units = iec ? ["KiB", "MiB", "GiB", "TiB"] : ["kB", "MB", "GB", "TB"];
  let value = bytes / step;
  let unit = 0;
  while (value >= step && unit < units.length - 1) {
    value /= step;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}

/** "12.3 kB/s", or "98.4 kbit/s" in bits. Input in bytes per second. */
export const formatRate = (bytes: number, bits = false) =>
  bits
    ? `${formatBytes(bytes * 8)
        .replace(/bytes$/, "bit")
        .replace(/B$/, "bit")}/s`
    : `${formatBytes(bytes)}/s`;
