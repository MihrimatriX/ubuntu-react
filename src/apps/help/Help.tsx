// Help (Yelp) with a short Ubuntu Desktop Guide: topics on the home page, one article each, history and search.
// Articles describe this desktop, so every shortcut comes from the live table in os/keyboard.ts.
import { useState, type ReactNode } from "react";
import { SHORTCUTS } from "../../os/keyboard";
import { ChevronLeft, ChevronRight, Search } from "../../os/symbolic";
import { useOS } from "../../os/store";
import { Keys, MainMenu, StatusPage } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";

const Open = ({ app, args, children }: { app: string; args?: string[]; children: ReactNode }) => (
  <button className="text-accent hover:underline" onClick={() => useOS.getState().openApp(app, { args })}>
    {children}
  </button>
);

type Topic = { id: string; title: string; summary: string; body: ReactNode };

const TOPICS: Topic[] = [
  {
    id: "desktop",
    title: "Visual overview of Ubuntu",
    summary: "The top bar, the dock, the Activities overview and the app grid.",
    body: (
      <>
        <p>
          The <b>top bar</b> holds the workspace indicator on the left, the clock with notifications and the calendar in
          the middle, and the system menu on the right.
        </p>
        <p>
          The <b>dock</b> shows your favorite and running apps. A dot beside an icon stands for each open window.
          Right-click an icon to pin it, open a new window or quit the app.
        </p>
        <p>
          Click the workspace indicator to open the <b>Activities overview</b>, where you can switch windows and
          workspaces or just start typing to search. The Ubuntu logo at the end of the dock shows all apps.
        </p>
      </>
    ),
  },
  {
    id: "shortcuts",
    title: "Useful keyboard shortcuts",
    summary: "Get around the desktop using the keyboard.",
    body: (
      <>
        <p>
          The browser or your own system may use some of these first. The second combination always works; in full
          screen most of the first ones do too.
        </p>
        <table className="w-full">
          <tbody>
            {SHORTCUTS.map(({ keys, alt, label }) => (
              <tr key={label} className="border-b border-line">
                <td className="py-2 pr-3">{label}</td>
                <td className="py-2 pr-3">
                  <Keys combo={keys} />
                </td>
                <td className="py-2">{alt && <Keys combo={alt} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    ),
  },
  {
    id: "windows",
    title: "Windows and workspaces",
    summary: "Move, tile and organize your windows.",
    body: (
      <>
        <p>
          Drag a window by its title bar. Drop it on the left or right edge to fill half of the screen, or at the top to
          maximize it. Double-clicking the title bar maximizes it as well.
        </p>
        <p>
          <b>F11</b> shows a window in full screen; move the pointer to the top edge to reach its header bar.
        </p>
        <p>
          There is always one empty workspace at the end. Drag a window onto a workspace in the overview to move it
          there.
        </p>
      </>
    ),
  },
  {
    id: "desktop-icons",
    title: "Icons on the desktop",
    summary: "Move, sort and arrange the files on your desktop.",
    body: (
      <>
        <p>
          The desktop starts with a launcher for many apps: double-click one to open it. To add another, right-click an
          app in the dock or in the app grid and choose <b>Add to Desktop</b>. Icons that you do not need can go to the
          Trash; the apps stay installed.
        </p>
        <p>
          Icons snap to a grid. Drag them around, into a folder, a Files window or the Trash; drag across empty space to
          select several. The arrow keys move between them, and typing finds one by name.
        </p>
        <p>
          Right-click the desktop to create files, to sort the icons with <b>Arrange By…</b> or to keep them arranged.
          Files in your <b>Templates</b> folder are offered under New Document.
        </p>
        <p>
          <Open app="settings" args={["ubuntu-desktop"]}>
            Settings › Ubuntu Desktop
          </Open>{" "}
          changes their size and the corner where new ones appear.
        </p>
      </>
    ),
  },
  {
    id: "files",
    title: "Files, folders and search",
    summary: "Browse, copy, rename and delete files.",
    body: (
      <>
        <p>
          Open <Open app="files">Files</Open> and start typing to search the current folder. Deleted files go to the
          Trash, and <b>Ctrl+Z</b> undoes the last action.
        </p>
        <p>
          <Open app="disk-usage">Disk Usage Analyzer</Open> shows which folders take the most space. Everything is kept
          in this browser: about 5 MB for text files, while pictures, music, videos and documents you bring in are
          stored apart and do not count towards that.
        </p>
      </>
    ),
  },
  {
    id: "apps",
    title: "Install and remove apps",
    summary: "Add more software with App Center or the terminal.",
    body: (
      <>
        <p>
          <Open app="app-center">App Center</Open> lists everything that is available. Installed apps appear in the app
          grid right away and can be uninstalled from their page.
        </p>
        <p>
          In a <Open app="terminal">Terminal</Open>, <code>snap install quadrapassel</code> and{" "}
          <code>snap remove quadrapassel</code> do the same.
        </p>
      </>
    ),
  },
  {
    id: "office",
    title: "Documents and spreadsheets",
    summary: "Write letters and calculate with LibreOffice.",
    body: (
      <>
        <p>
          <Open app="libreoffice-writer">LibreOffice Writer</Open> edits text documents (<b>.odt</b>) with styles,
          lists, tables and pictures. <Open app="libreoffice-calc">LibreOffice Calc</Open> edits spreadsheets (
          <b>.ods</b>) and comma-separated files (<b>.csv</b>), with several sheets and formulas such as{" "}
          <code>=SUM(A1:A9)</code>.
        </p>
        <p>
          Both save into your home folder. To take a file to your own computer, right-click it in{" "}
          <Open app="files">Files</Open> and choose <b>Download to Your Computer</b>.
        </p>
      </>
    ),
  },
  {
    id: "online",
    title: "What uses the internet",
    summary: "Weather, maps, radio and mail.",
    body: (
      <>
        <p>
          <Open app="weather">Weather</Open> asks Open-Meteo for the forecast of your time zone's city and of the places
          you add, and <Open app="maps">Maps</Open> loads its pictures from OpenStreetMap. The radio stations in{" "}
          <Open app="rhythmbox">Rhythmbox</Open> come straight from the broadcasters. Nothing is requested before you
          open one of these apps.
        </p>
        <p>
          <Open app="thunderbird">Thunderbird</Open> has no mail server: messages to yourself arrive, all others come
          back.
        </p>
      </>
    ),
  },
  {
    id: "scripts",
    title: "Write a script",
    summary: "Automate steps in the terminal with bash.",
    body: (
      <>
        <p>
          Save commands in a text file that starts with <code>#!/bin/bash</code>, turn on <b>Executable as Program</b>{" "}
          in its Properties (or run <code>chmod +x</code>), then choose <b>Run as a Program</b> from its menu.
        </p>
        <p>
          Variables, <code>if</code>, <code>for</code>, <code>while</code>, <code>case</code>, functions,{" "}
          <code>read</code> and pipes work as in bash. <b>Ctrl+C</b> stops a script, and <code>man</code> explains a
          command.
        </p>
      </>
    ),
  },
  {
    id: "appearance",
    title: "Change the background and style",
    summary: "Wallpapers, accent color and the dark style.",
    body: (
      <p>
        In{" "}
        <Open app="settings" args={["appearance"]}>
          Settings › Appearance
        </Open>{" "}
        choose Light or Dark, an accent color and a background. Some backgrounds have a second picture for the dark
        style.
      </p>
    ),
  },
  {
    id: "accessibility",
    title: "Accessibility",
    summary: "Larger text, high contrast and less motion.",
    body: (
      <p>
        <Open app="settings" args={["accessibility"]}>
          Settings › Accessibility
        </Open>{" "}
        has Large Text, High Contrast and Reduce Animation. Everything on the desktop can be reached with the keyboard.
      </p>
    ),
  },
  {
    id: "problems",
    title: "Tips and problems",
    summary: "Websites that do not open, lost settings, starting over.",
    body: (
      <>
        <p>
          Many websites forbid being shown inside another page, so Firefox offers to open them in a real browser tab.
        </p>
        <p>
          <Open app="logs">Logs</Open> records what happened since the page was loaded. To start over, use{" "}
          <Open app="settings" args={["system"]}>
            Settings › System
          </Open>{" "}
          and reset the desktop.
        </p>
      </>
    ),
  },
  {
    id: "credits",
    title: "Credits and licenses",
    summary: "Who made the icons, wallpapers and fonts.",
    body: (
      <>
        <p>
          Icons: the Yaru icon theme, © Canonical Ltd. and the Yaru contributors. Wallpapers: Canonical Ltd., amaral,
          azskalt, orbitelambda, Tibor Mokanszki and Daniel Micallef, from the Ubuntu 24.04 wallpaper contest. Both are
          licensed under CC BY-SA 4.0 and were only resized and converted to WebP.
        </p>
        <p>
          Maps: © OpenStreetMap contributors, under the Open Database License. Weather: Open-Meteo.com, under CC BY 4.0.
        </p>
        <p>Fonts: Ubuntu Sans and Ubuntu Sans Mono, by Dalton Maag and Canonical Ltd.</p>
        <p>
          This is a personal, educational project. It is not affiliated with or endorsed by Canonical. Ubuntu and the
          Circle of Friends logo are trademarks of Canonical Ltd. Firefox and Thunderbird and their logos are trademarks
          of the Mozilla Foundation, and LibreOffice is a trademark of The Document Foundation.
        </p>
      </>
    ),
  },
];

export default function Help({ windowId, args }: AppProps) {
  const [history, setHistory] = useState<(string | null)[]>([args?.[0] ?? null]);
  const [index, setIndex] = useState(0);
  const [query, setQuery] = useState("");
  const topic = TOPICS.find(({ id }) => id === history[index]);
  const go = (id: string | null) => {
    setHistory([...history.slice(0, index + 1), id]);
    setIndex(index + 1);
    setQuery("");
  };
  const needle = query.trim().toLowerCase();
  const shown = TOPICS.filter(({ title, summary }) => `${title} ${summary}`.toLowerCase().includes(needle));

  return (
    <div className="h-full overflow-y-auto bg-view text-sm">
      <HeaderSlot windowId={windowId}>
        <button aria-label="Back" className="btn btn-flat" disabled={!index} onClick={() => setIndex(index - 1)}>
          <ChevronLeft className="size-4" />
        </button>
        <button
          aria-label="Forward"
          className="btn btn-flat"
          disabled={index === history.length - 1}
          onClick={() => setIndex(index + 1)}
        >
          <ChevronRight className="size-4" />
        </button>
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="help" />
      <article className="mx-auto max-w-2xl p-8 leading-relaxed [&_code]:rounded [&_code]:bg-hover [&_code]:px-1 [&_code]:font-mono [&_p]:my-3">
        {topic ? (
          <>
            <button className="text-accent hover:underline" onClick={() => go(null)}>
              Ubuntu Desktop Guide
            </button>
            <h1 className="mb-4 mt-2 text-2xl font-bold">{topic.title}</h1>
            {topic.body}
          </>
        ) : (
          <>
            <h1 className="text-2xl font-bold">Ubuntu Desktop Guide</h1>
            <label className="my-5 flex h-9 items-center gap-2 rounded-md bg-hover px-3">
              <Search className="size-4 text-fg-dim" />
              <input
                value={query}
                aria-label="Search help"
                placeholder="Search"
                className="flex-1 bg-transparent outline-none"
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            {shown.length ? (
              <ul className="grid gap-1 sm:grid-cols-2">
                {shown.map(({ id, title, summary }) => (
                  <li key={id}>
                    <button className="w-full rounded-lg p-3 text-left hover:bg-hover" onClick={() => go(id)}>
                      <b className="text-accent">{title}</b>
                      <span className="block text-fg-dim">{summary}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <StatusPage compact icon={<Search />} title="No Results Found" description="Try a different search" />
            )}
          </>
        )}
      </article>
    </div>
  );
}
