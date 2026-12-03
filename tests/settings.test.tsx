import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import Settings, { PANELS } from "../src/apps/settings/Settings";
import { useOS } from "../src/os/store";
import type { Win } from "../src/os/windows";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WIN: Win = {
  id: "s1",
  appId: "settings",
  title: "Settings",
  rect: { x: 0, y: 0, w: 900, h: 600 },
  state: "normal",
  minimized: false,
  workspace: 0,
  z: 1,
};

let root: Root;
let container: HTMLElement;
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const button = (text: string | RegExp, scope = container) =>
  [...scope.querySelectorAll<HTMLElement>("button")].find((el) =>
    typeof text === "string" ? el.textContent?.trim() === text : text.test(el.textContent ?? ""),
  );
const click = (el: HTMLElement | null | undefined) => act(() => el!.click());
const title = () => useOS.getState().windows[0]!.title;

async function render(args?: string[]) {
  await act(() =>
    root.render(
      <>
        <div id="hdr-start-s1" />
        <div id="hdr-sidebar-s1" />
        <div id="hdr-end-s1" />
        <Settings windowId="s1" args={args} />
      </>,
    ),
  );
}

beforeEach(() => {
  useOS.setState({ windows: [WIN], workspace: 0 });
  useOS.getState().setSetting("largeText", false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
});

test("sidebar lists Ubuntu 24.04's panels in order, ending with System", () => {
  expect(PANELS.map((panel) => panel.label)).toEqual([
    "Network",
    "Wi-Fi",
    "Bluetooth",
    "Displays",
    "Sound",
    "Power",
    "Multitasking",
    "Appearance",
    "Ubuntu Desktop",
    "Apps",
    "Notifications",
    "Search",
    "Online Accounts",
    "Sharing",
    "Mouse & Touchpad",
    "Keyboard",
    "Color",
    "Printers",
    "Accessibility",
    "Privacy & Security",
    "System",
  ]);
});

test("System opens sub-pages with a back button in the content header", async () => {
  await render();
  await click(button("System", $('nav[aria-label="Settings"]')!));
  expect(title()).toBe("System");
  expect($('#hdr-start-s1 [aria-label="Back"]')).toBeNull();

  await click(button(/^Date & Time/));
  expect(title()).toBe("Date & Time");
  expect(container.textContent).toContain("Time Format");

  await click($('#hdr-start-s1 [aria-label="Back"]'));
  expect(title()).toBe("System");
});

test("legacy deep links still land on the moved pages", async () => {
  await render(["about"]);
  expect(title()).toBe("About");
  expect(container.textContent).toContain("Device Name");
  await render(["background"]);
  expect(title()).toBe("Appearance");
});

test("search is hidden until toggled, filters panels and Enter opens the first match", async () => {
  await render();
  expect($('[aria-label="Search settings"]')).toBeNull();
  await click($('#hdr-sidebar-s1 [aria-label="Search"]'));
  const input = $('[aria-label="Search settings"]') as HTMLInputElement;
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "contrast");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const listed = [...$('nav[aria-label="Settings"]')!.querySelectorAll("button")].map((el) => el.textContent);
  expect(listed).toEqual(["Accessibility"]);
  await act(() => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(title()).toBe("Accessibility");
});

test("Accessibility › Large Text is a real, persisted setting", async () => {
  await render(["accessibility"]);
  await click($('[aria-label="Large Text"]'));
  expect(useOS.getState().settings.largeText).toBe(true);
});

test("Apps › an app shows its details from the registry", async () => {
  await render(["apps"]);
  await click(button("Calculator", $("main")!));
  expect(title()).toBe("Calculator");
  expect(container.textContent).toContain("46.1");
});
