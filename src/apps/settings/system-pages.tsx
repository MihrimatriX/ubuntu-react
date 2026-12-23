// Settings panels for hardware-ish things: Wi-Fi, Bluetooth, Displays, Power, Multitasking, Notifications,
// Date & Time. Radios are simulated, but every switch drives real desktop behavior (hot corner, auto-lock…).
import { Bluetooth as BluetoothIcon, Check, LockClosed, Wifi as WifiIcon } from "../../os/symbolic";
import { useViewport } from "../../os/useDragResize";
import { BT_DEVICES, NETWORKS, POWER_MODES, toggle, useApps, useOS, type Settings } from "../../os/store";
import { Range } from "../../shell/chrome";
import { useBattery } from "../../shell/TopBar";
import { Group, NavRow, RadioRow, Row, Select, Switch, set, useNav } from "./widgets";

export function Wifi() {
  const { wifi, wifiNetwork } = useOS((state) => state.settings);
  return (
    <>
      <Group>
        <Row title="Wi-Fi">
          <Switch label="Wi-Fi" checked={wifi} onChange={set("wifi")} />
        </Row>
      </Group>
      <Group title="Visible Networks">
        {!wifi && <Row title="Wi-Fi is turned off" subtitle="Turn on to connect to a wireless network" disabled />}
        {wifi &&
          NETWORKS.map(([name, signal, secured]) => (
            <button
              key={name}
              className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm hover:bg-hover"
              onClick={() => set("wifiNetwork")(name)}
            >
              <WifiIcon className="size-4" style={{ opacity: 0.4 + signal * 0.2 }} />
              <span className="flex-1">
                {name}
                {name === wifiNetwork && <span className="ml-2 text-xs text-fg-dim">Connected</span>}
              </span>
              {secured && <LockClosed className="size-3.5 text-fg-dim" />}
              {name === wifiNetwork && <Check className="size-4 text-accent" />}
            </button>
          ))}
      </Group>
    </>
  );
}

export function Bluetooth() {
  const { bluetooth, btConnected, deviceName } = useOS((state) => state.settings);
  return (
    <>
      <Group>
        <Row title="Bluetooth" subtitle={bluetooth ? `Visible as “${deviceName}”` : undefined}>
          <Switch label="Bluetooth" checked={bluetooth} onChange={set("bluetooth")} />
        </Row>
      </Group>
      <Group title="Devices">
        {!bluetooth && <Row title="Bluetooth is turned off" disabled />}
        {bluetooth &&
          BT_DEVICES.map((device) => (
            <Row key={device} title={device} subtitle={btConnected.includes(device) ? "Connected" : "Disconnected"}>
              <BluetoothIcon className="size-4 text-fg-dim" />
              <button className="btn" onClick={() => set("btConnected")(toggle(btConnected, device))}>
                {btConnected.includes(device) ? "Disconnect" : "Connect"}
              </button>
            </Row>
          ))}
      </Group>
    </>
  );
}

export function Displays() {
  const view = useViewport();
  const nightLight = useOS((state) => state.settings.nightLight);
  const { push } = useNav();
  const ratio = window.devicePixelRatio || 1;
  return (
    <>
      <Group title="Built-in Display">
        <Row
          title="Resolution"
          subtitle={`${Math.round(view.w * ratio)} × ${Math.round(view.h * ratio)} (${(view.w / view.h).toFixed(2)}:1)`}
        />
        <Row
          title="Scale"
          subtitle={`${Math.round(ratio * 100)} % — change it with the browser zoom (Ctrl + / Ctrl −)`}
        />
        <Row title="Orientation" subtitle="Landscape" disabled />
        <Row title="Refresh Rate" subtitle="60.00 Hz" disabled />
      </Group>
      <Group>
        <NavRow title="Night Light" value={nightLight ? "On" : "Off"} onActivate={() => push("night-light")} />
      </Group>
    </>
  );
}

const pad = (value: number) => String(value).padStart(2, "0");
/** 20.5 ↔ "20:30", for the schedule's time entries. */
const toClock = (hours: number) => `${pad(Math.floor(hours))}:${pad(Math.round((hours % 1) * 60))}`;
const fromClock = (text: string) => {
  const [hours, minutes] = text.split(":").map(Number);
  return (hours ?? 0) + (minutes ?? 0) / 60;
};

