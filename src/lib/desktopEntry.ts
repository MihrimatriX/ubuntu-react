// Launchers: the .desktop files that put an app's icon on the desktop. As on a real install one starts its app only
// after "Allow Launching" (kept as the executable flag); until then it is a plain text file with its own name.
export const LAUNCHER_MIME = "application/x-desktop";

type Launcher = { mime?: string; exec?: boolean; content?: string };

/** One key of the file's [Desktop Entry] group. */
export const entryField = (node: Launcher, key: string) =>
  (node.content ?? "").match(new RegExp(`^${key}=(.*)$`, "m"))?.[1]?.trim();

/** A launcher that is allowed to start its app. */
export const isTrusted = (node: Launcher | undefined): boolean => node?.mime === LAUNCHER_MIME && !!node.exec;

export const entryText = (entry: { name: string; comment: string; command: string; icon: string }) =>
  `[Desktop Entry]
Type=Application
Name=${entry.name}
Comment=${entry.comment}
Exec=${entry.command}
Icon=${entry.icon}
Terminal=false
`;
