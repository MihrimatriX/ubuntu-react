// Real screenshots: one frame of this tab through the browser's screen capture (which asks the user first), cropped
// to a rectangle and saved to ~/Pictures/Screenshots. WebP keeps a picture small enough for the localStorage-backed fs.
import type { Rect } from "../lib/snap";
import { HOME, dirname, mkdir, write } from "./fs";
import { ICONS } from "./icons";
import { openPath } from "./launch";
import { notify, tryFs } from "./store";

const MAX_WIDTH = 1600;
const SETTLE_MS = 350; // the first frames can still show the browser's own prompt closing

export const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia;

/** "Screenshot from 2026-12-23 19-06-53", in local time like GNOME names them. */
export function screenshotName(date: Date): string {
  const two = (value: number) => String(value).padStart(2, "0");
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join("-");
  return `Screenshot from ${day} ${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join("-")}`;
}

async function grab(crop: Rect | null): Promise<string> {
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: "browser" },
    audio: false,
    preferCurrentTab: true,
  } as DisplayMediaStreamOptions);
  try {
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
    // Another screen or window may have been picked in the prompt; our rectangle only makes sense for this tab.
    const ownTab = stream.getVideoTracks()[0]!.getSettings().displaySurface === "browser";
    const ratio = video.videoWidth / innerWidth;
    const area = ownTab && crop ? crop : { x: 0, y: 0, w: innerWidth, h: video.videoHeight / ratio };
    const scale = Math.min(1, MAX_WIDTH / (area.w * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(area.w * ratio * scale);
    canvas.height = Math.round(area.h * ratio * scale);
    canvas
      .getContext("2d")!
      .drawImage(
        video,
        area.x * ratio,
        area.y * ratio,
        area.w * ratio,
        area.h * ratio,
        0,
        0,
        canvas.width,
        canvas.height,
      );
    return canvas.toDataURL("image/webp", 0.85);
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

/** Captures `crop` (or the whole tab), saves it and says so; returns the file's path, or null when it was not taken. */
export async function takeScreenshot(crop: Rect | null): Promise<string | null> {
  let image: string;
  try {
    image = await grab(crop);
  } catch (error) {
    // NotAllowedError is the user pressing Cancel in the browser's prompt: nothing to report.
    if ((error as Error).name !== "NotAllowedError")
      notify({ title: "Screenshot failed", body: "This browser could not capture the screen." });
    return null;
  }
  const path = `${HOME}/Pictures/Screenshots/${screenshotName(new Date())}.webp`;
  if (!tryFs((fs) => write(mkdir(fs, dirname(path), true), path, image), "Screenshot")) return null;
  notify({
    title: "Screenshot captured",
    body: "You can find it in Pictures › Screenshots.",
    icon: ICONS["image-viewer"],
    actions: [{ label: "Show in Files", run: () => openPath(dirname(path)) }],
  });
  return path;
}
