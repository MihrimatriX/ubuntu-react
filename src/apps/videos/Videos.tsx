// Videos (Totem 43): the videos and music in your home folder as a grid, and a player with on-screen controls that
// fade while it plays. Files come from the VFS; codecs and decoding are the browser's own.
import { useEffect, useRef, useState } from "react";
import { contentUrl } from "../../os/blobs";
import { HOME, basename, dirname, list, mkdir, uniqueName, write, type Fs } from "../../os/fs";
import { ICONS } from "../../os/icons";
import { useOS } from "../../os/store";
import {
  ArrowLeft,
  Fullscreen,
  Pause,
  Play,
  Plus,
  SkipBack,
  SkipForward,
  Unfullscreen,
  Video as VideoIcon,
} from "../../os/symbolic";
import { hasRealFiles, importDrop, pickFiles } from "../../os/transfer";
import { HeaderButton, MainMenu, StatusPage, toast, type ShortcutGroup } from "../../shell/adw";
import { HeaderSlot, Range } from "../../shell/chrome";
import { VolumeIcon } from "../../shell/TopBar";
import type { AppProps } from "../registry";
import { formatPosition, isMedia, mediaFiles, neighbour } from "./media";

const VIDEOS = `${HOME}/Videos`;
const SPEEDS = [0.75, 1, 1.25, 1.5, 2];
const HIDE_MS = 2500;

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Playback",
    shortcuts: [
      ["Space", "Play or pause"],
      ["→", "Skip forward 15 seconds"],
      ["←", "Skip back 15 seconds"],
      ["N", "Next"],
      ["B", "Previous"],
      ["↑", "Increase volume"],
      ["↓", "Decrease volume"],
    ],
  },
  {
    title: "General",
    shortcuts: [
      ["Ctrl+O", "Add local video"],
      ["Ctrl+Alt+S", "Take screenshot"],
      ["F11", "Full screen"],
      ["Escape", "Leave full screen"],
      ["Alt+←", "Back to the videos"],
    ],
  },
];

