// GNOME's Camera (Snapshot): the webcam's picture with a shutter for photos and videos, a countdown, and the last shot
// in the corner. Photos go to ~/Pictures/Camera and videos to ~/Videos/Camera, like on a real install.
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { contentUrl, storeBlob } from "../../os/blobs";
import { HOME, list, mkdir, uniqueName, writeBlob, type Fs } from "../../os/fs";
import { openPath } from "../../os/launch";
import { tryFs, useOS } from "../../os/store";
import { Camera as CameraIcon, Timer, Video } from "../../os/symbolic";
import { CameraSwitch } from "../../os/symbolic-apps";
import { HeaderButton, MainMenu, StatusPage, toast } from "../../shell/adw";
import { HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { formatPosition } from "../videos/media";

const FOLDERS = { photo: `${HOME}/Pictures/Camera`, video: `${HOME}/Videos/Camera` };
const COUNTDOWNS = [0, 3, 5, 10];

/** "20261223_190653", as Snapshot stamps its files. */
const stamp = (date: Date) => {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}_${[date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join("")}`;
};
const latest = (fs: Fs) =>
  Object.values(FOLDERS)
    .flatMap((dir) => (fs[dir]?.type === "dir" ? list(fs, dir).map((name) => `${dir}/${name}`) : []))
    .filter((path) => fs[path]!.type === "file")
    .sort((a, b) => fs[b]!.mtime - fs[a]!.mtime)[0];

export default function Camera({ windowId }: AppProps) {
  const [mode, setMode] = useState<"photo" | "video">("photo");
  const [state, setState] = useState<"starting" | "ready" | "none">("starting");
  const [devices, setDevices] = useState<string[]>([]);
  const [device, setDevice] = useState(0);
  const [delay, setDelay] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [flash, setFlash] = useState(0);
  const [recorder, setRecorder] = useState<MediaRecorder | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [mirror, setMirror] = useState(true);
  const video = useRef<HTMLVideoElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const fs = useOS((os) => os.fs);
  const last = latest(fs);

  useEffect(() => {
    let stream: MediaStream | undefined;
    let closed = false;
    setState("starting");
    const wanted = devices[device];
    navigator.mediaDevices
      ?.getUserMedia({ video: { width: { ideal: 1280 }, ...(wanted && { deviceId: { exact: wanted } }) } })
      .then(async (opened) => {
        if (closed) return opened.getTracks().forEach((item) => item.stop());
        stream = opened;
        video.current!.srcObject = opened;
        setState("ready");
        const found = (await navigator.mediaDevices.enumerateDevices()).filter(({ kind }) => kind === "videoinput");
        // Asking again only when the list changed keeps the running picture.
        setDevices((known) => (known.length ? known : found.map(({ deviceId }) => deviceId)));
      })
      .catch(() => !closed && setState("none"));
    if (!navigator.mediaDevices) setState("none");
    return () => {
      closed = true;
      stream?.getTracks().forEach((item) => item.stop());
    };
    // `devices` is filled by the first run and must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [device, attempt]);
  useEffect(() => root.current?.focus(), []);

  async function save(kind: "photo" | "video", blob: Blob) {
    const ref = await storeBlob(blob).catch(() => null);
    if (!ref) return toast(windowId, "There is no space left for this picture");
    const type = blob.type.split(";")[0]!;
    const name = `${kind === "photo" ? "IMG" : "VID"}_${stamp(new Date())}.${type.split("/")[1] === "jpeg" ? "jpg" : type.split("/")[1]}`;
    tryFs((current) => {
      const ready = mkdir(current, FOLDERS[kind], true);
      return writeBlob(ready, `${FOLDERS[kind]}/${uniqueName(ready, FOLDERS[kind], name)}`, ref, type, blob.size);
    }, "Save");
  }
  function takePhoto() {
    const source = video.current!;
    if (!source.videoWidth) return;
    const canvas = Object.assign(document.createElement("canvas"), {
      width: source.videoWidth,
      height: source.videoHeight,
    });
    const paint = canvas.getContext("2d")!;
    if (mirror) paint.setTransform(-1, 0, 0, 1, canvas.width, 0);
    paint.drawImage(source, 0, 0);
    setFlash((count) => count + 1);
    canvas.toBlob((blob) => blob && void save("photo", blob), "image/jpeg", 0.92);
  }
  async function startVideo() {
    const picture = video.current!.srcObject as MediaStream;
    // Without a microphone the video is silent.
    const sound = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => null);
    const next = new MediaRecorder(new MediaStream([...picture.getVideoTracks(), ...(sound?.getAudioTracks() ?? [])]));
    const parts: Blob[] = [];
    next.ondataavailable = (event) => parts.push(event.data);
    next.onstop = () => {
      sound?.getTracks().forEach((item) => item.stop());
      setRecorder(null);
      void save("video", new Blob(parts, { type: next.mimeType || "video/webm" }));
    };
    next.start();
    setSeconds(0);
    setRecorder(next);
  }
  const shoot = () => (mode === "photo" ? takePhoto() : void startVideo());
  const onTime = useEffectEvent(shoot);
  const press = () => {
    if (recorder) return recorder.stop();
    if (countdown !== null) return setCountdown(null);
    if (state !== "ready") return;
    if (delay) setCountdown(delay);
    else shoot();
  };
  useEffect(() => {
    if (countdown === null) return;
    const timer = setTimeout(() => {
      if (countdown > 1) return setCountdown(countdown - 1);
      setCountdown(null);
      onTime();
    }, 1000);
    return () => clearTimeout(timer);
  }, [countdown]);
  useEffect(() => {
    if (!recorder) return;
    const timer = setInterval(() => setSeconds((current) => current + 1), 1000);
    return () => clearInterval(timer);
  }, [recorder]);

  return (
    <div
      ref={root}
      tabIndex={-1}
      className="relative h-full overflow-hidden bg-black text-white outline-none"
      onKeyDown={(event) => {
        if (![" ", "Enter"].includes(event.key) || (event.target as HTMLElement).closest("button")) return;
        event.preventDefault();
        press();
      }}
    >
      <HeaderSlot windowId={windowId}>
        <HeaderButton
          label={`Countdown: ${delay ? `${delay} seconds` : "off"}`}
          active={delay > 0}
          onClick={(event) =>
            useOS.getState().openPopover(
              event.currentTarget,
              COUNTDOWNS.map((value) => ({
                label: value ? `${value} Seconds` : "No Countdown",
                checked: value === delay,
                action: () => setDelay(value),
              })),
              "start",
            )
          }
        >
          <Timer />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="camera"
        shortcuts={[{ title: "Camera", shortcuts: [["Space", "Take picture, or start and stop a video"]] }]}
        items={[{ label: "Mirror Picture", checked: mirror, action: () => setMirror(!mirror) }]}
      />
      <video
        ref={video}
        autoPlay
        muted
        playsInline
        className={`size-full object-contain ${state === "ready" ? "" : "invisible"} ${mirror ? "-scale-x-100" : ""}`}
      />
      {state === "none" && (
        <div className="absolute inset-0 pb-24 [&_h2]:text-white [&_p]:text-white/70">
          <StatusPage
            icon={<CameraIcon className="text-white/50" />}
            title="No Camera Found"
            description="Connect a camera device, or allow this page to use it"
          >
            <button
              className="btn btn-accent !h-10 !rounded-full px-6 font-bold"
              onClick={() => setAttempt(attempt + 1)}
            >
              Try Again
            </button>
          </StatusPage>
        </div>
      )}
      {flash > 0 && <div key={flash} className="anim-flash pointer-events-none absolute inset-0 bg-white" />}
      {countdown !== null && (
        <span
          key={countdown}
          className="anim-pop absolute inset-0 grid place-items-center text-9xl font-bold drop-shadow-lg"
        >
          {countdown}
        </span>
      )}
      {recorder && (
        <span
          role="timer"
          className="absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-3 py-1 text-sm tabular-nums"
        >
          <i className="size-2.5 animate-pulse rounded-full bg-[#e01b24]" />
          {formatPosition(seconds)}
        </span>
      )}
      <div className="absolute inset-x-0 bottom-0 flex flex-col items-center gap-3 bg-gradient-to-t from-black/70 pb-4 pt-8">
        <div className="grid w-full max-w-sm grid-cols-3 items-center justify-items-center">
          <button
            aria-label="Open Last Picture"
            disabled={!last}
            className="grid size-12 place-items-center overflow-hidden rounded-full border-2 border-white/60 bg-white/10 disabled:opacity-0"
            onClick={() => last && openPath(last)}
          >
            {last &&
              (fs[last]!.mime?.startsWith("image/") ? (
                <img src={contentUrl(fs[last]!.content!)} alt="" className="size-full object-cover" />
              ) : (
                <Video className="size-5" />
              ))}
          </button>
          <button
            aria-label={
              recorder
                ? "Stop Recording"
                : countdown !== null
                  ? "Cancel"
                  : mode === "photo"
                    ? "Take Picture"
                    : "Record Video"
            }
            disabled={state !== "ready"}
            className="grid size-16 place-items-center rounded-full border-4 border-white disabled:opacity-40"
            onClick={press}
          >
            <i
              className={`transition-all ${recorder ? "size-6 rounded-md bg-[#e01b24]" : mode === "video" ? "size-12 rounded-full bg-[#e01b24]" : "size-12 rounded-full bg-white hover:bg-white/80"}`}
            />
          </button>
          <button
            aria-label="Switch Camera"
            title="Switch Camera"
            className={`grid size-12 place-items-center rounded-full bg-white/15 hover:bg-white/25 [&>svg]:size-5 ${devices.length > 1 ? "" : "invisible"}`}
            onClick={() => setDevice((device + 1) % devices.length)}
          >
            <CameraSwitch />
          </button>
        </div>
        <div role="tablist" aria-label="Mode" className="flex rounded-full bg-white/15 p-0.5 text-sm">
          {(["photo", "video"] as const).map((item) => (
            <button
              key={item}
              role="tab"
              aria-selected={mode === item}
              disabled={!!recorder}
              className={`rounded-full px-4 py-1 capitalize ${mode === item ? "bg-white font-bold text-black" : ""}`}
              onClick={() => setMode(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
