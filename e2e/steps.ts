// Steps the e2e scripts share, all through the real UI: logging in and opening an app by name.
import type { Page } from "playwright-core";

/** From the boot splash to the desktop; any password works. */
export async function logIn(page: Page) {
  await page
    .getByRole("button", { name: /ubuntu/ })
    .first()
    .click({ timeout: 10_000 });
  await page.getByLabel("Password").fill("x");
  await page.keyboard.press("Enter");
  await page.waitForSelector('[aria-label="Dock"]');
}

/** Keeps the page off the network: map tiles, weather and radio stations are not ours to test. */
export const stayLocal = (page: Page) =>
  page.route(
    (url) => /^https?:$/.test(url.protocol) && url.origin !== new URL(page.url()).origin,
    (route) => route.abort(),
  );

/** Closes the welcome banner, which sits over the top center of the screen. */
export async function closeBanners(page: Page) {
  await page.waitForTimeout(300);
  for (const button of await page.getByLabel("Close notification").all()) await button.click();
}

/** Opens an app the way people do: Show Applications, type its name, click the result. */
export async function openApp(page: Page, name: string) {
  await page.getByLabel("Show Applications").click();
  await page.getByPlaceholder("Type to search").fill(name);
  await page.locator("[data-results]").getByRole("button", { name, exact: true }).first().click();
  await page.waitForTimeout(600);
}

/** Opens a folder or file below the home folder by double-clicking through Files. */
export async function openInFiles(page: Page, ...names: string[]) {
  await openApp(page, "Files");
  let path = "/home/ubuntu";
  for (const name of names) {
    path += `/${name}`;
    await page.locator(`[data-window^="files"] [data-path="${path}"]`).dblclick();
    await page.waitForTimeout(400);
  }
}
