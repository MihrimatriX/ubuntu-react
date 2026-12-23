// GNOME Sound Recorder: one big button records the microphone, a live level shows that it is listening, and the
// recordings are files in ~/Recordings that play right in the list.
import { useEffect, useRef, useState } from "react";
import { contentUrl, storeBlob } from "../../os/blobs";
import { HOME, basename, list, mkdir, rm, uniqueName, writeBlob } from "../../os/fs";
import { openPath, renamePath } from "../../os/launch";
import { tryFs, useOS } from "../../os/store";
import { Edit, FolderOpen, Pause, Play, Trash2 } from "../../os/symbolic";
import { Microphone, Record, Stop } from "../../os/symbolic-apps";
import { HeaderButton, MainMenu, StatusPage, toast } from "../../shell/adw";
import { Dialog, HeaderSlot, Range } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { formatPosition } from "../videos/media";

const FOLDER = `${HOME}/Recordings`;
const BARS = 60;

type Session = { recorder: MediaRecorder; stream: MediaStream; context: AudioContext; canceled: boolean };

export default function SoundRecorder({ windowId }: AppProps) {
  const fs = useOS((state) => state.fs);
  const [session, setSession] = useState<Session | null>(null);
  const [paused, setPaused] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ path: string; name: string } | null>(null);
  const live = useRef<Session | null>(null);
  const files =
    fs[FOLDER]?.type === "dir"
      ? list(fs, FOLDER)
          .map((name) => `${FOLDER}/${name}`)
          .filter((path) => fs[path]!.mime?.startsWith("audio/"))
          .sort((a, b) => fs[b]!.mtime - fs[a]!.mtime)
      : [];

  const release = ({ stream, context }: Session) => {
    stream.getTracks().forEach((item) => item.stop());
    void context.close();
    live.current = null;
  };
  // Closing the window lets go of the microphone.
  useEffect(
    () => () => {
      if (live.current) release(live.current);
    },
    [],
  );

  async function record() {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return toast(windowId, "The microphone is not available");
    }
    setPlaying(null);
    const recorder = new MediaRecorder(stream);
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    context.createMediaStreamSource(stream).connect(analyser);
    const parts: Blob[] = [];
    const next: Session = { recorder, stream, context, canceled: false };
    const type = recorder.mimeType.split(";")[0] || "audio/webm";
    const samples = new Uint8Array(analyser.fftSize);
    let elapsed = 0;
    setSeconds(0);
    setLevels([]);
    const meter = setInterval(() => {
      if (recorder.state !== "recording") return;
      analyser.getByteTimeDomainData(samples);
      const peak = samples.reduce((most, value) => Math.max(most, Math.abs(value - 128)), 0) / 128;
      setLevels((all) => [...all, peak].slice(-BARS));
      setSeconds((elapsed += 0.1));
    }, 100);
    recorder.ondataavailable = (event) => parts.push(event.data);
    recorder.onstop = async () => {
      clearInterval(meter);
      release(next);
      setSession(null);
      setPaused(false);
      if (next.canceled) return;
      const blob = new Blob(parts, { type });
      const ref = await storeBlob(blob).catch(() => null);
      if (!ref) return toast(windowId, "There is no space left for this recording");
      const ending = { "audio/mp4": "m4a", "audio/ogg": "ogg" }[type] ?? "webm";
      tryFs((current) => {
        const ready = mkdir(current, FOLDER, true);
        const path = `${FOLDER}/${uniqueName(ready, FOLDER, `Recording ${files.length + 1}.${ending}`)}`;
        return writeBlob(ready, path, ref, type, blob.size);
      }, "Save recording");
    };
    recorder.start();
    live.current = next;
    setSession(next);
  }
  const finish = (canceled: boolean) => {
    if (!session) return;
    session.canceled = canceled;
    session.recorder.stop();
  };

  return (
    <div
      className="relative flex h-full flex-col outline-none"
      tabIndex={-1}
      onKeyDown={(event) => {
        if (!event.ctrlKey || event.key.toLowerCase() !== "r" || session) return;
        event.preventDefault();
        void record();
      }}
    >
      <HeaderSlot windowId={windowId}>
        {!session && (
          <button className="btn btn-danger" onClick={() => void record()}>
            <Record className="size-4" /> Record
          </button>
        )}
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="sound-recorder"
        items={[{ label: "Open Recordings Folder", disabled: !fs[FOLDER], action: () => openPath(FOLDER) }]}
        shortcuts={[{ title: "Recorder", shortcuts: [["Ctrl+R", "Record"]] }]}
      />
      {session ? (
        <section className="grid flex-1 content-center justify-items-center gap-6 p-6" aria-label="Recording">
          <p className="text-5xl font-light tabular-nums">{formatPosition(seconds)}</p>
          <div className="flex h-24 w-full max-w-md items-center justify-end gap-0.5">
            {levels.map((level, index) => (
              <i
                key={index}
                className="w-1 shrink-0 rounded-full bg-[#c01c28]"
                style={{ height: `${Math.max(4, level * 100)}%` }}
              />
            ))}
          </div>
          <div className="flex items-center gap-4">
            <button className="btn !h-11 !rounded-full px-5" onClick={() => finish(true)}>
              Cancel
            </button>
            <button
              aria-label="Stop"
              className="grid size-16 place-items-center rounded-full bg-[#c01c28] text-white hover:brightness-110 [&>svg]:size-6"
              onClick={() => finish(false)}
            >
              <Stop />
            </button>
            <button
              className="btn !h-11 !rounded-full px-5"
              onClick={() => {
                if (paused) session.recorder.resume();
                else session.recorder.pause();
                setPaused(!paused);
              }}
            >
              {paused ? "Resume" : "Pause"}
            </button>
          </div>
        </section>
      ) : files.length ? (
        <ul className="flex-1 overflow-y-auto p-4">
          <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-view">
            {files.map((path) => (
              <li key={path} className="px-3 py-2 text-sm">
                <div className="flex items-center gap-1">
                  <button
                    className="min-w-0 flex-1 py-1 text-left"
                    onClick={() => setPlaying(playing === path ? null : path)}
                  >
                    <b className="block truncate">{basename(path).replace(/\.\w+$/, "")}</b>
                    <span className="text-xs text-fg-dim">
                      {new Date(fs[path]!.mtime).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}
                    </span>
                  </button>
                  <HeaderButton
                    label="Rename"
                    onClick={() => setRenaming({ path, name: basename(path).replace(/\.\w+$/, "") })}
                  >
                    <Edit />
                  </HeaderButton>
                  <HeaderButton
                    label="Delete"
                    onClick={() => {
                      const node = fs[path]!;
                      if (playing === path) setPlaying(null);
                      tryFs((current) => rm(current, path), "Delete");
                      toast(windowId, "Recording deleted", {
                        label: "Undo",
                        run: () => useOS.getState().updateFs((current) => ({ ...current, [path]: node })),
                      });
                    }}
                  >
                    <Trash2 />
                  </HeaderButton>
                </div>
                {playing === path && <Player url={contentUrl(fs[path]!.content!)} />}
              </li>
            ))}
          </div>
        </ul>
      ) : (
        <StatusPage
          icon={<Microphone />}
          title="Add Recordings"
          description="Use the Record button to make sound recordings"
        >
          <button
            className="btn !h-10 !rounded-full px-6"
            onClick={() => tryFs((current) => mkdir(current, FOLDER, true)) && openPath(FOLDER)}
          >
            <FolderOpen /> Open Folder
          </button>
        </StatusPage>
      )}
      {renaming && (
        <Dialog
          title="Rename Recording"
          onCancel={() => setRenaming(null)}
          actions={[
            {
              label: "Rename",
              style: "accent",
              disabled: !renaming.name.trim(),
              run: () => {
                renamePath(renaming.path, renaming.name.trim() + basename(renaming.path).match(/\.\w+$/)![0]);
                setRenaming(null);
              },
            },
          ]}
        >
          <input
            autoFocus
            aria-label="Name"
            className="field w-full"
            value={renaming.name}
            onChange={(event) => setRenaming({ ...renaming, name: event.target.value })}
          />
        </Dialog>
      )}
    </div>
  );
}

