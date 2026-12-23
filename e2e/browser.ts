// Browser for the e2e scripts: the installed Google Chrome by default, or any Chromium build via CHROME=/path
// (e.g. in containers without Chrome).
import type { LaunchOptions } from "playwright-core";

/** Answers the screen capture prompt of the screenshot tool with "this tab". */
const CAPTURE = "--auto-accept-this-tab-capture";

export const launchOptions: LaunchOptions = process.env.CHROME
  ? { executablePath: process.env.CHROME, args: ["--no-sandbox", CAPTURE] }
  : { channel: "chrome", args: [CAPTURE] };
