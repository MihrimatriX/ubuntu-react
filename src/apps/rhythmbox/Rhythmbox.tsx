// Rhythmbox: the music of ~/Music with its tags, a play queue, internet radio, automatic and own playlists, ratings,
// and the browser columns for artists and albums. player.ts plays it; closing the window stops the music.
import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { readTags, tagsFromName, type Tags } from "../../lib/tags";
import { contentBlob, contentUrl } from "../../os/blobs";
import { HOME, basename, dirname, type Fs } from "../../os/fs";
import { openPath } from "../../os/launch";
import { useOS, type MenuItem } from "../../os/store";
import {
  Clock,
  ChevronDown,
  Pause,
  Play,
  Plus,
  Refresh,
  Repeat,
  SkipBack,
  SkipForward,
  StarFilled,
  Volume2,
} from "../../os/symbolic";
import { MusicLibrary, Playlist, PlayQueue, RadioWaves, Shuffle } from "../../os/symbolic-apps";
import { hasRealFiles, importDrop, pickFiles } from "../../os/transfer";
import { HeaderButton, MainMenu, StatusPage, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot, Range } from "../../shell/chrome";
import { VolumeIcon } from "../../shell/TopBar";
import type { AppProps } from "../registry";
import { formatPosition } from "../videos/media";
import { playTrack, seek, skip, stop, togglePlay, usePlayer, type Track } from "./player";

export type Station = { name: string; genre: string; url: string };
export type OwnPlaylist = { id: number; name: string; tracks: string[] };

const MUSIC = `${HOME}/Music`;
const HEAD = 256 * 1024; // tags sit in front of the sound
const RECENT_DAYS = 7;
const STATIONS: Station[] = [
  { name: "Radio Paradise", genre: "Eclectic", url: "https://stream.radioparadise.com/mp3-128" },
  { name: "Radio Paradise: Mellow Mix", genre: "Mellow", url: "https://stream.radioparadise.com/mellow-128" },
  { name: "Radio Paradise: Rock Mix", genre: "Rock", url: "https://stream.radioparadise.com/rock-128" },
  { name: "Radio Paradise: Global Mix", genre: "World", url: "https://stream.radioparadise.com/global-128" },
  { name: "KEXP 90.3 Seattle", genre: "Alternative", url: "https://kexp.streamguys1.com/kexp160.aac" },
  { name: "NPO Klassiek", genre: "Classical", url: "https://icecast.omroep.nl/radio4-bb-mp3" },
];
const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Playback",
    shortcuts: [
      ["Space", "Play or pause"],
      ["Alt+→", "Next track"],
      ["Alt+←", "Previous track"],
      ["Ctrl+U", "Shuffle"],
      ["Ctrl+R", "Repeat"],
    ],
  },
  {
    title: "Library",
    shortcuts: [
      ["Ctrl+F", "Search"],
      ["Ctrl+O", "Import music"],
      ["Enter", "Play the selected track"],
    ],
  },
];

type Info = Tags & { length?: number };
/** Tags by file content, read once per page. */
const useInfo = create<Record<string, Info>>(() => ({}));
const asked = new Set<string>();
function readInfo(content: string, mime: string) {
  if (asked.has(content)) return;
  asked.add(content);
  const put = (info: Info) => useInfo.setState((all) => ({ [content]: { ...all[content], ...info } }));
  void contentBlob(content, mime)
    .then((blob) => blob.slice(0, HEAD).arrayBuffer())
    .then((data) => put(readTags(new Uint8Array(data))));
  const probe = Object.assign(new Audio(), { preload: "metadata", src: contentUrl(content) });
  probe.onloadedmetadata = () => Number.isFinite(probe.duration) && put({ length: probe.duration });
}

const songPaths = (fs: Fs) =>
  Object.keys(fs).filter(
    (path) => path.startsWith(`${HOME}/`) && !path.includes("/.") && fs[path]!.mime?.startsWith("audio/"),
  );

