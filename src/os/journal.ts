// The session's journal, as journald would keep it: boot messages, then real events recorded by watching the store
// (apps started and closed, notifications, locking, network and Bluetooth changes). Read by Logs and `journalctl`.
// In memory only: it starts empty at every page load, like the current boot's log.
import { create } from "zustand";
import { appById } from "../apps/registry";
import { useOS, type OSState } from "./store";

export type LogEntry = {
  id: number;
  time: number;
  source: "kernel" | "systemd" | "gnome-shell" | "NetworkManager" | "bluetoothd" | "snapd" | "sudo";
  message: string;
  important?: boolean;
};

/** The process behind each sender, where it is a running one (the ids System Monitor lists). */
export const PIDS: Partial<Record<LogEntry["source"], number>> = {
  systemd: 1,
  NetworkManager: 812,
  snapd: 845,
  "gnome-shell": 1987,
};

const LIMIT = 500;
let counter = 0;

export const useJournal = create<{ entries: LogEntry[] }>(() => ({ entries: [] }));

export function log(source: LogEntry["source"], message: string, important = false) {
  const entry = { id: ++counter, time: Date.now(), source, message, important };
  useJournal.setState(({ entries }) => ({ entries: [...entries, entry].slice(-LIMIT) }));
}

const newItems = <T extends { id: unknown }>(next: T[], previous: T[]) =>
  next.filter((item) => !previous.some((other) => other.id === item.id));

/** Logs what changed between two store states. */
export function record(next: OSState, previous: OSState) {
  if (next.windows !== previous.windows) {
    for (const win of newItems(next.windows, previous.windows))
      log("systemd", `Started app-${win.appId}.scope - ${appById(win.appId)?.name ?? win.appId}.`);
    for (const win of newItems(previous.windows, next.windows))
      log("systemd", `app-${win.appId}.scope: Deactivated successfully.`);
  }
  if (next.notes !== previous.notes)
    for (const note of newItems(next.notes, previous.notes))
      log("gnome-shell", `Notification: ${note.title}`, /fail|could not|almost full/i.test(note.title));
  if (next.locked !== previous.locked) log("gnome-shell", next.locked ? "Screen locked" : "Screen unlocked");
  if (next.session !== previous.session && next.session === "desktop")
    log("systemd", "Reached target graphical-session.target - Current graphical user session.");
  if (next.settings === previous.settings) return;
  const { wifi, wifiNetwork, bluetooth, snaps } = next.settings;
  if (wifi !== previous.settings.wifi || wifiNetwork !== previous.settings.wifiNetwork)
    log(
      "NetworkManager",
      wifi ? `device (wlp2s0): Activation: successful, connected to "${wifiNetwork}"` : "WiFi disabled",
    );
  if (bluetooth !== previous.settings.bluetooth)
    log("bluetoothd", bluetooth ? "Controller powered on" : "Controller powered off");
  for (const id of snaps) if (!previous.settings.snaps.includes(id)) log("snapd", `Installed snap "${id}"`);
  for (const id of previous.settings.snaps) if (!snaps.includes(id)) log("snapd", `Removed snap "${id}"`);
}

/** Writes the boot messages and starts recording; returns the unsubscribe function. */
export function startJournal() {
  log("kernel", "Linux version 6.8.0-45-generic (buildd@lcy02-amd64-115) (x86_64-linux-gnu-gcc-13)");
  log("kernel", `smp: Brought up 1 node, ${navigator.hardwareConcurrency || 4} CPUs`);
  log("systemd", "Hostname set to <ubuntu>.");
  log("systemd", "Started gdm.service - GNOME Display Manager.");
  return useOS.subscribe(record);
}
