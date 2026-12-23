// Dev helper (not part of the app): logs in through the real UI with the installed Chrome and saves a
// screenshot per scene into e2e/shots, for visual review against Ubuntu 24.04. Usage: bun e2e/shot.ts [scene...]
// DIR, SIZE (WxH) and EXT (png/jpg) override the output folder, viewport and format, e.g. for docs/screenshots.
// Scenes are independent, so JOBS of them (4 by default) run at a time, each in its own browser context.
import { chromium, type Page } from "playwright-core";
import { launchOptions } from "./browser";
import { closeBanners, logIn, openApp, openInFiles } from "./steps";

const URL = process.env.URL ?? "http://localhost:5173";
const DIR = process.env.DIR ?? "e2e/shots";
const [WIDTH, HEIGHT] = (process.env.SIZE ?? "1440x900").split("x").map(Number);
const EXT = process.env.EXT ?? "png";
const JOBS = Number(process.env.JOBS ?? 4);

const setDark = async (page: Page) => {
  await page.getByLabel("System menu").click();
  await page.getByText("Dark Style").click();
  await page.keyboard.press("Escape");
};
const settingsPage = async (page: Page, name: string) => {
  await openApp(page, "Settings");
  await page.getByRole("button", { name, exact: true }).click();
};

/** Optional apps come from the App Center; the terminal is the quickest way to get one. */
const install = async (page: Page, snap: string) => {
  await page.keyboard.press("Control+Alt+t");
  await page.waitForTimeout(900);
  await page.keyboard.type(`snap install ${snap} && exit\n`);
  await page.waitForTimeout(1500);
};

