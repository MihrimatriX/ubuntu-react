// Sizes as GNOME shows them (System Monitor, Image Viewer properties).

/** "1.2 MB", "312.6 MB", "2.1 GB" — GNOME uses decimal units. Input in bytes. */
export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${Math.round(bytes)} bytes`;
  const units = ["kB", "MB", "GB", "TB"];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return `${value.toFixed(1)} ${units[unit]}`;
}
