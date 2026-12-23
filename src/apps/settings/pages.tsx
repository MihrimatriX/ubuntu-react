// Settings pages. Every control writes the persisted settings slice directly, so changes apply instantly.
import { useEffect, useRef, useState } from "react";
import { Check, Plus, Search } from "../../os/symbolic";
import { HOME, usage, walk } from "../../os/fs";
import { enterFullscreen, keyboardLockSupported, SHORTCUTS } from "../../os/keyboard";
import { beep } from "../../os/sound";
import { ACCENTS, useOS } from "../../os/store";
import { QUOTA_CHARS } from "../../os/storage";
import { thumbnailOf, WALLPAPERS, wallpaperFor } from "../../os/wallpapers";
import { FilePicker } from "../../shell/FilePicker";
import { Dialog, Range } from "../../shell/chrome";
import { Keys, StatusPage } from "../../shell/adw";
import { Group, NavRow, Row, Select, Switch, set, useNav } from "./widgets";

export function Appearance() {
  const settings = useOS((state) => state.settings);
  return (
    <>
      <Group title="Style">
        <div className="flex justify-center gap-6 p-4">
          {(["light", "dark"] as const).map((theme) => (
            <button
              key={theme}
              aria-pressed={settings.theme === theme}
              onClick={() => set("theme")(theme)}
              className="flex flex-col items-center gap-2 text-sm capitalize"
            >
              <span
                className={`grid h-24 w-40 place-items-center rounded-xl border-4 ${settings.theme === theme ? "border-accent" : "border-transparent"} ${theme === "dark" ? "bg-[#242424]" : "bg-[#fafafa]"}`}
                style={{
                  backgroundImage: `url("${wallpaperFor(settings.wallpaper, theme)}")`,
                  backgroundSize: "cover",
                }}
              >
                <span className={`h-12 w-24 rounded-md shadow-lg ${theme === "dark" ? "bg-[#303030]" : "bg-white"}`} />
              </span>
              {theme}
            </button>
          ))}
        </div>
      </Group>
      <Group title="Accent Color">
        <div className="flex flex-wrap justify-center gap-3 p-4">
          {Object.entries(ACCENTS).map(([name, color]) => (
            <button
              key={name}
              aria-label={name}
              title={name}
              onClick={() => set("accent")(color)}
              className="grid size-8 place-items-center rounded-full text-white"
              style={{ background: color }}
            >
              {settings.accent === color && <Check className="size-4" />}
            </button>
          ))}
        </div>
      </Group>
      <Background />
    </>
  );
}

/** Ubuntu Desktop panel: desktop icons (DING) and Ubuntu Dock options. */
export function UbuntuDesktop() {
  const settings = useOS((state) => state.settings);
  return (
    <>
      <Group title="Desktop Icons">
        <Row title="Size">
          <Select
            label="Size"
            value={settings.desktopIconSize}
            options={[
              [36, "Tiny"],
              [48, "Small"],
              [64, "Normal"],
              [96, "Large"],
            ]}
            onChange={set("desktopIconSize")}
          />
        </Row>
        <Row title="Position of New Icons">
          <Select
            label="Position of New Icons"
            value={settings.desktopCorner}
            options={[
              ["top-left", "Top Left"],
              ["top-right", "Top Right"],
              ["bottom-left", "Bottom Left"],
              ["bottom-right", "Bottom Right"],
            ]}
            onChange={set("desktopCorner")}
          />
        </Row>
        <Row title="Show Personal folder">
          <Switch label="Show Personal folder" checked={settings.showHome} onChange={set("showHome")} />
        </Row>
        <Row title="Show Trash">
          <Switch label="Show Trash on the desktop" checked={settings.showTrash} onChange={set("showTrash")} />
        </Row>
      </Group>
      <Group title="Dock">
        <Row title="Auto-hide the Dock" subtitle="The dock hides until the pointer reaches the screen edge">
          <Switch label="Auto-hide the Dock" checked={settings.dockAutohide} onChange={set("dockAutohide")} />
        </Row>
        <Row title="Panel mode" subtitle="The dock extends to the screen edge">
          <Switch label="Panel mode" checked={settings.dockPanel} onChange={set("dockPanel")} />
        </Row>
        <Row title="Icon size">
          <Range
            min={16}
            max={64}
            step={4}
            value={settings.dockIconSize}
            label="Icon size"
            className="w-48"
            onChange={set("dockIconSize")}
          />
        </Row>
        <Row title="Position on screen">
          <Select
            label="Position on screen"
            value={settings.dockPosition}
            options={[
              ["left", "Left"],
              ["bottom", "Bottom"],
              ["right", "Right"],
            ]}
            onChange={set("dockPosition")}
          />
        </Row>
        <Row title="Show Trash in the Dock">
          <Switch label="Show Trash in the Dock" checked={settings.dockTrash} onChange={set("dockTrash")} />
        </Row>
      </Group>
    </>
  );
}

