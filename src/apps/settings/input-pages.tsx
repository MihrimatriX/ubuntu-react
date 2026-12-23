// Mouse & Touchpad, Accessibility and Privacy & Security. Accessibility switches have real effects (Large
// Text, High Contrast, Reduce Animation); Privacy shows the browser's actual camera/microphone/location
// permission for this page.
import { useEffect, useState } from "react";
import { emptyTrash } from "../../os/fs";
import { useOS } from "../../os/store";
import { Dialog, Range } from "../../shell/chrome";
import { Choice, Group, NavRow, Row, Select, Switch, set } from "./widgets";

export function Mouse() {
  const { leftHanded, naturalScroll, pointerSpeed } = useOS((state) => state.settings);
  return (
    <>
      <Group title="General">
        <Row title="Primary Button" subtitle="Order of physical buttons on mice and touchpads">
          <Choice
            label="Primary Button"
            value={leftHanded}
            options={[
              [false, "Left"],
              [true, "Right"],
            ]}
            onChange={set("leftHanded")}
          />
        </Row>
      </Group>
      <Group title="Mouse">
        <Row title="Pointer Speed">
          <Range
            min={-1}
            max={1}
            step={0.1}
            value={pointerSpeed}
            label="Pointer Speed"
            className="w-56"
            onChange={set("pointerSpeed")}
          />
        </Row>
        <Row title="Natural Scrolling" subtitle="Scrolling moves the content, not the view">
          <Switch label="Natural Scrolling" checked={naturalScroll} onChange={set("naturalScroll")} />
        </Row>
      </Group>
      <p className="mt-4 text-xs text-fg-dim">
        Your browser and operating system control the real pointer; these preferences are saved like GNOME's.
      </p>
    </>
  );
}

export function Accessibility() {
  const { largeText, reduceMotion, highContrast, overamplify, volume } = useOS((state) => state.settings);
  return (
    <>
      <Group title="Seeing">
        <Row title="High Contrast" subtitle="Increase the contrast of borders and dimmed text">
          <Switch label="High Contrast" checked={highContrast} onChange={set("highContrast")} />
        </Row>
        <Row title="Large Text" subtitle="Increase the size of text and controls">
          <Switch label="Large Text" checked={largeText} onChange={set("largeText")} />
        </Row>
        <Row title="Reduce Animation" subtitle="Disable animations that cause motion">
          <Switch label="Reduce Animation" checked={reduceMotion} onChange={set("reduceMotion")} />
        </Row>
      </Group>
      <Group title="Hearing">
        <Row title="Overamplification" subtitle="Allow volume above 100 %, at the cost of sound quality">
          <Switch
            label="Overamplification"
            checked={overamplify}
            onChange={(value) => {
              set("overamplify")(value);
              if (!value && volume > 100) set("volume")(100);
            }}
          />
        </Row>
      </Group>
    </>
  );
}

type PermissionStateName = PermissionState | "unsupported";
const LABEL: Record<PermissionStateName, string> = {
  granted: "Allowed",
  denied: "Blocked",
  prompt: "Ask",
  unsupported: "Not available",
};

/** Reads (and follows) this page's real browser permission for `name`. */
function usePermission(name: string) {
  const [state, setState] = useState<PermissionStateName>("unsupported");
  useEffect(() => {
    let status: PermissionStatus | undefined;
    const update = () => status && setState(status.state);
    navigator.permissions
      ?.query({ name: name as PermissionName })
      .then((result) => {
        status = result;
        update();
        result.addEventListener("change", update);
      })
      .catch(() => setState("unsupported"));
    return () => status?.removeEventListener("change", update);
  }, [name]);
  return LABEL[state];
}

export function Privacy() {
  const { blankMinutes, lockNotifications, rememberRecent, trashDays } = useOS((state) => state.settings);
  const [emptying, setEmptying] = useState(false);
  const camera = usePermission("camera");
  const microphone = usePermission("microphone");
  const location = usePermission("geolocation");
  return (
    <>
      <Group title="Screen Lock">
        <Row title="Automatic Screen Lock" subtitle="Lock the screen when it goes blank">
          <Switch
            label="Automatic Screen Lock"
            checked={blankMinutes > 0}
            onChange={(value) => set("blankMinutes")(value ? 5 : 0)}
          />
        </Row>
        <Row title="Lock Screen Notifications">
          <Switch label="Lock Screen Notifications" checked={lockNotifications} onChange={set("lockNotifications")} />
        </Row>
      </Group>
      <Group title="Device Access" description="What this browser lets the desktop use; change it in the site settings">
        <Row title="Camera">
          <span className="text-sm text-fg-dim">{camera}</span>
        </Row>
        <Row title="Microphone">
          <span className="text-sm text-fg-dim">{microphone}</span>
        </Row>
        <Row title="Location Services">
          <span className="text-sm text-fg-dim">{location}</span>
        </Row>
      </Group>
      <Group title="File History & Trash">
        <Row title="File History" subtitle="Remember recently used files in Files › Recent">
          <Switch label="File History" checked={rememberRecent} onChange={set("rememberRecent")} />
        </Row>
        <Row title="Automatically Delete Trash Content">
          <Select
            label="Automatically Delete Trash Content"
            value={trashDays}
            options={[
              [0, "Never"],
              [1, "After 1 day"],
              [7, "After 7 days"],
              [30, "After 30 days"],
            ]}
            onChange={set("trashDays")}
          />
        </Row>
        <NavRow title="Empty Trash…" onActivate={() => setEmptying(true)} />
      </Group>
      <Group title="Diagnostics">
        <Row title="Send Error Reports to Canonical" subtitle="Never — nothing leaves your browser">
          <Switch label="Send Error Reports" checked={false} disabled onChange={() => undefined} />
        </Row>
      </Group>
      {emptying && (
        <Dialog
          title="Empty all items from Trash?"
          body="All items in the Trash will be permanently deleted."
          onCancel={() => setEmptying(false)}
          actions={[
            {
              label: "Empty Trash",
              style: "danger",
              run: () => {
                useOS.getState().updateFs(emptyTrash);
                setEmptying(false);
              },
            },
          ]}
        />
      )}
    </>
  );
}
