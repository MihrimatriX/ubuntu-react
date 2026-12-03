// Settings panels new in this pass, following GNOME 46's layout: Network, Apps (+ per-app details), Search,
// Online Accounts, Sharing, Color and Printers. Network reads the browser's real connection state; things a
// browser cannot do (printers, online accounts) answer the way GNOME does when nothing is available.
import { useEffect, useState } from "react";
import { Plus, Printer, Search } from "lucide-react";
import { useOS } from "../../os/store";
import { StatusPage, toast } from "../../shell/adw";
import { Dialog } from "../../shell/chrome";
import { appById, appForMime, APPS } from "../registry";
import { Group, NavRow, Row, Switch, set, useNav } from "./widgets";

type Connection = {
  effectiveType?: string;
  downlink?: number;
  addEventListener?: (type: string, fn: () => void) => void;
};
const connection = () => (navigator as Navigator & { connection?: Connection }).connection;

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    addEventListener("online", update);
    addEventListener("offline", update);
    return () => {
      removeEventListener("online", update);
      removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function Network() {
  const online = useOnline();
  const [wired, setWired] = useState(true);
  const { windowId } = useNav();
  const info = connection();
  const speed = info?.downlink ? `${info.downlink} Mb/s` : "1000 Mb/s";
  return (
    <>
      <Group title="Wired">
        <Row
          title={!online ? "Cable unplugged" : wired ? `Connected — ${speed}` : "Off"}
          subtitle={online && wired && info?.effectiveType ? `Link quality: ${info.effectiveType}` : undefined}
        >
          <Switch label="Wired" checked={online && wired} disabled={!online} onChange={setWired} />
        </Row>
      </Group>
      <Group
        title="VPN"
        suffix={
          <button
            aria-label="Add VPN"
            className="btn btn-flat"
            onClick={() => toast(windowId, "No VPN plugins are installed")}
          >
            <Plus className="size-4" />
          </button>
        }
      >
        <Row title="Not set up" disabled />
      </Group>
      <Group>
        <NavRow title="Proxy" value="Off" onActivate={() => toast(windowId, "Proxy is managed by your browser")} />
      </Group>
    </>
  );
}

const DEFAULTS: [label: string, mime: string][] = [
  ["Web", "text/html"],
  ["Text", "text/plain"],
  ["Photos", "image/png"],
  ["Folders", "inode/directory"],
];

export function Apps() {
  const { push } = useNav();
  return (
    <>
      <Group title="Default Apps">
        {DEFAULTS.map(([label, mime]) => {
          const app = appForMime(mime);
          return (
            <Row key={label} title={label}>
              {app && (
                <span className="flex items-center gap-2 text-sm text-fg-dim">
                  <img src={app.icon} alt="" className="size-5" />
                  {app.name}
                </span>
              )}
            </Row>
          );
        })}
      </Group>
      <Group title="Apps">
        {[...APPS]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((app) => (
            <NavRow
              key={app.id}
              title={app.name}
              prefix={<img src={app.icon} alt="" className="size-8" />}
              onActivate={() => push(app.id)}
            />
          ))}
      </Group>
    </>
  );
}

const MIME_LABELS: Record<string, string> = {
  "text/html": "Web pages",
  "inode/directory": "Folders",
  "text/*": "Text files",
  "application/json": "JSON files",
  "image/*": "Images",
};

export function AppDetails() {
  const { params } = useNav();
  const app = appById(params[0] ?? "")!;
  const [notifications, setNotifications] = useState(true);
  const [background, setBackground] = useState(app.id === "clocks");
  const opens = (app.opens ?? []).map((pattern) => MIME_LABELS[pattern] ?? pattern);
  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <img src={app.icon} alt="" className="size-24" />
        <b className="text-xl">{app.name}</b>
        <span className="text-sm text-fg-dim">{app.description}</span>
        <button className="btn mt-2" onClick={() => useOS.getState().openApp(app.id)}>
          Open
        </button>
      </div>
      <Group title="Permissions">
        <Row title="Notifications">
          <Switch label="Notifications" checked={notifications} onChange={setNotifications} />
        </Row>
        <Row title="Run in Background" subtitle="Allow the app to run when closed">
          <Switch label="Run in Background" checked={background} onChange={setBackground} />
        </Row>
      </Group>
      {opens.length > 0 && (
        <Group title="Default App For">
          {opens.map((type) => (
            <Row key={type} title={type} />
          ))}
        </Group>
      )}
      <Group title="Usage">
        <Row title="Version" subtitle={app.about.version} />
        <Row title="Developer" subtitle={app.about.developer} />
      </Group>
    </>
  );
}