function Player({ url }: { url: string }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState({ playing: true, at: 0, length: 0 });
  // The browser's recordings do not say how long they are; seeking past the end makes the decoder find out.
  const measuring = useRef(false);
  const volume = useOS(({ settings }) => settings.volume);
  useEffect(() => {
    audio.current!.volume = Math.min(1, volume / 100);
  }, [volume]);
  return (
    <div className="flex items-center gap-3 pb-1 text-xs tabular-nums">
      <audio
        ref={audio}
        src={url}
        onLoadedMetadata={(event) => {
          const player = event.currentTarget;
          measuring.current = player.duration === Infinity;
          if (measuring.current) player.currentTime = Number.MAX_SAFE_INTEGER;
          else void player.play().catch(() => undefined);
        }}
        onDurationChange={(event) => {
          const player = event.currentTarget;
          if (!Number.isFinite(player.duration)) return;
          setState((current) => ({ ...current, length: player.duration }));
          if (!measuring.current) return;
          measuring.current = false;
          player.currentTime = 0;
          void player.play().catch(() => undefined);
        }}
        onTimeUpdate={(event) => {
          const { currentTime } = event.currentTarget;
          if (!measuring.current) setState((current) => ({ ...current, at: currentTime }));
        }}
        onPlay={() => setState((current) => ({ ...current, playing: true }))}
        onPause={() => setState((current) => ({ ...current, playing: false }))}
      />
      <button
        aria-label={state.playing ? "Pause" : "Play"}
        className="btn btn-accent !rounded-full"
        onClick={() => (state.playing ? audio.current!.pause() : void audio.current!.play())}
      >
        {state.playing ? <Pause /> : <Play />}
      </button>
      {formatPosition(state.at)}
      <Range
        label="Position"
        className="flex-1"
        max={state.length || 1}
        step={0.05}
        value={Math.min(state.at, state.length || 1)}
        onChange={(value) => {
          audio.current!.currentTime = value;
        }}
      />
      {formatPosition(state.length)}
    </div>
  );
}
