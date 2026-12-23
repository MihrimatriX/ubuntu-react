// What Videos plays: which files count, their order in the grid and in a folder, and times as "1:05".
import { HOME, type Fs, type FsNode } from "../../os/fs";

export const isMedia = (node: FsNode | undefined) => /^(audio|video)\//.test(node?.mime ?? "");

/** Every video and song in the home folder: videos first, newest first. */
export const mediaFiles = (fs: Fs): string[] =>
  Object.keys(fs)
    .filter((path) => path.startsWith(`${HOME}/`) && !path.includes("/.") && isMedia(fs[path]))
    .sort((a, b) => {
      const isAudio = (path: string) => Number(fs[path]!.mime!.startsWith("audio/"));
      return isAudio(a) - isAudio(b) || fs[b]!.mtime - fs[a]!.mtime;
    });

/** The file `step` places after `path` in its folder, or undefined at either end. */
export const neighbour = (siblings: string[], path: string, step: number): string | undefined =>
  siblings[siblings.indexOf(path) + step];

/** "0:05", "12:34", "1:02:03". */
export function formatPosition(seconds: number): string {
  const whole = Math.floor(seconds);
  const pad = (value: number) => String(value).padStart(2, "0");
  const [hours, minutes] = [Math.floor(whole / 3600), Math.floor(whole / 60) % 60];
  return hours ? `${hours}:${pad(minutes)}:${pad(whole % 60)}` : `${minutes}:${pad(whole % 60)}`;
}