const darkThumb = (url: string) => WALLPAPERS.find((item) => item.url === url)?.dark?.thumb;

function Background() {
  const wallpaper = useOS((state) => state.settings.wallpaper);
  const fs = useOS((state) => state.fs);
  const [picking, setPicking] = useState(false);
  const pictures = walk(fs, `${HOME}/Pictures`)
    .filter((path) => fs[path]?.mime?.startsWith("image/"))
    .map((path) => fs[path]!.content ?? "");
  const choices = [...new Set([...WALLPAPERS.map((item) => item.url), ...pictures])].filter(Boolean);
  return (
    <Group title="Background">
      <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3 p-4">
        {choices.map((url) => (
          <button
            key={url}
            aria-pressed={wallpaper === url}
            onClick={() => set("wallpaper")(url)}
            className={`aspect-video rounded-lg border-4 bg-cover bg-center ${wallpaper === url ? "border-accent" : "border-transparent hover:border-line"}`}
            title={WALLPAPERS.find((item) => item.url === url)?.name}
            style={{ backgroundImage: `url("${thumbnailOf(url)}")` }}
          >
            {darkThumb(url) && (
              // The half-and-half preview GNOME draws for backgrounds with a dark version.
              <span
                className="block size-full rounded-[4px] bg-cover bg-center [clip-path:polygon(100%_0,100%_100%,0_100%)]"
                style={{ backgroundImage: `url("${darkThumb(url)}")` }}
              />
            )}
          </button>
        ))}
        <button
          className="grid aspect-video place-items-center rounded-lg border-2 border-dashed border-line text-sm text-fg-dim hover:bg-hover"
          onClick={() => setPicking(true)}
        >
          <span className="flex items-center gap-1">
            <Plus className="size-4" />
            Add Picture…
          </span>
        </button>
      </div>
      {picking && (
        <FilePicker
          mode="open"
          title="Select a Picture"
          initialDir={`${HOME}/Pictures`}
          accept={(mime) => mime.startsWith("image/")}
          onCancel={() => setPicking(false)}
          onPick={(path) => {
            setPicking(false);
            set("wallpaper")(fs[path]?.content ?? wallpaper);
          }}
        />
      )}
    </Group>
  );
}

export function Sound() {
  const { volume, overamplify } = useOS((state) => state.settings);
  return (
    <>
      <Group title="Output">
        <Row title="Output Volume" subtitle={`${volume}%`}>
          <Range
            value={volume}
            max={overamplify ? 150 : 100}
            label="Output Volume"
            className="w-56"
            onChange={set("volume")}
          />
        </Row>
        <Row title="Test" subtitle="Play a short tone at the current volume">
          <button className="btn" onClick={beep}>
            Test…
          </button>
        </Row>
      </Group>
      <Input />
    </>
  );
}

/** The real microphone's level, asked for only when "Test" is pressed and released when the page closes. */
function Input() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [problem, setProblem] = useState("");
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!stream) return;
    const audio = new AudioContext();
    const analyser = audio.createAnalyser();
    audio.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame = 0;
    const draw = () => {
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((max, sample) => Math.max(max, Math.abs(sample - 128)), 0) / 128;
      if (bar.current) bar.current.style.width = `${Math.min(peak * 140, 100)}%`;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      stream.getTracks().forEach((track) => track.stop());
      void audio.close();
    };
  }, [stream]);
  const start = () =>
    navigator.mediaDevices
      ?.getUserMedia({ audio: true })
      .then(setStream)
      .catch(() => setProblem("The browser does not allow access to a microphone"));
  return (
    <Group title="Input">
      <Row title="Microphone" subtitle={problem || (stream?.getAudioTracks()[0]?.label ?? "Speak to see its level")}>
        {stream && (
          <span className="h-1.5 w-40 overflow-hidden rounded-full bg-fg/15">
            <span ref={bar} className="block h-full rounded-full bg-accent" />
          </span>
        )}
        <button className="btn" onClick={() => (stream ? setStream(null) : void start())}>
          {stream ? "Stop" : "Test…"}
        </button>
      </Row>
    </Group>
  );
}

