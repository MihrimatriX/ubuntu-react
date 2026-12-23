// Initial VFS contents for a fresh install (and "Reset system"). Image files store a URL or data URL
// in `content`; the Image Viewer and wallpaper picker use it directly as an <img> src.
import { HOME, mkdir, write, type Fs } from "./fs";
import { DESKTOP_APPS, withLauncher } from "./launchers";
import { WALLPAPERS, wallpaperFile } from "./wallpapers";

const UBUNTU_LOGO = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 100 100"><circle cx="50" cy="50" r="48" fill="#E95420"/>' +
    '<circle cx="50" cy="50" r="22" fill="none" stroke="#fff" stroke-width="9"/>' +
    '<g fill="#fff"><circle cx="24" cy="50" r="9"/><circle cx="63" cy="27" r="9"/><circle cx="63" cy="73" r="9"/></g></svg>',
)}`;

const README = `Welcome to Ubuntu 24.04 LTS (Noble Numbat) — in your browser!

Everything here runs on a shared virtual file system:
  * Create a file in Terminal:   echo hello > ~/Desktop/hi.txt
  * It shows up in Files and on the Desktop instantly.
  * Double-click it to open it in Text Editor.

Shortcuts: Super (or Ctrl+Shift+Space) opens Activities, Ctrl+Alt+T opens Terminal.
`;

const NOTES = `# Notes

- [x] Boot Ubuntu
- [ ] Try \`neofetch\` in Terminal
- [ ] Change the wallpaper (right-click the desktop)
`;

const HELLO_PY = `def greet(name: str) -> str:
    return f"Hello, {name}!"

print(greet("Ubuntu"))
`;

const WALLPAPER_DIR = `${HOME}/Pictures/Wallpapers`;

/**
 * Built-in pictures are stored by bundled URL, whose hash changes when a release changes the file. Points the ones
 * still in `fs` at this build; `all` also adds missing ones (fresh install, or an upgrade that brings new pictures).
 */
export function refreshWallpapers(fs: Fs, all = false): Fs {
  let next = fs;
  for (const wallpaper of WALLPAPERS) {
    const path = `${WALLPAPER_DIR}/${wallpaperFile(wallpaper)}`;
    const content = fs[path]?.content;
    if (content === wallpaper.url || content?.startsWith("data:")) continue;
    if (content !== undefined || (all && fs[WALLPAPER_DIR])) next = write(next, path, wallpaper.url);
  }
  return next;
}

/** Read by every new terminal, so aliases and variables added here stick. */
const BASHRC = `# ~/.bashrc: executed by bash(1) for non-login shells.

# some more ls aliases
alias ll='ls -alF'
alias la='ls -A'
alias l='ls -CF'

# Add your own aliases and variables below, for example:
# alias update='sudo apt update && sudo apt upgrade'
`;

export function seedFs(): Fs {
  let fs: Fs = { "/": { type: "dir", mtime: Date.now(), size: 4096 } };
  for (const dir of [
    "Desktop",
    "Documents",
    "Downloads",
    "Music",
    "Pictures/Wallpapers",
    "Public",
    "Templates",
    "Videos",
    ".local/share/Trash/files",
    ".local/share/Trash/info",
  ]) {
    fs = mkdir(fs, `${HOME}/${dir}`, true);
  }
  fs = mkdir(fs, "/tmp", true);
  fs = mkdir(fs, "/etc", true);
  fs = write(fs, "/etc/hostname", "ubuntu\n");
  fs = write(
    fs,
    "/etc/os-release",
    'PRETTY_NAME="Ubuntu 24.04.1 LTS"\nNAME="Ubuntu"\nVERSION_ID="24.04"\nVERSION="24.04.1 LTS (Noble Numbat)"\nVERSION_CODENAME=noble\nID=ubuntu\nID_LIKE=debian\nHOME_URL="https://www.ubuntu.com/"\nSUPPORT_URL="https://help.ubuntu.com/"\nUBUNTU_CODENAME=noble\n',
  );
  fs = write(fs, `${HOME}/.bashrc`, BASHRC);
  fs = write(fs, `${HOME}/README.txt`, README);
  fs = write(fs, `${HOME}/Documents/notes.md`, NOTES);
  fs = write(fs, `${HOME}/Documents/hello.py`, HELLO_PY);
  fs = write(fs, `${HOME}/Desktop/Welcome.txt`, README);
  fs = write(fs, `${HOME}/Pictures/ubuntu-logo.svg`, UBUNTU_LOGO);
  return refreshWallpapers(DESKTOP_APPS.reduce(withLauncher, fs), true);
}
