import { expect, test } from "bun:test";
import {
  formatBytes,
  pidOf,
  processes,
  sortProcesses,
  visibleProcesses,
  walkStep,
  type ProcState,
} from "../src/apps/monitor/model";
import type { Win } from "../src/os/windows";

test("walkStep stays within bounds and reverts toward the middle", () => {
  let value = 50;
  for (let i = 0; i < 1000; i++) {
    value = walkStep(value, 10, 40);
    expect(value).toBeGreaterThanOrEqual(10);
    expect(value).toBeLessThanOrEqual(40);
  }
  expect(walkStep(40, 10, 40, () => 0.5)).toBeLessThan(40);
  expect(walkStep(10, 10, 40, () => 0.5)).toBeGreaterThan(10);
});

const win = (id: string, appId: string) => ({ id, appId }) as Win;
const empty = (): ProcState => ({ cpu: new Map(), stopped: new Set(), nice: new Map(), killed: new Set() });

test("processes: apps under their executable names, daemons, and per-process state", () => {
  const state = empty();
  const files = pidOf("files-1");
  state.cpu.set(files, 3.5);
  state.stopped.add(1812);
  state.killed.add(2301);
  state.nice.set(files, 5);
  const list = processes([win("files-1", "files"), win("terminal-1", "terminal")], state, 0);
  const nautilus = list.find((proc) => proc.pid === files)!;
  expect(nautilus).toMatchObject({ name: "nautilus", user: "ubuntu", windowId: "files-1", cpu: 3.5, nice: 5 });
  expect(list.some((proc) => proc.name === "gnome-terminal-server")).toBe(true);
  expect(list.find((proc) => proc.pid === 1812)).toMatchObject({ name: "pipewire", stopped: true, cpu: 0 });
  expect(list.some((proc) => proc.pid === 2301)).toBe(false);

  expect(visibleProcesses(list, "mine", "").every((proc) => proc.user === "ubuntu")).toBe(true);
  expect(visibleProcesses(list, "all", "").some((proc) => proc.user === "root")).toBe(true);
  expect(visibleProcesses(list, "active", "").map((proc) => proc.pid)).toEqual([files]);
  expect(visibleProcesses(list, "all", "naut").map((proc) => proc.name)).toEqual(["nautilus"]);
  expect(visibleProcesses(list, "all", "1812")).toHaveLength(1);
});

test("sorting is stable by PID and reversible", () => {
  const list = processes([], empty(), 0);
  const byName = sortProcesses(list, "name", false).map((proc) => proc.name);
  expect(byName[0]).toBe("cupsd");
  // Two "systemd" (root and user): the lower PID first.
  expect(
    sortProcesses(list, "name", false)
      .filter((proc) => proc.name === "systemd")
      .map((proc) => proc.pid),
  ).toEqual([1, 1801]);
  expect(sortProcesses(list, "memory", true)[0]!.name).toBe("gnome-shell");
});

test("formatBytes uses GNOME's decimal units", () => {
  expect(formatBytes(512)).toBe("512 bytes");
  expect(formatBytes(1500)).toBe("1.5 kB");
  expect(formatBytes(312.6 * 1024 * 1024)).toBe("327.8 MB");
  expect(formatBytes(7.7e9)).toBe("7.7 GB");
});
