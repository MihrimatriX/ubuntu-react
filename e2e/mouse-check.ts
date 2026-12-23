import { chromium } from "playwright-core";
import { launchOptions } from "./browser";
import { closeBanners, logIn, openApp } from "./steps";
// Mouse regression check (dev server up): desktop icon selection/drag, then title bar click/drag/double-click.
const check = (ok: unknown, msg: string) => {
  if (!ok) throw new Error(`✗ ${msg}`);
  console.log(`✓ ${msg}`);
};
const browser = await chromium.launch(launchOptions);
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.goto(process.env.URL ?? "http://localhost:5173");
await logIn(page);
await closeBanners(page);

// Desktop icons: rubber band, group drag, click/Ctrl+click, and the nearest free cell when one is taken.
const icon = (path: string) => page.locator(`[data-desktop-path="${path}"]`);
const [home, welcome] = [icon("/home/ubuntu"), icon("/home/ubuntu/Desktop/Welcome.txt")];
const picked = () => page.locator('[data-desktop-path][aria-pressed="true"]').count();
const box = async (l: typeof home) => (await l.boundingBox())!;
const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
  await page.mouse.up();
};
// Everything but Home and Welcome.txt goes to the Trash, which leaves room for the rest.
const launchers = page.locator('[data-desktop-path$=".desktop"]');
check((await launchers.count()) > 10, "the desktop starts with launchers");
await home.click();
await page.keyboard.press("Control+a");
for (const kept of [home, welcome]) await kept.click({ modifiers: ["Control"] });
await page.keyboard.press("Delete");
check((await launchers.count()) === 0 && (await welcome.count()) === 1, "Delete removes the selected launchers");
await page.mouse.click(700, 500);
const start = await box(home);
const cell = Math.round(start.width) + 4;
await drag({ x: start.x - 200, y: start.y - 250 }, { x: start.x + 60, y: start.y + 60 });
check((await picked()) === 2, "rubber band on empty desktop selects both icons");
await drag({ x: start.x + 45, y: start.y + 30 }, { x: start.x + 45 - 2 * cell, y: start.y + 30 });
check(
  Math.round((await box(home)).x - start.x) === -2 * cell && (await picked()) === 2,
  "dragging a selected icon moves the whole selection",
);
await home.click();
check((await picked()) === 1, "plain click collapses the selection");
await welcome.click({ modifiers: ["Control"] });
check((await picked()) === 2, "Ctrl+click adds to the selection");
await page.mouse.click(700, 500);
const h0 = await box(home);
const w = await box(welcome);
await drag({ x: h0.x + 45, y: h0.y + 30 }, { x: w.x + 25, y: w.y + 30 });
const h1 = await box(home);
check(
  (await box(welcome)).y === w.y &&
    Math.hypot(h1.x - w.x, h1.y - w.y) >= cell - 1 &&
    Math.hypot(h1.x - w.x, h1.y - w.y) < 2 * cell,
  "an icon dropped on another one takes the nearest free cell",
);
await drag({ x: w.x + 45, y: w.y + 30 }, { x: h1.x + 45, y: h1.y + 30 });
check((await welcome.count()) === 0, "a file dropped on a folder moves into it");

await page.locator('[data-dock-app="files"]').click();
const win = page.locator('[data-window^="files"]');
await win.waitFor();
await page.waitForTimeout(400);
// 1. click empty path-bar area -> should enter edit mode (was swallowed by early pointer capture)
const bar = win.locator("[data-pathbar]");
const b = (await bar.boundingBox())!;
await page.mouse.click(b.x + b.width - 4, b.y + b.height / 2);
check(await win.getByLabel("Location").isVisible(), "click on empty path bar opens the location entry");
await page.keyboard.press("Escape");
// 2. drag by title bar moves the window
const before = (await win.boundingBox())!;
const h = (await win.locator("header").boundingBox())!;
const grip = { x: h.x + 60, y: h.y + 20 }; // an empty part of the header bar
await page.mouse.move(grip.x, grip.y);
await page.mouse.down();
await page.mouse.move(grip.x + 100, grip.y + 60, { steps: 8 });
await page.mouse.up();
await page.waitForTimeout(400);
const after = (await win.boundingBox())!;
check(
  Math.round(after.x - before.x) === 100 && Math.round(after.y - before.y) === 60,
  "dragging the title bar moves the window",
);
// 3. double-click title bar maximizes
await page.mouse.dblclick(grip.x + 100, grip.y + 60);
await page.waitForTimeout(400);
check(await win.getByLabel("Restore").isVisible(), "double-click on the title bar maximizes");
await win.getByLabel("Close", { exact: true }).click();

// 4. windows whose tabs sit in the title bar move by the free part of the strip and by a single tab
await openApp(page, "Firefox");
const firefox = page.locator('[data-window^="firefox"]');
for (const [spot, place] of [
  [0.75, "the empty part of its tab strip"],
  [0.1, "its only tab"],
] as const) {
  const from = (await firefox.boundingBox())!;
  const at = { x: from.x + from.width * spot, y: from.y + 20 };
  await drag(at, { x: at.x + 60, y: at.y + 40 });
  await page.waitForTimeout(300);
  const to = (await firefox.boundingBox())!;
  check(Math.round(to.x - from.x) === 60 && Math.round(to.y - from.y) === 40, `Firefox moves when dragged by ${place}`);
}
await browser.close();