const SEARCHABLE = ["files", "settings", "calculator", "clocks", "terminal"];

export function SearchPanel() {
  const [enabled, setEnabled] = useState(true);
  const [providers, setProviders] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(SEARCHABLE.map((id) => [id, true])),
  );
  return (
    <>
      <Group>
        <Row title="App Search" subtitle="Include app results in the Activities search">
          <Switch label="App Search" checked={enabled} onChange={setEnabled} />
        </Row>
      </Group>
      <Group title="Search Results" description="Apps that return results in the Activities search">
        {SEARCHABLE.map((id) => {
          const app = appById(id)!;
          return (
            <Row
              key={id}
              title={app.name}
              prefix={<img src={app.icon} alt="" className="size-8" />}
              disabled={!enabled}
            >
              <Switch
                label={app.name}
                checked={providers[id]!}
                disabled={!enabled}
                onChange={(value) => setProviders({ ...providers, [id]: value })}
              />
            </Row>
          );
        })}
      </Group>
    </>
  );
}

const PROVIDERS = [
  "Google",
  "Nextcloud",
  "Microsoft 365",
  "Microsoft Exchange",
  "IMAP and SMTP",
  "Enterprise Login (Kerberos)",
];

export function OnlineAccounts() {
  const [provider, setProvider] = useState<string | null>(null);
  return (
    <>
      <p className="mb-4 text-sm text-fg-dim">
        Allow apps to access your online accounts and the information stored in them.
      </p>
      <Group title="Connect an Account">
        {PROVIDERS.map((name) => (
          <NavRow key={name} title={name} onActivate={() => setProvider(name)} />
        ))}
      </Group>
      {provider && (
        <Dialog
          title={`Connect to ${provider}`}
          body="Online accounts are not available in this browser desktop: it cannot sign in to providers on your behalf."
          onCancel={() => setProvider(null)}
          actions={[]}
        />
      )}
    </>
  );
}

export function Sharing() {
  const name = useOS((state) => state.settings.deviceName);
  const [files, setFiles] = useState(false);
  const [media, setMedia] = useState(false);
  const { open } = useNav();
  return (
    <>
      <Group>
        <Row title="Device Name">
          <input
            className="field w-48"
            value={name}
            aria-label="Device Name"
            onChange={(e) => set("deviceName")(e.target.value.replace(/[^\w-]/g, "") || "ubuntu")}
          />
        </Row>
      </Group>
      <Group title="Sharing">
        <Row title="File Sharing" subtitle="Share the Public folder on the local network">
          <Switch label="File Sharing" checked={files} onChange={setFiles} />
        </Row>
        <Row title="Media Sharing" subtitle="Share music, photos and videos on the local network">
          <Switch label="Media Sharing" checked={media} onChange={setMedia} />
        </Row>
        <NavRow title="Remote Desktop" value="Off" onActivate={() => open("system/remote-desktop")} />
      </Group>
    </>
  );
}

export function Color() {
  return (
    <>
      <p className="mb-4 text-sm text-fg-dim">Each device needs an up-to-date color profile to be color managed.</p>
      <Group title="Displays">
        <Row title="Built-in Display" subtitle="Default: sRGB">
          <span className="rounded-full bg-accent/15 px-3 py-0.5 text-xs font-bold text-accent">Default</span>
        </Row>
      </Group>
      <Group title="Printers">
        <Row title="No printers" disabled />
      </Group>
    </>
  );
}

export function Printers() {
  const { windowId } = useNav();
  return (
    <div className="h-[420px]">
      <StatusPage icon={<Printer />} title="No Printers" description="Add a printer to print documents and photos">
        <button className="btn btn-accent" onClick={() => toast(windowId, "No printers were found on the network")}>
          <Search className="size-4" />
          Add Printer…
        </button>
      </StatusPage>
    </div>
  );
}
