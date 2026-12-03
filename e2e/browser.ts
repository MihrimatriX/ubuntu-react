// Browser for the e2e scripts: the installed Google Chrome by default, or any Chromium build via CHROME=/path
// (e.g. in containers without Chrome).
import type { LaunchOptions } from "playwright-core";

export const launchOptions: LaunchOptions = process.env.CHROME
  ? { executablePath: process.env.CHROME, args: ["--no-sandbox"] }
  : { channel: "chrome" };
