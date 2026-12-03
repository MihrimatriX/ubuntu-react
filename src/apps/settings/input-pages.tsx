// Mouse & Touchpad, Accessibility and Privacy & Security. Accessibility switches have real effects (Large
// Text, High Contrast, Reduce Animation); Privacy shows the browser's actual camera/microphone/location
// permission for this page.
import { useEffect, useState } from "react";
import { useOS } from "../../os/store";
import { Group, Row, Switch, set } from "./widgets";

function Choice<T extends string | boolean>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: [T, string][];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex overflow-hidden rounded-md border border-line">
      {options.map(([option, text]) => (
        <button
          key={text}
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
          className={`px-3 py-1.5 text-sm ${value === option ? "bg-accent text-white" : "hover:bg-hover"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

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
          <input
            type="range"
            min={-1}
            max={1}
            step={0.1}
            value={pointerSpeed}
            aria-label="Pointer Speed"
            className="w-56 accent-accent"
            onChange={(e) => set("pointerSpeed")(Number(e.target.value))}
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
  const { largeText, reduceMotion, highContrast } = useOS((state) => state.settings);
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
        <Row title="Overamplification" subtitle="Allow volume above 100 %" disabled>
          <Switch label="Overamplification" checked={false} disabled onChange={() => undefined} />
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
  const { blankMinutes, lockNotifications } = useOS((state) => state.settings);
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
          <Switch label="File History" checked disabled onChange={() => undefined} />
        </Row>
      </Group>
      <Group title="Diagnostics">
        <Row title="Send Error Reports to Canonical" subtitle="Never — nothing leaves your browser">
          <Switch label="Send Error Reports" checked={false} disabled onChange={() => undefined} />
        </Row>
      </Group>
    </>
  );
}