export default function Videos({ windowId, filePath }: AppProps) {
  const fs = useOS((state) => state.fs);
  const [path, setPath] = useState(filePath ?? null);
  const root = useRef<HTMLDivElement>(null);
  const node = path ? fs[path] : undefined;

  useEffect(() => {
    if (filePath) setPath(filePath);
  }, [filePath]);
  useEffect(() => {
    if (!path) root.current?.focus();
    useOS.getState().patchWindow(windowId, { title: path ? basename(path) : "Videos" });
  }, [path, windowId]);

  const open = (paths: string[]) => {
    const { fs: current } = useOS.getState();
    const first = paths.find((item) => isMedia(current[item]));
    if (first) setPath(first);
    else if (paths.length) toast(windowId, "This file is not a video");
  };
  const add = () => void pickFiles(VIDEOS, "video/*,audio/*").then(open);

  return (
    <div
      ref={root}
      tabIndex={0}
      className="relative h-full bg-view outline-none"
      onKeyDown={(event) => {
        if (event.ctrlKey && event.key.toLowerCase() === "o") add();
        else if (event.altKey && event.key === "ArrowLeft") setPath(null);
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
      onDragOver={(event) => hasRealFiles(event.dataTransfer) && event.preventDefault()}
      onDrop={(event) => {
        if (!hasRealFiles(event.dataTransfer)) return;
        event.preventDefault();
        void importDrop(VIDEOS, event.dataTransfer).then(open);
      }}
    >
      <HeaderSlot windowId={windowId}>
        {path ? (
          <HeaderButton label="Back" onClick={() => setPath(null)}>
            <ArrowLeft />
          </HeaderButton>
        ) : (
          <HeaderButton label="Add Local Video…" onClick={add}>
            <Plus />
          </HeaderButton>
        )}
      </HeaderSlot>
      {path && node?.content ? (
        <Player key={path} windowId={windowId} path={path} fs={fs} onPlay={setPath} />
      ) : path ? (
        <StatusPage icon={<VideoIcon />} title="Could Not Play Video" description="The file no longer exists" />
      ) : (
        <Library fs={fs} onOpen={setPath} onAdd={add} />
      )}
      {!path && <MainMenu windowId={windowId} appId="videos" shortcuts={SHORTCUTS} />}
    </div>
  );
}

function Library({ fs, onOpen, onAdd }: { fs: Fs; onOpen: (path: string) => void; onAdd: () => void }) {
  const files = mediaFiles(fs);
  if (!files.length)
    return (
      <StatusPage
        icon={<VideoIcon />}
        title="No Videos Found"
        description="Add a video from your computer, or drop one here"
      >
        <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={onAdd}>
          Add Local Video…
        </button>
      </StatusPage>
    );
  return (
    <ul className="grid h-full content-start grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-5 overflow-y-auto p-6">
      {files.map((path) => {
        const { content = "", mime = "" } = fs[path]!;
        return (
          <li key={path}>
            <button className="group w-full text-center text-sm" title={path} onClick={() => onOpen(path)}>
              <span className="grid aspect-video place-items-center overflow-hidden rounded-lg bg-black shadow ring-accent group-hover:ring-2">
                {mime.startsWith("video/") ? (
                  <video
                    muted
                    preload="metadata"
                    src={`${contentUrl(content)}#t=1`}
                    className="size-full object-cover"
                  />
                ) : (
                  <img src={ICONS["audio-file"]} alt="" className="size-16" />
                )}
              </span>
              <span className="mt-2 block truncate">{basename(path)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const osd = "grid size-9 place-items-center rounded-full hover:bg-white/15 disabled:opacity-40 [&>svg]:size-4";

function Player({
  windowId,
  path,
  fs,
  onPlay,
}: {
  windowId: string;
  path: string;
  fs: Fs;
  onPlay: (path: string) => void;
}) {
  const { playerVolume, playerRepeat, volume } = useOS((state) => state.settings);
  const full = useOS((state) => !!state.windows.find((win) => win.id === windowId)?.full);
  const { setSetting, patchWindow } = useOS.getState();
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [failed, setFailed] = useState(false);
  // Recordings made by a browser do not say how long they are; seeking past the end makes the decoder find out.
  const measuring = useRef(false);
  const [controls, setControls] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const node = fs[path]!;
  const isAudio = !!node.mime?.startsWith("audio/");
  const siblings = list(fs, dirname(path))
    .map((name) => `${dirname(path)}/${name}`)
    .filter((item) => isMedia(fs[item]));
  const [previous, next] = [neighbour(siblings, path, -1), neighbour(siblings, path, 1)];

  // The player's own volume, below the system's.
  useEffect(() => {
    if (video.current) video.current.volume = Math.min(1, playerVolume * (volume / 100));
  }, [playerVolume, volume]);
  useEffect(() => {
    if (video.current) video.current.playbackRate = speed;
  }, [speed]);
  useEffect(() => {
    stage.current?.focus();
    return () => clearTimeout(hideTimer.current);
  }, []);

  const reveal = () => {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setControls(false), HIDE_MS);
  };
  const togglePlay = () => {
    const player = video.current!;
    if (player.paused) void player.play().catch(() => undefined);
    else player.pause();
    reveal();
  };
  const seek = (seconds: number) => {
    const player = video.current!;
    player.currentTime = Math.min(player.duration || 0, Math.max(0, seconds));
    setPosition(player.currentTime);
    reveal();
  };
  const setVolume = (value: number) => {
    setSetting("playerVolume", Math.min(1, Math.max(0, Math.round(value * 20) / 20)));
    reveal();
  };
  const setFull = (value: boolean) => patchWindow(windowId, { full: value });

  const screenshot = () => {
    const player = video.current!;
    if (!player.videoWidth) return;
    const canvas = Object.assign(document.createElement("canvas"), {
      width: player.videoWidth,
      height: player.videoHeight,
    });
    canvas.getContext("2d")!.drawImage(player, 0, 0);
    const folder = `${HOME}/Pictures`;
    const name = `Screenshot from ${basename(path)} - ${formatPosition(player.currentTime).replace(/:/g, "-")}.webp`;
    useOS.getState().updateFs((current) => {
      const ready = mkdir(current, folder, true);
      return write(ready, `${folder}/${uniqueName(ready, folder, name)}`, canvas.toDataURL("image/webp", 0.9));
    });
    toast(windowId, "Screenshot saved in Pictures");
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if ((event.target as HTMLElement).closest("button, input") && [" ", "Enter"].includes(event.key)) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey && event.altKey && key === "s") screenshot();
    else if (event.ctrlKey || event.altKey) return;
    else if (key === " " || key === "p") togglePlay();
    else if (event.key === "ArrowRight") seek(position + 15);
    else if (event.key === "ArrowLeft") seek(position - 15);
    else if (event.key === "ArrowUp") setVolume(playerVolume + 0.05);
    else if (event.key === "ArrowDown") setVolume(playerVolume - 0.05);
    else if (key === "n" && next) onPlay(next);
    else if (key === "b" && previous) onPlay(previous);
    else if (key === "f") setFull(!full);
    else if (event.key === "Escape" && full) setFull(false);
    else return;
    event.preventDefault();
  };

  const visible = controls || !playing || isAudio;
  return (
    <div
      ref={stage}
      tabIndex={0}
      onKeyDown={onKeyDown}
      className={`relative grid h-full place-items-center overflow-hidden bg-black text-white outline-none ${visible ? "" : "cursor-none"}`}
      onPointerMove={reveal}
      onPointerLeave={() => setControls(false)}
    >
      <video
        ref={video}
        src={contentUrl(node.content!)}
        autoPlay
        loop={playerRepeat && siblings.length < 2}
        className={isAudio ? "hidden" : "size-full object-contain"}
        onClick={togglePlay}
        onDoubleClick={() => setFull(!full)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(event) => {
          const player = event.currentTarget;
          measuring.current = player.duration === Infinity;
          if (measuring.current) player.currentTime = Number.MAX_SAFE_INTEGER;
          player.volume = Math.min(1, playerVolume * (volume / 100));
        }}
        onDurationChange={(event) => {
          const player = event.currentTarget;
          if (!Number.isFinite(player.duration)) return;
          setDuration(player.duration);
          if (!measuring.current) return;
          measuring.current = false;
          player.currentTime = 0;
          void player.play().catch(() => undefined);
        }}
        onTimeUpdate={(event) => !measuring.current && setPosition(event.currentTarget.currentTime)}
        onEnded={() => {
          if (measuring.current) return;
          if (next) onPlay(next);
          else if (playerRepeat && siblings[0]) onPlay(siblings[0]);
        }}
        onError={() => setFailed(true)}
      />
      {isAudio && !failed && (
        <div className="flex flex-col items-center gap-4 pb-16" onDoubleClick={() => setFull(!full)}>
          <img src={ICONS["audio-file"]} alt="" className="size-32" />
          <span className="max-w-[80%] truncate font-bold">{basename(path)}</span>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 grid place-items-center p-8 text-center">
          <div>
            <h2 className="text-xl font-bold">Unable to Play This File</h2>
            <p className="mt-2 text-sm opacity-70">
              This browser has no decoder for {node.mime ?? "this format"}, or the file is damaged.
            </p>
          </div>
        </div>
      )}
      {!failed && (
        <div
          role="toolbar"
          aria-label="Playback"
          className={`absolute inset-x-4 bottom-4 mx-auto flex max-w-[720px] items-center gap-1.5 rounded-2xl bg-[#2b2b2b]/90 px-3 py-1.5 text-xs tabular-nums shadow-xl backdrop-blur transition-opacity duration-200 ${visible ? "" : "pointer-events-none opacity-0"}`}
        >
          <button
            aria-label="Previous"
            title="Previous"
            className={osd}
            disabled={!previous}
            onClick={() => previous && onPlay(previous)}
          >
            <SkipBack />
          </button>
          <button aria-label={playing ? "Pause" : "Play"} title="Play / Pause" className={osd} onClick={togglePlay}>
            {playing ? <Pause /> : <Play />}
          </button>
          <button aria-label="Next" title="Next" className={osd} disabled={!next} onClick={() => next && onPlay(next)}>
            <SkipForward />
          </button>
          <span className="ml-1 w-12 text-right">{formatPosition(position)}</span>
          <Range
            label="Position"
            className="mx-1 min-w-0 flex-1"
            max={duration || 1}
            step={0.1}
            value={Math.min(position, duration || 1)}
            onChange={seek}
          />
          <span className="w-12">{formatPosition(duration)}</span>
          <VolumeIcon volume={playerVolume * 100} className="ml-1 size-4 shrink-0" />
          <Range label="Volume" className="w-20" max={1} step={0.05} value={playerVolume} onChange={setVolume} />
          <button
            aria-label={full ? "Leave Full Screen" : "Full Screen"}
            title={full ? "Leave Full Screen" : "Full Screen"}
            className={osd}
            onClick={() => setFull(!full)}
          >
            {full ? <Unfullscreen /> : <Fullscreen />}
          </button>
        </div>
      )}
      <MainMenu
        windowId={windowId}
        appId="videos"
        shortcuts={SHORTCUTS}
        items={[
          { label: "Repeat", checked: playerRepeat, action: () => setSetting("playerRepeat", !playerRepeat) },
          {
            label: "Take Screenshot",
            shortcut: "Ctrl+Alt+S",
            disabled: isAudio || failed,
            action: screenshot,
          },
          {
            label: "Show in Folder",
            action: () => useOS.getState().openApp("files", { filePath: dirname(path), newWindow: true }),
          },
          "separator",
          { label: "Speed", heading: true },
          ...SPEEDS.map((value) => ({
            label: value === 1 ? "Normal" : `× ${value}`,
            checked: value === speed,
            action: () => setSpeed(value),
          })),
        ]}
      />
    </div>
  );
}