type Song = Track & Info & { path: string; rating: number; plays: number; last: number; added: number };
type SortKey = "track" | "title" | "artist" | "album" | "genre" | "length" | "rating" | "plays";
const COLUMNS: { key: SortKey; label: string; className: string }[] = [
  { key: "title", label: "Title", className: "flex-[3]" },
  { key: "artist", label: "Artist", className: "flex-[2]" },
  { key: "album", label: "Album", className: "flex-[2]" },
  { key: "genre", label: "Genre", className: "flex-1 hidden lg:block" },
  { key: "length", label: "Time", className: "w-12 shrink-0 text-right" },
  { key: "rating", label: "Rating", className: "w-20 shrink-0" },
  { key: "plays", label: "Plays", className: "w-12 shrink-0 text-right" },
];

type Source = "queue" | "music" | "radio" | "top" | "added" | "played" | number;

export default function Rhythmbox({ windowId, filePath }: AppProps) {
  const fs = useOS((state) => state.fs);
  const info = useInfo();
  const {
    musicStats: stats,
    musicPlaylists: playlists,
    radioStations: own,
    playerVolume,
  } = useOS((state) => state.settings);
  const { setSetting } = useOS.getState();
  const player = usePlayer();
  const [source, setSource] = useState<Source>("music");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: "artist", down: false });
  const [artist, setArtist] = useState<string | null>(null);
  const [album, setAlbum] = useState<string | null>(null);
  const [browser, setBrowser] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ kind: "playlist" | "station"; name: string; url: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const songs = useMemo(
    () =>
      songPaths(fs).map((path): Song => {
        const node = fs[path]!;
        const tags = { ...tagsFromName(basename(path)), ...info[node.content!] };
        return {
          ...tags,
          id: path,
          path,
          url: node.content!,
          title: tags.title ?? basename(path),
          artist: tags.artist ?? "Unknown",
          album: tags.album ?? "Unknown",
          added: node.mtime,
          rating: stats[path]?.rating ?? 0,
          plays: stats[path]?.plays ?? 0,
          last: stats[path]?.last ?? 0,
        };
      }),
    [fs, info, stats],
  );
  useEffect(() => songs.forEach(({ url, path }) => readInfo(url, useOS.getState().fs[path]?.mime ?? "")), [songs]);
  useEffect(() => {
    root.current?.focus();
    return stop;
  }, []);
  useEffect(() => {
    const { current } = player;
    useOS.getState().patchWindow(windowId, {
      title: current
        ? current.artist && !current.station
          ? `${current.artist} - ${current.title}`
          : current.title
        : "Rhythmbox",
    });
  }, [player.current, windowId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A song opened from Files.
  const opened = useRef<string>(undefined);
  useEffect(() => {
    const song = songs.find(({ path }) => path === filePath);
    if (!song || opened.current === filePath) return;
    opened.current = filePath;
    playTrack(song, songs);
  }, [filePath, songs]);

  const stations: (Station & { own?: boolean })[] = [...STATIONS, ...own.map((station) => ({ ...station, own: true }))];
  const radio = stations.map((station): Track => ({
    id: station.url,
    title: station.name,
    artist: station.genre,
    album: "",
    url: station.url,
    station: true,
  }));

  const inSource = (): Song[] => {
    if (source === "queue") return player.queue.flatMap(({ id }) => songs.find((song) => song.id === id) ?? []);
    if (source === "top") return songs.filter(({ rating }) => rating >= 4);
    if (source === "added") return songs.filter(({ added }) => Date.now() - added < RECENT_DAYS * 86_400_000);
    if (source === "played") return songs.filter(({ last }) => Date.now() - last < RECENT_DAYS * 86_400_000);
    if (typeof source === "number")
      return (
        playlists
          .find(({ id }) => id === source)
          ?.tracks.flatMap((path) => songs.find((song) => song.id === path) ?? []) ?? []
      );
    return songs;
  };
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const searched = inSource().filter((song) => {
    const text = `${song.title} ${song.artist} ${song.album} ${song.genre ?? ""}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
  const names = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b));
  const artists = names(searched.map((song) => song.artist));
  const albums = names(searched.filter((song) => !artist || song.artist === artist).map((song) => song.album));
  const filtered = searched.filter(
    (song) => !browser || ((!artist || song.artist === artist) && (!album || song.album === album)),
  );
  const compare = (a: Song, b: Song) => {
    const [x, y] = [a[sort.key] ?? "", b[sort.key] ?? ""];
    const order = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return (sort.down ? -order : order) || a.album.localeCompare(b.album) || (a.track ?? 0) - (b.track ?? 0);
  };
  // The queue and your own playlists have an order of their own.
  const shown = source === "queue" || typeof source === "number" ? filtered : filtered.toSorted(compare);

  const add = () => void pickFiles(MUSIC, "audio/*");
  const rate = (path: string, rating: number) =>
    setSetting("musicStats", { ...stats, [path]: { plays: 0, last: 0, ...stats[path], rating } });
  const saveDialog = () => {
    if (!dialog) return;
    const name = dialog.name.trim();
    if (dialog.kind === "station")
      setSetting("radioStations", [...own, { name, genre: "Unknown", url: dialog.url.trim() }]);
    else {
      const id = Date.now();
      setSetting("musicPlaylists", [...playlists, { id, name, tracks: [] }]);
      setSource(id);
    }
    setDialog(null);
  };
  const songMenu = (song: Song): MenuItem[] => [
    { label: "Play", action: () => playTrack(song, shown) },
    { label: "Add to Queue", action: () => usePlayer.setState({ queue: [...player.queue, song] }) },
    ...(source === "queue"
      ? [
          {
            label: "Remove from Play Queue",
            action: () => usePlayer.setState({ queue: player.queue.filter(({ id }) => id !== song.id) }),
          },
        ]
      : []),
    {
      label: "Add to Playlist",
      items: [
        { label: "Add to New Playlist…", action: () => setDialog({ kind: "playlist", name: "", url: "" }) },
        ...(playlists.length ? (["separator"] as const) : []),
        ...playlists.map((list) => ({
          label: list.name,
          action: () =>
            setSetting(
              "musicPlaylists",
              playlists.map((other) => (other === list ? { ...list, tracks: [...list.tracks, song.id] } : other)),
            ),
        })),
      ],
    },
    ...(typeof source === "number"
      ? [
          {
            label: "Remove from Playlist",
            action: () =>
              setSetting(
                "musicPlaylists",
                playlists.map((list) =>
                  list.id === source ? { ...list, tracks: list.tracks.filter((path) => path !== song.id) } : list,
                ),
              ),
          },
        ]
      : []),
    "separator",
    { label: "Browse this Artist", action: () => { setBrowser(true); setArtist(song.artist); setAlbum(null); } }, // prettier-ignore
    { label: "Open Containing Folder", action: () => openPath(dirname(song.path)) },
  ];

  function onKeyDown(event: React.KeyboardEvent) {
    const typing = (event.target as HTMLElement).tagName === "INPUT";
    const key = event.key.toLowerCase();
    if (event.ctrlKey && key === "f") search.current?.focus();
    else if (event.ctrlKey && key === "o") add();
    else if (event.ctrlKey && key === "u") usePlayer.setState({ shuffle: !player.shuffle });
    else if (event.ctrlKey && key === "r") usePlayer.setState({ repeat: !player.repeat });
    else if (event.altKey && key === "arrowright") skip(1);
    else if (event.altKey && key === "arrowleft") skip(-1);
    else if (typing || event.ctrlKey || event.altKey) return;
    else if (key === " ") togglePlay();
    else if (key === "arrowdown" || key === "arrowup") {
      const at = shown.findIndex(({ id }) => id === selected) + (key === "arrowdown" ? 1 : -1);
      setSelected(shown[Math.min(shown.length - 1, Math.max(0, at))]?.id ?? null);
    } else if (key === "enter" && !(event.target as HTMLElement).closest("button")) {
      const song = shown.find(({ id }) => id === selected);
      if (song) playTrack(song, shown);
    } else return;
    event.preventDefault();
  }

  const item = (id: Source, label: string, icon: React.ReactNode, count?: number) => (
    <button
      key={id}
      aria-current={source === id}
      className={`flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-sm [&>svg]:size-4 ${source === id ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
      onClick={() => setSource(id)}
      onContextMenu={(event) => {
        if (typeof id !== "number") return;
        useOS.getState().openMenu(event, [
          {
            label: "Delete Playlist",
            action: () => {
              setSetting("musicPlaylists", playlists.filter((list) => list.id !== id)); // prettier-ignore
              setSource("music");
            },
          },
        ]);
      }}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {!!count && <span className="text-xs text-fg-dim">{count}</span>}
    </button>
  );
  const { current } = player;
  const total = shown.reduce((sum, song) => sum + (song.length ?? 0), 0);

  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="relative flex h-full flex-col text-sm outline-none"
      onDragOver={(event) => hasRealFiles(event.dataTransfer) && event.preventDefault()}
      onDrop={(event) => {
        if (!hasRealFiles(event.dataTransfer)) return;
        event.preventDefault();
        void importDrop(MUSIC, event.dataTransfer);
      }}
    >
      <HeaderSlot windowId={windowId}>
        <HeaderButton label="Previous" disabled={!current || current.station} onClick={() => skip(-1)}>
          <SkipBack />
        </HeaderButton>
        <HeaderButton
          label={player.playing ? "Pause" : "Play"}
          disabled={!current && !shown.length}
          onClick={() => {
            if (current) return togglePlay();
            const song = shown.find(({ id }) => id === selected) ?? shown[0];
            if (song) playTrack(song, shown);
          }}
        >
          {player.playing ? <Pause /> : <Play />}
        </HeaderButton>
        <HeaderButton label="Next" disabled={!current || current.station} onClick={() => skip(1)}>
          <SkipForward />
        </HeaderButton>
        <span className="w-2" />
        <HeaderButton
          label="Repeat"
          active={player.repeat}
          onClick={() => usePlayer.setState({ repeat: !player.repeat })}
        >
          <Repeat />
        </HeaderButton>
        <HeaderButton
          label="Shuffle"
          active={player.shuffle}
          onClick={() => usePlayer.setState({ shuffle: !player.shuffle })}
        >
          <Shuffle />
        </HeaderButton>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <VolumeIcon volume={playerVolume * 100} className="size-4 max-sm:hidden" />
        <Range
          label="Volume"
          className="w-20 max-sm:hidden"
          max={1}
          step={0.05}
          value={playerVolume}
          onChange={(value) => setSetting("playerVolume", value)}
        />
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="rhythmbox"
        shortcuts={SHORTCUTS}
        items={[
          { label: "Import Music…", shortcut: "Ctrl+O", action: add },
          { label: "New Playlist…", action: () => setDialog({ kind: "playlist", name: "", url: "" }) },
          { label: "Add Radio Station…", action: () => setDialog({ kind: "station", name: "", url: "" }) },
          "separator",
          { label: "Show Artist and Album Browser", checked: browser, action: () => setBrowser(!browser) },
        ]}
      />
      {current && (
        <section
          aria-label="Now Playing"
          className="flex h-14 shrink-0 items-center gap-4 border-b border-line bg-view px-4"
        >
          <span className="w-64 min-w-0">
            <b className="block truncate">{current.title}</b>
            <span className="block truncate text-xs text-fg-dim">
              {current.station ? `${current.artist} radio` : `by ${current.artist} from ${current.album}`}
            </span>
          </span>
          {current.station ? (
            <span className="flex flex-1 items-center justify-end gap-2 text-xs text-fg-dim">
              {player.loading && <Refresh className="animate-spin" />}
              {player.loading ? "Buffering" : player.playing ? formatPosition(player.position) : "Paused"}
            </span>
          ) : (
            <>
              <Range
                label="Position"
                className="min-w-0 flex-1"
                step={0.1}
                max={player.duration || 1}
                value={Math.min(player.position, player.duration || 1)}
                onChange={seek}
              />
              <span className="w-24 text-right text-xs tabular-nums">
                {formatPosition(player.position)} / {formatPosition(player.duration)}
              </span>
            </>
          )}
        </section>
      )}
      <div className="flex min-h-0 flex-1">
        <nav aria-label="Sources" className="flex w-48 shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2">
          <h3 className="px-2.5 pb-1 text-xs font-bold text-fg-dim">Library</h3>
          {item("queue", "Play Queue", <PlayQueue />, player.queue.length)}
          {item("music", "Music", <MusicLibrary />, songs.length)}
          {item("radio", "Radio", <RadioWaves />)}
          <h3 className="flex items-center px-2.5 pb-1 pt-4 text-xs font-bold text-fg-dim">
            <span className="flex-1">Playlists</span>
            <button aria-label="New Playlist" onClick={() => setDialog({ kind: "playlist", name: "", url: "" })}>
              <Plus className="size-4" />
            </button>
          </h3>
          {item("top", "My Top Rated", <StarFilled />)}
          {item("added", "Recently Added", <ChevronDown />)}
          {item("played", "Recently Played", <Clock />)}
          {playlists.map((list) => item(list.id, list.name, <Playlist />, list.tracks.length))}
        </nav>
        <div className="flex min-w-0 flex-1 flex-col bg-view">
          <div className="flex items-center gap-2 border-b border-line p-2">
            {source === "radio" ? (
              <button className="btn" onClick={() => setDialog({ kind: "station", name: "", url: "" })}>
                <Plus /> Add
              </button>
            ) : (
              <>
                <button className="btn shrink-0" onClick={add}>
                  Import
                </button>
                <button className="btn shrink-0" aria-pressed={browser} onClick={() => setBrowser(!browser)}>
                  Browse
                </button>
                <input
                  ref={search}
                  type="search"
                  className="field ml-auto w-56 min-w-0"
                  placeholder="Search all fields"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </>
            )}
          </div>
          {source === "radio" ? (
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {radio.map((station, index) => (
                <li key={station.id}>
                  <button
                    className={`flex h-10 w-full items-center gap-3 px-3 text-left hover:bg-hover focus:bg-accent/20 ${current?.id === station.id ? "font-bold" : ""}`}
                    // A key press clicks once; the pointer plays with a double-click, like every list here.
                    onClick={(event) => !event.detail && playTrack(station, radio)}
                    onDoubleClick={() => playTrack(station, radio)}
                    onContextMenu={(event) => {
                      if (!stations[index]!.own) return;
                      useOS.getState().openMenu(event, [
                        { label: "Remove", action: () => setSetting("radioStations", own.filter(({ url }) => url !== station.url)) }, // prettier-ignore
                      ]);
                    }}
                  >
                    {current?.id === station.id && player.playing ? (
                      <Volume2 className="text-accent" />
                    ) : (
                      <RadioWaves className="text-fg-dim" />
                    )}
                    <span className="flex-1 truncate">{station.title}</span>
                    <span className="text-xs text-fg-dim">{station.artist}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : !songs.length ? (
            <StatusPage
              compact
              icon={<MusicLibrary />}
              title="Your Music Library is Empty"
              description="Import songs from your computer, or drop them here. The Radio works right away."
            >
              <button className="btn btn-accent !h-10 !rounded-full px-6 font-bold" onClick={add}>
                Import Music…
              </button>
            </StatusPage>
          ) : (
            <>
              {browser && (
                <div className="grid h-36 shrink-0 grid-cols-2 divide-x divide-line border-b border-line">
                  {(
                    [
                      [
                        "Artist",
                        artists,
                        artist,
                        (name: string | null) => {
                          setArtist(name);
                          setAlbum(null);
                        },
                      ],
                      ["Album", albums, album, setAlbum],
                    ] as const
                  ).map(([label, list, chosen, choose]) => (
                    <ul key={label} aria-label={label} className="overflow-y-auto">
                      {[null, ...list].map((name) => (
                        <li key={name ?? ""}>
                          <button
                            className={`h-7 w-full truncate px-3 text-left ${chosen === name ? "bg-accent text-white" : "hover:bg-hover"}`}
                            onClick={() => choose(name)}
                          >
                            {name ?? `All ${list.length} ${label.toLowerCase()}s`}
                          </button>
                        </li>
                      ))}
                    </ul>
                  ))}
                </div>
              )}
              <div
                role="row"
                className="flex h-8 shrink-0 items-center gap-3 border-b border-line px-3 pl-9 text-xs font-bold text-fg-dim"
              >
                {COLUMNS.map(({ key, label, className }) => (
                  <button
                    key={key}
                    className={`min-w-0 truncate ${className.includes("text-right") ? "" : "text-left"} ${className}`}
                    onClick={() => setSort({ key, down: sort.key === key && !sort.down })}
                  >
                    {label}
                    {sort.key === key && (sort.down ? " ↓" : " ↑")}
                  </button>
                ))}
              </div>
              <div role="listbox" aria-label="Songs" className="min-h-0 flex-1 overflow-y-auto">
                {shown.map((song) => (
                  <div
                    key={song.id}
                    role="option"
                    aria-selected={selected === song.id}
                    className={`flex h-8 items-center gap-3 px-3 ${selected === song.id ? "bg-accent/20" : "odd:bg-hover/40 hover:bg-hover"} ${current?.id === song.id ? "font-bold" : ""}`}
                    onClick={() => setSelected(song.id)}
                    onDoubleClick={() => playTrack(song, shown)}
                    onContextMenu={(event) => {
                      setSelected(song.id);
                      useOS.getState().openMenu(event, songMenu(song));
                    }}
                  >
                    <span className="w-3 shrink-0">
                      {current?.id === song.id &&
                        (player.playing ? (
                          <Volume2 className="size-3.5 text-accent" />
                        ) : (
                          <Pause className="size-3.5" />
                        ))}
                    </span>
                    {COLUMNS.map(({ key, className }) => (
                      <span key={key} className={`min-w-0 truncate ${className}`}>
                        {key === "rating" ? (
                          <Stars value={song.rating} onChange={(rating) => rate(song.id, rating)} />
                        ) : key === "length" ? (
                          song.length ? (
                            formatPosition(song.length)
                          ) : (
                            ""
                          )
                        ) : (
                          song[key]
                        )}
                      </span>
                    ))}
                  </div>
                ))}
                {!shown.length && <p className="p-8 text-center text-fg-dim">No songs here</p>}
              </div>
            </>
          )}
          <footer className="h-7 shrink-0 border-t border-line px-3 text-xs leading-7 text-fg-dim" role="status">
            {source === "radio"
              ? `${stations.length} stations`
              : `${shown.length} ${shown.length === 1 ? "song" : "songs"}${total ? `, ${Math.round(total / 60)} minutes` : ""}`}
          </footer>
        </div>
      </div>
      {dialog && (
        <Dialog
          title={dialog.kind === "playlist" ? "New Playlist" : "New Internet Radio Station"}
          onCancel={() => setDialog(null)}
          actions={[
            {
              label: dialog.kind === "playlist" ? "Create" : "Add",
              style: "accent",
              disabled:
                !dialog.name.trim() || (dialog.kind === "station" && !/^https?:\/\/\S+$/.test(dialog.url.trim())),
              run: saveDialog,
            },
          ]}
        >
          <div className="flex flex-col gap-2">
            <input
              autoFocus
              className="field"
              placeholder="Name"
              value={dialog.name}
              onChange={(event) => setDialog({ ...dialog, name: event.target.value })}
            />
            {dialog.kind === "station" && (
              <input
                className="field"
                placeholder="https://… (address of the stream)"
                value={dialog.url}
                onChange={(event) => setDialog({ ...dialog, url: event.target.value })}
              />
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Stars({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return (
    <span className="flex" role="group" aria-label={`Rating: ${value} of 5`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          tabIndex={-1}
          aria-label={`${star} stars`}
          className={star <= value ? "text-accent" : "text-fg/15 hover:text-fg/40"}
          onClick={(event) => {
            event.stopPropagation();
            onChange(star === value ? 0 : star);
          }}
        >
          <StarFilled className="size-3.5" />
        </button>
      ))}
    </span>
  );
}
