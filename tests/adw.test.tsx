import { afterEach, beforeEach, expect, test } from "bun:test";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useOS } from "../src/os/store";
import type { Win } from "../src/os/windows";
import { MainMenu, ToastOverlay, toast, type ShortcutGroup } from "../src/shell/adw";
import { Dialog } from "../src/shell/chrome";
import { ContextMenu } from "../src/shell/ContextMenu";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const WIN: Win = {
  id: "w1",
  appId: "files",
  title: "Home",
  rect: { x: 0, y: 0, w: 800, h: 600 },
  state: "normal",
  minimized: false,
  workspace: 0,
  z: 1,
};
const SHORTCUTS: ShortcutGroup[] = [{ title: "General", shortcuts: [["Ctrl+F", "Search"]] }];

let root: Root;
let container: HTMLElement;
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const click = (el: HTMLElement | null | undefined) => act(() => el!.click());
const byText = (text: string) =>
  [...container.querySelectorAll<HTMLElement>("button")].find((el) => el.textContent?.includes(text));
const press = (init: KeyboardEventInit) =>
  act(() => {
    document.body.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
  });

beforeEach(async () => {
  useOS.setState({ windows: [WIN], workspace: 0, menu: null });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(() =>
    root.render(
      <>
        <div id="hdr-end-w1" />
        <main>
          <MainMenu windowId="w1" appId="files" shortcuts={SHORTCUTS} />
          <ToastOverlay windowId="w1" />
        </main>
        <ContextMenu />
      </>,
    ),
  );
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
});

test("☰ opens a themed popover ending with Keyboard Shortcuts and About", async () => {
  await click($('#hdr-end-w1 [aria-label="Main Menu"]'));
  const items = [...container.querySelectorAll('[role="menu"] [role="menuitem"]')].map((el) => el.textContent);
  expect(items).toEqual(["Keyboard ShortcutsCtrl+?", "About Files"]);
  expect(useOS.getState().menu?.popover).toBe(true);
});

test("About shows the app's name, developer and Ubuntu 24.04 version", async () => {
  await click($('[aria-label="Main Menu"]'));
  await click(byText("About Files"));
  const dialog = $('[role="dialog"][aria-label="About Files"]')!;
  expect(dialog.textContent).toContain("The GNOME Project");
  expect(dialog.textContent).toContain("46.2");
  await click(dialog.querySelector<HTMLElement>('[aria-label="Close"]'));
  expect($('[aria-label="About Files"]')).toBeNull();
});

test("Ctrl+? opens the shortcuts window only while the window has focus; Esc closes it", async () => {
  await press({ key: "?", ctrlKey: true, shiftKey: true, code: "Slash" });
  const sheet = $('[role="dialog"][aria-label="Shortcuts"]')!;
  expect(sheet.textContent).toContain("Search");
  await act(() => {
    sheet.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect($('[aria-label="Shortcuts"]')).toBeNull();

  await act(() => useOS.setState({ windows: [{ ...WIN, minimized: true }] }));
  await press({ key: "?", ctrlKey: true, shiftKey: true, code: "Slash" });
  expect($('[aria-label="Shortcuts"]')).toBeNull();
});

test("F10 opens the main menu", async () => {
  await press({ key: "F10" });
  expect(useOS.getState().menu?.items.at(-1)).toMatchObject({ label: "About Files" });
});

test("a toast replaces the previous one and its action runs once", async () => {
  let undone = 0;
  await act(() => {
    toast("w1", "First");
    toast("w1", "“a.txt” moved to Trash", { label: "Undo", run: () => undone++ });
  });
  expect($('[role="status"]')!.textContent).toContain("moved to Trash");
  expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
  await click(byText("Undo"));
  expect(undone).toBe(1);
  expect($('[role="status"]')).toBeNull();
});

test("alert dialog: Enter in an entry runs the last enabled response", async () => {
  let created = "";
  await act(() =>
    root.render(
      <Dialog
        title="New Folder"
        onCancel={() => {}}
        actions={[{ label: "Create", style: "accent", run: () => (created = "yes") }]}
      >
        <input aria-label="Folder name" />
      </Dialog>,
    ),
  );
  await act(() => {
    $('[aria-label="Folder name"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  expect(created).toBe("yes");
});