export function NightLight() {
  const settings = useOS((state) => state.settings);
  return (
    <Group description="Night Light makes the screen color warmer. This can help to prevent eye strain and sleeplessness.">
      <Row title="Night Light">
        <Switch label="Night Light" checked={settings.nightLight} onChange={set("nightLight")} />
      </Row>
      <Row title="Schedule" disabled={!settings.nightLight}>
        <Select
          label="Schedule"
          value={settings.nightLightSchedule ? "manual" : "always"}
          disabled={!settings.nightLight}
          options={[
            ["always", "Always On"],
            ["manual", "Manual Schedule"],
          ]}
          onChange={(value) => set("nightLightSchedule")(value === "manual")}
        />
      </Row>
      {settings.nightLightSchedule && (
        <Row title="Times" disabled={!settings.nightLight}>
          <span className="flex items-center gap-2 text-sm">
            {(["nightLightFrom", "nightLightTo"] as const).map((key) => (
              <label key={key} className="flex items-center gap-2">
                {key === "nightLightFrom" ? "From" : "To"}
                <input
                  type="time"
                  required
                  className="field"
                  disabled={!settings.nightLight}
                  value={toClock(settings[key])}
                  onChange={(e) => e.target.value && set(key)(fromClock(e.target.value))}
                />
              </label>
            ))}
          </span>
        </Row>
      )}
      <Row title="Color Temperature" subtitle="Less warm to more warm" disabled={!settings.nightLight}>
        <Range
          label="Color Temperature"
          className="w-56"
          value={settings.nightLightWarmth}
          onChange={set("nightLightWarmth")}
        />
      </Row>
    </Group>
  );
}

const POWER_HINTS: Record<Settings["powerMode"], string> = {
  performance: "High performance and power usage",
  balanced: "Standard performance and power usage",
  "power-saver": "Reduced performance and power usage",
};

export function Power() {
  const { powerMode, blankMinutes, batteryPercent } = useOS((state) => state.settings);
  const battery = useBattery();
  return (
    <>
      <Group title="Battery">
        <Row title={battery.charging ? "Charging" : "On battery"} subtitle={`${battery.level} %`} />
      </Group>
      <Group title="Power Mode">
        {(Object.keys(POWER_MODES) as Settings["powerMode"][]).map((mode) => (
          <RadioRow
            key={mode}
            name="power-mode"
            title={POWER_MODES[mode]}
            subtitle={POWER_HINTS[mode]}
            checked={powerMode === mode}
            onSelect={() => set("powerMode")(mode)}
          />
        ))}
      </Group>
      <Group title="General">
        <Row title="Show Battery Percentage" subtitle="Show exact charge level in the top bar">
          <Switch label="Show Battery Percentage" checked={batteryPercent} onChange={set("batteryPercent")} />
        </Row>
      </Group>
      <Group title="Power Saving">
        <Row title="Screen Blank" subtitle="Lock the screen after this much inactivity">
          <Select
            label="Screen Blank"
            value={blankMinutes}
            options={[
              ...[1, 5, 15, 30].map((minutes): [number, string] => [
                minutes,
                `${minutes} minute${minutes > 1 ? "s" : ""}`,
              ]),
              [0, "Never"],
            ]}
            onChange={set("blankMinutes")}
          />
        </Row>
      </Group>
    </>
  );
}

