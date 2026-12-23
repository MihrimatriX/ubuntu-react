// Whole-site smoke test (server up; URL defaults to the dev server): opens every app from the App Grid and
// clicks through the shared helpers — pin/unpin (Dock menu + App Details), Bluetooth/Power Mode in Quick
// Settings and Settings, Overview window scaling, autofocused inputs, the Dock trash icon, System Monitor.
import { chromium, type Page } from "playwright-core";
import { launchOptions } from "./browser";
import { logIn, openApp as open, stayLocal } from "./steps";
import { APPS, type AppDef } from "../src/apps/registry";

const check = (ok: unknown, msg: string) => {
  if (!ok) throw new Error(`✗ ${msg}`);
  console.log(`✓ ${msg}`);
};
const browser = await chromium.launch(launchOptions);
const errors: string[] = [];
const newPage = async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.URL ?? "http://localhost:5173");
  await stayLocal(page);
  return page;
};
const newDesktop = async () => {
  const page = await newPage();
  await logIn(page);
  return page;
};
/** Opens the apps one after the other and returns those whose window is there and works. */
const openAll = async (page: Page, apps: AppDef[]) => {
  for (const app of apps) await open(page, app.name);
  check(!(await page.getByText(/has stopped/).count()), `${apps.length} apps opened`);
  const windows = await page
    .locator("[data-window]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("data-window")));
  return apps.filter((app) => windows.some((id) => id?.startsWith(`${app.id}-`)));
};
const page = await newPage();
const settings = () => page.evaluate(() => JSON.parse(localStorage.getItem("ubuntu-react")!).state.settings);
const openApp = (name: string) => open(page, name);
const vfs = () => page.evaluate(() => JSON.parse(localStorage.getItem("ubuntu-react")!).state.fs);
const menuItem = (name: string) => page.getByRole("menuitem", { name, exact: true }).click();

try {
  await page
    .getByRole("button", { name: /ubuntu/ })
    .first()
    .click({ timeout: 8000 });
  check(
    await page.getByLabel("Password").evaluate((input) => input === document.activeElement),
    "password field is autofocused",
  );
  await page.reload();
  await logIn(page);
  check(true, "login works");

  // Bundled icon URLs are content-hashed, so compare against the empty icon instead of matching a file name.
  const dockTrash = page.getByLabel("Trash", { exact: true }).last().locator("img");
  const emptyIcon = await dockTrash.getAttribute("src");
  await page.locator('[data-desktop-path="/home/ubuntu/Desktop/Welcome.txt"]').click({ button: "right" });
  await menuItem("Move to Trash");
  check((await dockTrash.getAttribute("src")) !== emptyIcon, "Dock trash turns full");
  await page.locator('[data-desktop-path$="/localc.desktop"]').dblclick();
  await page.waitForSelector('[data-window^="libreoffice-calc"]');
  check(true, "a launcher on the desktop starts its app");
  await page.locator('[data-window^="libreoffice-calc"]').getByLabel("Close", { exact: true }).first().click();

  await page.getByLabel("System menu").click();
  await page.getByLabel("Bluetooth options").click();
  await menuItem("Pixel 8");
  check((await settings()).btConnected.includes("Pixel 8"), "Quick Settings connects a Bluetooth device");
  await menuItem("Pixel 8");
  check(!(await settings()).btConnected.includes("Pixel 8"), "clicking it again disconnects it");
  await page.getByLabel("Power Mode options").click();
  await menuItem("Power Saver");
  check((await settings()).powerMode === "power-saver", "Quick Settings sets the power mode");
  await page.keyboard.press("Escape");

  await page.locator('[data-dock-app="files"]').click({ button: "right" });
  await menuItem("Unpin");
  check(!(await settings()).pinned.includes("files"), "Dock menu unpins Files");
  await openApp("Files");
  await page.locator('[data-dock-app="files"]').click({ button: "right" });
  await menuItem("Pin to Dock");
  check((await settings()).pinned.includes("files"), "Dock menu pins it back");
  await page.locator('[data-dock-app="app-center"]').dragTo(page.locator('[data-dock-app="firefox"]'));
  check((await settings()).pinned[0] === "app-center", "Dock icons reorder by dragging");
  await page.locator('[data-dock-app="files"]').click({ button: "middle" });
  await page.locator('[data-dock-app="files"]').click();
  const previews = page.getByRole("dialog", { name: "Files windows" }).locator("[data-preview]");
  check((await previews.count()) === 2, "clicking an app with two windows shows their previews");
  await page.keyboard.press("Escape");

  await page.keyboard.press("Control+Alt+t");
  await page.waitForTimeout(600);
  await page.keyboard.press("Control+Shift+Space");
  await page.waitForTimeout(400);
  const transforms = await page.locator("[data-window]").evaluateAll((els) => els.map((el) => el.style.transform));
  check(transforms.length === 3 && transforms.every((t) => t.includes("scale(")), "Overview scales every window");
  await page.keyboard.type("calc");
  check(
    (await page.getByRole("textbox", { name: "Search" }).inputValue()) === "calc",
    "Overview search is autofocused",
  );
  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-window^="calculator"]');
  check(true, "Enter opens the first search result (Calculator)");

  await openApp("Settings");
  await page.getByRole("button", { name: "Bluetooth", exact: true }).click();
  await page.getByRole("button", { name: "Connect" }).first().click();
  check((await settings()).btConnected.length === 1, "Settings › Bluetooth connects a device");
  await page.getByRole("button", { name: "Power", exact: true }).click();
  check(
    await page.getByRole("radio", { name: "Power Saver" }).isChecked(),
    "Settings › Power shows the mode set in Quick Settings",
  );

  // Real screenshot of this tab: the browser's prompt is answered by a launch flag.
  await page.keyboard.press("Control+Alt+s");
  await page.getByRole("radio", { name: "Screen", exact: true }).click();
  await page.getByRole("dialog", { name: "Screenshot" }).getByLabel("Take Screenshot").click();
  await page.getByText("Screenshot captured").first().waitFor();
  const shot = Object.entries(await vfs()).find(([path]) => path.includes("Screenshots/Screenshot from")) as
    [string, { content: string }] | undefined;
  check(
    shot?.[1].content.startsWith("data:image/webp") && shot[1].content.length > 10_000,
    "screenshot tool saves a real picture",
  );

  await openApp("App Center");
  await page.getByRole("textbox", { name: "Search for apps" }).fill("quadrapassel");
  await page.getByRole("button", { name: "Install" }).click();
  await page.locator('[data-window^="app-center"]').getByRole("button", { name: "Open" }).first().waitFor();
  check((await settings()).snaps.includes("quadrapassel"), "App Center installs an app");
  await page.keyboard.press("Control+Alt+t");
  await page.waitForTimeout(700);
  await page.keyboard.type(
    "snap install endeavour && snap install gnome-sound-recorder && gsettings set org.gnome.desktop.interface color-scheme prefer-dark\n",
  );
  await page.waitForTimeout(400);
  check((await settings()).snaps.includes("sound-recorder"), "snap install works in Terminal");
  check((await settings()).theme === "dark", "gsettings switches to the dark style");

  await openApp("System Monitor");
  await page.getByRole("tab", { name: "File Systems" }).click();
  check(await page.getByRole("meter", { name: "/ usage" }).isVisible(), "System Monitor reports VFS usage");

  // This desktop has every app installed by now; it opens the optional ones while two fresh ones share the rest.
  const optional = new Set(["quadrapassel", "sound-recorder", "to-do"]);
  const standard = APPS.filter((app) => !optional.has(app.id));
  const half = Math.ceil(standard.length / 2);
  const opened = await Promise.all([
    openAll(
      page,
      APPS.filter((app) => optional.has(app.id)),
    ),
    newDesktop().then((fresh) => openAll(fresh, standard.slice(0, half))),
    newDesktop().then((fresh) => openAll(fresh, standard.slice(half))),
  ]);
  check(opened.flat().length === APPS.length, `all ${APPS.length} apps open, and none crashed (error boundary)`);
  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join("; ")}` : ""}`);
} finally {
  await browser.close();
}