export function Keyboard() {
  const { push } = useNav();
  return (
    <>
      <Group title="Browser Keyboard Capture">
        <Row
          title="Full screen with keyboard lock"
          subtitle={
            keyboardLockSupported()
              ? "Lets Super, Alt+Tab and Ctrl+Alt+T reach the desktop"
              : "Keyboard Lock API is not supported by this browser — use the alternatives below"
          }
        >
          <button className="btn" onClick={enterFullscreen}>
            Enter Full Screen
          </button>
        </Row>
      </Group>
      <Group title="Input Sources" description="Set by your operating system">
        <Row
          title={new Intl.DisplayNames(["en"], { type: "language" }).of(navigator.language || "en-US") ?? "English"}
        />
      </Group>
      <Group title="Keyboard Shortcuts">
        <NavRow title="View Shortcuts" onActivate={() => push("shortcuts")} />
      </Group>
    </>
  );
}

/** The desktop's shortcuts with a search field; each has a second combination for keys the browser keeps. */
export function KeyboardShortcuts() {
  const [query, setQuery] = useState("");
  const found = SHORTCUTS.filter(({ label, keys, alt }) =>
    `${label} ${keys} ${alt}`.toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <label className="field mb-6 flex items-center gap-2">
        <Search className="size-4 text-fg-dim" />
        <input
          autoFocus
          aria-label="Search shortcuts"
          placeholder="Search shortcuts"
          className="min-w-0 flex-1 bg-transparent outline-none"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
      {found.length ? (
        <Group description="The second combination works when the browser or your system keeps the first one">
          {found.map((shortcut) => (
            <Row key={shortcut.label} title={shortcut.label}>
              <span className="flex flex-col items-end gap-1">
                <Keys combo={shortcut.keys} />
                {/ for /.test(shortcut.alt) ? (
                  <span className="text-xs text-fg-dim">{shortcut.alt}</span>
                ) : (
                  <span className="opacity-60">
                    <Keys combo={shortcut.alt} />
                  </span>
                )}
              </span>
            </Row>
          ))}
        </Group>
      ) : (
        <StatusPage compact icon={<Search />} title="No Results Found" description="Try a different search" />
      )}
    </>
  );
}

export function About() {
  const fs = useOS((state) => state.fs);
  const name = useOS((state) => state.settings.deviceName);
  const [confirming, setConfirming] = useState(false);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const used = JSON.stringify(fs).length;
  return (
    <>
      <div className="mb-6 flex flex-col items-center gap-2">
        <span className="text-5xl font-light text-accent">ubuntu</span>
        <b>24.04.1 LTS</b>
      </div>
      <Group>
        <Row title="Device Name">
          <input
            className="field w-48"
            value={name}
            aria-label="Device Name"
            onChange={(e) => set("deviceName")(e.target.value.replace(/[^\w-]/g, "") || "ubuntu")}
          />
        </Row>
        <Row title="Memory" subtitle={memory ? `${memory} GiB` : "Unknown"} />
        <Row title="Processor" subtitle={`Virtual CPU × ${navigator.hardwareConcurrency || 4}`} />
        <Row
          title="Disk Capacity"
          subtitle={`${(used / 1048576).toFixed(2)} MB of ${QUOTA_CHARS / 1048576} MB used · ${usage(fs)} bytes of file content`}
        />
        <Row title="OS Name" subtitle="Ubuntu 24.04.1 LTS · GNOME 46 · Wayland (browser)" />
      </Group>
      <Group title="Credits">
        <Row title="Icons" subtitle="Yaru icon theme, CC BY-SA 4.0, © Canonical & Yaru contributors" />
        <Row
          title="Trademarks"
          subtitle="Ubuntu and the Circle of Friends are trademarks of Canonical Ltd. This is a personal, educational project."
        />
      </Group>
      <Group>
        <Row title="Reset System" subtitle="Erase all files and settings and restart">
          <button className="btn btn-danger" onClick={() => setConfirming(true)}>
            Reset…
          </button>
        </Row>
      </Group>
      {confirming && (
        <Dialog
          title="Reset System?"
          body="All files, settings and terminal history will be permanently erased."
          onCancel={() => setConfirming(false)}
          actions={[
            {
              label: "Reset",
              style: "danger",
              run: () => {
                useOS.getState().resetSystem();
                useOS.getState().setSession("boot");
              },
            },
          ]}
        />
      )}
    </>
  );
}
