// Settings › System (GNOME 46): a list of sub-pages. Date & Time and About are the existing panels moved
// here, as in Ubuntu 24.04; Region & Language reads the browser's real locale.
import { useState, type FC } from "react";
import { useOS } from "../../os/store";
import { APPS } from "../registry";
import { Dialog } from "../../shell/chrome";
import { AppDetails } from "./more-pages";
import { About, KeyboardShortcuts } from "./pages";
import { DateTime, NightLight } from "./system-pages";
import { Group, NavRow, Row, Switch, useFlag, useNav } from "./widgets";

const SYSTEM_PAGES: [id: string, label: string, subtitle: string, page: FC][] = [
  ["region", "Region & Language", "Language and formats", Region],
  ["datetime", "Date & Time", "Time zone and clock", DateTime],
  ["users", "Users", "Add, remove and change users", Users],
  ["remote-desktop", "Remote Desktop", "Remotely connect to this computer", RemoteDesktop],
  ["ssh", "Secure Shell", "Connect to this computer using SSH", SecureShell],
  ["about", "About", "Device name and system details", About],
];

/** "panel/sub" → sub-page, for every panel that has them. */
export const SUBPAGES: Record<string, { label: string; page: FC }> = {
  "displays/night-light": { label: "Night Light", page: NightLight },
  "keyboard/shortcuts": { label: "Keyboard Shortcuts", page: KeyboardShortcuts },
  ...Object.fromEntries(SYSTEM_PAGES.map(([id, label, , page]) => [`system/${id}`, { label, page }])),
  ...Object.fromEntries(
    // Apps › <app id>
    APPS.map((app) => [`apps/${app.id}`, { label: app.name, page: AppDetails }]),
  ),
};

export function System() {
  const { push } = useNav();
  return (
    <Group>
      {SYSTEM_PAGES.map(([id, label, subtitle]) => (
        <NavRow key={id} title={label} subtitle={subtitle} onActivate={() => push(id)} />
      ))}
    </Group>
  );
}

const languageName = (tag: string) => new Intl.DisplayNames([tag], { type: "language" }).of(tag) ?? tag;

function Region() {
  const language = navigator.language || "en-US";
  const now = new Date();
  return (
    <>
      <Group title="Your Account" description="Change the language and formats for your account">
        <Row title="Language" subtitle="Set by your browser">
          <span className="text-sm text-fg-dim">{languageName(language)}</span>
        </Row>
        <Row
          title="Formats"
          subtitle={`${now.toLocaleDateString(language, { dateStyle: "long" })} · ${(1234567.89).toLocaleString(language)}`}
        >
          <span className="text-sm text-fg-dim">
            {new Intl.DisplayNames([language], { type: "region" }).of(language.split("-")[1] ?? "US")}
          </span>
        </Row>
      </Group>
      <Group title="Login Screen" description="Language and formats for the login screen and new users">
        <Row title="Language" subtitle="English (United States)" disabled />
      </Group>
    </>
  );
}

function Users() {
  const name = useOS((state) => state.settings.deviceName);
  const [autoLogin, setAutoLogin] = useFlag("autoLogin");
  const [dialog, setDialog] = useState(false);
  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-2">
        <span className="grid size-24 place-items-center rounded-full bg-accent text-4xl font-bold text-white">
          {name[0]?.toUpperCase()}
        </span>
        <b className="text-xl">{name}</b>
      </div>
      <Group>
        <Row title="Administrator" subtitle="Administrators can add and remove other users">
          <Switch label="Administrator" checked disabled onChange={() => undefined} />
        </Row>
        <Row title="Automatic Login" subtitle="Skip the password on start-up">
          <Switch label="Automatic Login" checked={autoLogin} onChange={setAutoLogin} />
        </Row>
        <Row title="Password">
          <span className="text-sm tracking-widest text-fg-dim">●●●●●</span>
        </Row>
      </Group>
      <Group title="Other Users">
        <NavRow title="Add User…" onActivate={() => setDialog(true)} />
      </Group>
      {dialog && (
        <Dialog
          title="Add User"
          body="This desktop runs in your browser with a single user account, so new users cannot be created."
          onCancel={() => setDialog(false)}
          actions={[]}
        />
      )}
    </>
  );
}

function RemoteDesktop() {
  const [sharing, setSharing] = useFlag("desktopSharing");
  const [login, setLogin] = useFlag("remoteLogin");
  return (
    <>
      <Group title="Desktop Sharing" description="Share this desktop with another device">
        <Row title="Desktop Sharing" subtitle="Your screen can be viewed and controlled remotely">
          <Switch label="Desktop Sharing" checked={sharing} onChange={setSharing} />
        </Row>
      </Group>
      <Group title="Remote Login" description="Log in to this computer when it is not in use">
        <Row title="Remote Login">
          <Switch label="Remote Login" checked={login} onChange={setLogin} />
        </Row>
      </Group>
    </>
  );
}

function SecureShell() {
  const [enabled, setEnabled] = useFlag("ssh");
  const name = useOS((state) => state.settings.deviceName);
  return (
    <Group description="Allow remote connections to this computer using the Secure Shell protocol">
      <Row title="Secure Shell" subtitle={enabled ? `ssh ubuntu@${name}.local` : undefined}>
        <Switch label="Secure Shell" checked={enabled} onChange={setEnabled} />
      </Row>
    </Group>
  );
}