export function Multitasking() {
  const { hotCorner, edgeTiling, dynamicWorkspaces, fixedWorkspaces, switcherAll } = useOS((state) => state.settings);
  return (
    <>
      <Group title="General">
        <Row title="Hot Corner" subtitle="Touch the top-left corner to open the Activities Overview">
          <Switch label="Hot Corner" checked={hotCorner} onChange={set("hotCorner")} />
        </Row>
        <Row
          title="Active Screen Edges"
          subtitle="Drag windows against the top, left, and right screen edges to resize them"
        >
          <Switch label="Active Screen Edges" checked={edgeTiling} onChange={set("edgeTiling")} />
        </Row>
      </Group>
      <Group title="Workspaces">
        <RadioRow
          name="workspaces"
          title="Dynamic Workspaces"
          subtitle="Automatically removes empty workspaces"
          checked={dynamicWorkspaces}
          onSelect={() => {
            set("dynamicWorkspaces")(true);
            useOS.getState().switchWorkspace(useOS.getState().workspace); // drops the empty ones now
          }}
        />
        <RadioRow
          name="workspaces"
          title="Fixed Number of Workspaces"
          subtitle="Specify a number of permanent workspaces"
          checked={!dynamicWorkspaces}
          onSelect={() => set("dynamicWorkspaces")(false)}
        />
        {!dynamicWorkspaces && (
          <Row title="Number of Workspaces">
            <input
              type="number"
              min={1}
              max={10}
              aria-label="Number of Workspaces"
              className="field w-20"
              value={fixedWorkspaces}
              onChange={(e) => set("fixedWorkspaces")(Math.min(Math.max(Math.round(Number(e.target.value)), 1), 10))}
            />
          </Row>
        )}
      </Group>
      <Group title="App Switching">
        <RadioRow
          name="switching"
          title="Include Apps from All Workspaces"
          checked={switcherAll}
          onSelect={() => set("switcherAll")(true)}
        />
        <RadioRow
          name="switching"
          title="Include Apps from the Current Workspace Only"
          checked={!switcherAll}
          onSelect={() => set("switcherAll")(false)}
        />
      </Group>
    </>
  );
}

export function Notifications() {
  const { dnd, lockNotifications, mutedApps } = useOS((state) => state.settings);
  const apps = useApps();
  const { open } = useNav();
  return (
    <>
      <Group>
        <Row title="Do Not Disturb" subtitle="Notifications are still listed in the calendar, but no banners are shown">
          <Switch label="Do Not Disturb" checked={dnd} onChange={set("dnd")} />
        </Row>
        <Row title="Lock Screen Notifications" subtitle="Show how many notifications arrived while locked">
          <Switch label="Lock Screen Notifications" checked={lockNotifications} onChange={set("lockNotifications")} />
        </Row>
      </Group>
      <Group title="App Notifications">
        {apps
          .toSorted((a, b) => a.name.localeCompare(b.name))
          .map((app) => (
            <NavRow
              key={app.id}
              title={app.name}
              prefix={<img src={app.icon} alt="" className="size-8" />}
              value={mutedApps.includes(app.id) ? "Off" : "On"}
              onActivate={() => open(`apps/${app.id}`)}
            />
          ))}
      </Group>
    </>
  );
}

const CLOCK_OPTIONS: [key: "clockWeekday" | "clockDate" | "clockSeconds" | "weekNumbers", string, string?][] = [
  ["clockWeekday", "Week Day"],
  ["clockDate", "Date"],
  ["clockSeconds", "Seconds"],
  ["weekNumbers", "Week Numbers", "Shown in the dropdown calendar"],
];

export function DateTime() {
  const settings = useOS((state) => state.settings);
  return (
    <>
      <Group title="Date & Time">
        <Row title="Automatic Date & Time" subtitle="Requires internet access" disabled>
          <Switch label="Automatic Date & Time" checked disabled onChange={() => undefined} />
        </Row>
        <Row title="Time Zone" subtitle={Intl.DateTimeFormat().resolvedOptions().timeZone} />
        <Row title="Time Format">
          <Select
            label="Time Format"
            value={settings.clock24 ? "24" : "12"}
            options={[
              ["24", "24-hour"],
              ["12", "AM / PM"],
            ]}
            onChange={(value) => set("clock24")(value === "24")}
          />
        </Row>
      </Group>
      <Group title="Clock & Calendar" description="Control how the time and date is shown in the top bar">
        {CLOCK_OPTIONS.map(([key, title, subtitle]) => (
          <Row key={key} title={title} subtitle={subtitle}>
            <Switch label={title} checked={settings[key]} onChange={set(key)} />
          </Row>
        ))}
      </Group>
    </>
  );
}