/** A few seconds of a slowly moving wallpaper, recorded in the page, so that no video has to be kept in the repo. */
const recordClip = async (page: Page) => {
  const wallpaper = Buffer.from(await Bun.file("public/wallpapers/monument-valley.webp").arrayBuffer());
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/webp;base64,${data}`;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: 1280, height: 720 });
    const paint = canvas.getContext("2d")!;
    const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/webm" });
    const parts: Blob[] = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.start(100);
    for (let i = 0; i < 90; i++) {
      paint.drawImage(image, -i, -i / 2, 1440, 810);
      await new Promise((next) => setTimeout(next, 33));
    }
    await new Promise((done) => {
      recorder.onstop = done;
      recorder.stop();
    });
    return Array.from(new Uint8Array(await new Blob(parts).arrayBuffer()));
  }, wallpaper.toString("base64"));
};

const SCENES: Record<string, (page: Page) => Promise<void>> = {
  desktop: async () => {},
  desktopicons: async (page) => {
    await page.keyboard.press("Control+Alt+t");
    await page.waitForTimeout(900);
    await page.keyboard.type("cd ~/Desktop; mkdir Projects Photos; touch todo.txt report.md build.sh; exit\n");
    await page.waitForTimeout(900);
    await page.mouse.click(620, 330, { button: "right" });
    await page.getByRole("menuitem", { name: "Arrange By…" }).hover();
  },
  quick: async (page) => {
    await page.getByLabel("System menu").click();
  },
  calendar: async (page) => {
    await page.locator("header button").nth(1).click();
  },
  overview: async (page) => {
    await openApp(page, "Terminal");
    await openApp(page, "Files");
    await page.getByLabel("Activities").click();
  },
  grid: async (page) => {
    await page.getByLabel("Show Applications").click();
  },
  folder: async (page) => {
    await page.getByLabel("Show Applications").click();
    await page.getByRole("button", { name: "Utilities" }).click();
  },
  files: (page) => openApp(page, "Files"),
  terminal: async (page) => {
    await openApp(page, "Terminal");
    await page.keyboard.type("neofetch\n");
  },
  editor: async (page) => {
    await openInFiles(page, "Documents", "notes.md");
  },
  firefox: (page) => openApp(page, "Firefox"),
  calculator: async (page) => {
    await openApp(page, "Calculator");
    await page.keyboard.type("12*(3+4)\n");
  },
  viewer: async (page) => {
    await openInFiles(page, "Pictures", "Wallpapers");
    await page.locator('[data-path$=".webp"]').first().dblclick();
    await page.waitForTimeout(1000);
    await page.keyboard.press("Alt+Enter");
  },
  videos: async (page) => {
    const clip = Buffer.from(await recordClip(page));
    await openApp(page, "Videos");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add Local Video…" }).last().click();
    await (await chooser).setFiles([{ name: "Monument Valley.webm", mimeType: "video/webm", buffer: clip }]);
    await page.waitForTimeout(1200);
    await page.mouse.move(640, 420);
  },
  settings: (page) => openApp(page, "Settings"),
  appearance: (page) => settingsPage(page, "Appearance"),
  ubuntudesktop: (page) => settingsPage(page, "Ubuntu Desktop"),
  monitor: async (page) => {
    await openApp(page, "System Monitor");
    await page.getByRole("tab", { name: "Resources" }).click();
    await page.waitForTimeout(3000);
  },
  mines: async (page) => {
    await openApp(page, "Mines");
    await page.getByRole("button", { name: /16 × 16/ }).click();
    await page
      .getByRole("gridcell")
      .nth(8 * 16 + 8)
      .click();
  },
  sudoku: async (page) => {
    await openApp(page, "Sudoku");
    await page.getByRole("button", { name: "Easy" }).click();
  },
  clocks: (page) => openApp(page, "Clocks"),
  calendarapp: (page) => openApp(page, "Calendar"),
  thunderbird: async (page) => {
    await openApp(page, "Thunderbird Mail");
    await page.getByRole("option").first().click();
  },
  writer: async (page) => {
    await openApp(page, "LibreOffice Writer");
    await page.getByRole("textbox", { name: "Document" }).waitFor();
    await page.getByLabel("Paragraph Style").selectOption({ label: "Title" });
    await page.keyboard.type("Trip to Ankara\n");
    await page.getByLabel("Paragraph Style").selectOption({ label: "Heading 1" });
    await page.keyboard.type("What to see\n");
    await page.keyboard.type("Two days are enough for the old town and the museums. ");
    await page.keyboard.press("Control+b");
    await page.keyboard.type("Buy the train tickets early.");
    await page.keyboard.press("Control+b");
    await page.keyboard.press("Enter");
    await page.keyboard.press("F12");
    await page.keyboard.type("Ankara Castle\nMuseum of Anatolian Civilizations\nHamamönü");
  },
  calc: async (page) => {
    await openApp(page, "LibreOffice Calc");
    await page.getByRole("grid").waitFor();
    await page.waitForTimeout(400);
    const rows = [
      ["Item", "Price", "Count", "Total"],
      ["Train", "$38.50", "2", "=B2*C2"],
      ["Hotel", "$74.00", "2", "=B3*C3"],
      ["Museum", "$12.00", "2", "=B4*C4"],
      ["Total", "", "", "=SUM(D2:D4)"],
    ];
    // Tab moves on; Enter then goes back to the column the row started in.
    for (const row of rows) {
      for (const [index, value] of row.entries()) {
        if (index) await page.keyboard.press("Tab");
        await page.keyboard.type(value);
      }
      await page.keyboard.press("Enter");
    }
    await page.getByLabel("Name Box").fill("A1:D1");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+b");
    await page.getByLabel("Name Box").fill("D5");
    await page.keyboard.press("Enter");
  },
  rhythmbox: async (page) => {
    await openApp(page, "Rhythmbox");
    await page.getByRole("button", { name: "Radio" }).first().click();
  },
  weather: async (page) => {
    await openApp(page, "Weather");
    await page.waitForTimeout(2500);
  },
  maps: async (page) => {
    await openApp(page, "Maps");
    await page.waitForTimeout(3000);
  },
  camera: async (page) => {
    await openApp(page, "Camera");
    await page.waitForTimeout(2500);
  },
  todo: async (page) => {
    await install(page, "endeavour");
    await openApp(page, "To Do");
    for (const task of ["Buy milk", "Call Ann", "Book the train"]) await page.keyboard.type(`${task}\n`);
  },
  recorder: async (page) => {
    await install(page, "gnome-sound-recorder");
    await openApp(page, "Sound Recorder");
  },
  solitaire: (page) => openApp(page, "AisleRiot Solitaire"),
  mahjongg: (page) => openApp(page, "Mahjongg"),
  quadrapassel: async (page) => {
    await install(page, "quadrapassel");
    await openApp(page, "Quadrapassel");
    await page.keyboard.press("Enter");
    for (const key of ["ArrowLeft", "ArrowLeft", "Space", "ArrowRight", "Space"]) await page.keyboard.press(key);
  },
  appcenter: (page) => openApp(page, "App Center"),
  updater: (page) => openApp(page, "Software Updater"),
  help: (page) => openApp(page, "Help"),
  characters: (page) => openApp(page, "Characters"),
  diskusage: async (page) => {
    await openApp(page, "Disk Usage Analyzer");
    await page.getByRole("button", { name: /\/home\/ubuntu/ }).click();
  },
  logs: (page) => openApp(page, "Logs"),
  dockmenu: async (page) => {
    await page.locator('[data-dock-app="files"]').click({ button: "right" });
  },
  deskmenu: async (page) => {
    await page.mouse.click(900, 500, { button: "right" });
  },
  dark: async (page) => {
    await setDark(page);
    await openApp(page, "Files");
    await openApp(page, "Settings");
  },
  quickdark: async (page) => {
    await setDark(page);
    await page.getByLabel("System menu").click();
  },
  lock: async (page) => {
    await page.keyboard.press("Control+Alt+L");
  },
  poweroff: async (page) => {
    await page.getByLabel("System menu").click();
    await page.getByLabel("Power Off / Log Out").click();
    await page
      .getByText(/^Power Off/)
      .last()
      .click();
  },
  wifimenu: async (page) => {
    await page.getByLabel("System menu").click();
    await page.getByLabel("Wi-Fi options").click();
  },
  winmenu: async (page) => {
    await openApp(page, "Text Editor");
    await page.locator("[data-window] header").click({ button: "right", position: { x: 300, y: 20 } });
  },
  filesearch: async (page) => {
    await openApp(page, "Files");
    await page.keyboard.type("no");
  },
};

const browser = await chromium.launch(launchOptions);
const queue = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(SCENES);
let failed = 0;

async function shoot(name: string) {
  // A fixed time zone, because Weather starts with its city.
  const context = await browser.newContext({
    viewport: { width: WIDTH!, height: HEIGHT! },
    timezoneId: "Europe/London",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on("pageerror", (error) => console.log(`[${name}] pageerror: ${error.message}`));
  page.on("console", (msg) => msg.type() === "error" && console.log(`[${name}] console: ${msg.text().slice(0, 200)}`));
  try {
    await page.goto(URL);
    await logIn(page);
    await closeBanners(page);
    await SCENES[name]!(page);
  } catch (error) {
    failed++;
    console.log(`[${name}] ${String(error).split("\n").slice(0, 3).join(" ")}`);
  }
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${DIR}/${name}.${EXT}`, quality: EXT === "jpg" ? 85 : undefined });
  await context.close();
}

await Promise.all(
  Array.from({ length: JOBS }, async () => {
    for (let name = queue.shift(); name; name = queue.shift()) await shoot(name);
  }),
);
await browser.close();
process.exit(failed ? 1 : 0);
