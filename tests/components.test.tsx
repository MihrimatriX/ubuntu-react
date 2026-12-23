import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useOS } from "../src/os/store";
import { Desktop } from "../src/shell/Desktop";
import { endSession } from "../src/shell/EndSession";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let container: HTMLElement;
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const $$ = (selector: string) => container.querySelectorAll<HTMLElement>(selector);
const click = (el: HTMLElement | null) => act(() => el!.click());

beforeEach(async () => {
  useOS.setState({ windows: [], workspace: 0, notes: [], toasts: [], session: "desktop" });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() => root.render(<Desktop />));
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
});

test("dock opens a window; close button removes it", async () => {
  await click($('[data-dock-app="files"]'));
  expect($$("[data-window]")).toHaveLength(1);
  await click($('[data-window] [aria-label="Close"]'));
  expect($$("[data-window]")).toHaveLength(0);
});

test("minimize keeps the window mounted; dock click cycle restores and re-minimizes it", async () => {
  await click($('[data-dock-app="files"]'));
  const win = $("[data-window]")!;
  await click(win.querySelector<HTMLElement>('[aria-label="Minimize"]'));
  expect(useOS.getState().windows[0]!.minimized).toBe(true);
  expect($("[data-window]")).toBe(win); // same DOM node: app state survives

  await click($('[data-dock-app="files"]'));
  expect(useOS.getState().windows[0]!.minimized).toBe(false);
  await click($('[data-dock-app="files"]'));
  expect(useOS.getState().windows[0]!.minimized).toBe(true);
  expect($$('[data-dock-app="files"] i')).toHaveLength(1); // one running dot
});

test("dock context menu Quit closes every window of the app", async () => {
  await act(() => {
    useOS.getState().openApp("terminal");
    useOS.getState().openApp("terminal");
  });
  expect($$('[data-dock-app="terminal"] i')).toHaveLength(2);
  await act(() => {
    $('[data-dock-app="terminal"]')!.dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, clientX: 10, clientY: 10 }),
    );
  });
  const quit = [...$$('[role="menuitem"]')].find((item) => item.textContent?.includes("Quit"));
  await click(quit!);
  expect(useOS.getState().windows).toHaveLength(0);
});

const button = (label: string) => $(`[aria-label="${label}"]`);
const type = (input: HTMLInputElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

test("app grid: a folder opens in place and search finds apps that are pinned to the dock", async () => {
  await click(button("Show Applications"));
  const tile = (name: string) =>
    [...$$("button")].find((item) => item.textContent === name && !item.closest("[data-dock-app]"))!;
  expect(!!tile("Files")).toBe(false); // in the dock already
  if (!tile("Utilities")) await click(button("Page 2"));
  await click(tile("Utilities"));
  expect($('[role="dialog"]')!.textContent).toContain("Disk Usage Analyzer");
  await click(tile("Logs"));
  expect(useOS.getState().windows.map((win) => win.appId)).toEqual(["logs"]);

  await click(button("Show Applications"));
  await type($(`input[aria-label="Search"]`) as HTMLInputElement, "files");
  await click($("[data-results] button"));
  expect(useOS.getState().windows.map((win) => win.appId)).toEqual(["logs", "files"]);
});

test("opening the calendar takes the banners down but keeps the notification", async () => {
  await act(() => useOS.getState().notify({ title: "Hello" }));
  expect($$('[aria-label="Close notification"]')).toHaveLength(1);
  await click($$("header button")[1]!);
  expect(useOS.getState().toasts).toHaveLength(0);
  expect($$('[aria-label="Close notification"]')).toHaveLength(1); // now in the calendar's list
});

test("power off asks first and can be cancelled", async () => {
  await act(() => endSession("poweroff"));
  expect($('[role="dialog"], [role="alertdialog"]')!.textContent).toContain("power off automatically in 60 seconds");
  await click([...$$("button")].find((item) => item.textContent === "Cancel")!);
  expect(useOS.getState().session).toBe("desktop");
  expect($('[role="dialog"], [role="alertdialog"]')).toBeNull();
});
