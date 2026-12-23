// Rhythmbox's engine, apart from its window: one <audio> element, the list it plays from, shuffle and repeat, and the
// play counts. It tells the desktop what is playing.
import { create } from "zustand";
import { contentUrl } from "../../os/blobs";
import { ICONS } from "../../os/icons";
import { useNowPlaying } from "../../os/media";
import { notify, useOS } from "../../os/store";

export type Track = { id: string; title: string; artist: string; album: string; url: string; station?: boolean };
type Player = {
  list: Track[];
  current: Track | null;
  playing: boolean;
  loading: boolean;
  position: number;
  duration: number;
  shuffle: boolean;
  repeat: boolean;
  /** Tracks put in front of everything else. */
  queue: Track[];
};
export const usePlayer = create<Player>(() => ({
  list: [],
  current: null,
  playing: false,
  loading: false,
  position: 0,
  duration: 0,
  shuffle: false,
  repeat: false,
  queue: [],
}));

let audio: HTMLAudioElement | undefined;
let played: Track[] = [];

function element(): HTMLAudioElement {
  if (audio) return audio;
  audio = new Audio();
  audio.ontimeupdate = () => usePlayer.setState({ position: audio!.currentTime });
  audio.ondurationchange = () =>
    usePlayer.setState({ duration: Number.isFinite(audio!.duration) ? audio!.duration : 0 });
  audio.onplay = () => usePlayer.setState({ playing: true });
  audio.onpause = () => usePlayer.setState({ playing: false });
  audio.onwaiting = () => usePlayer.setState({ loading: true });
  audio.onplaying = () => usePlayer.setState({ loading: false });
  audio.onended = () => {
    const { current } = usePlayer.getState();
    if (current) count(current);
    skip(1);
  };
  audio.onerror = () => {
    const { current } = usePlayer.getState();
    usePlayer.setState({ playing: false, loading: false });
    if (!current || !audio?.getAttribute("src")) return;
    notify({
      title: `Couldn’t play “${current.title}”`,
      body: current.station ? "The station does not answer." : "This browser has no decoder for the file.",
      icon: ICONS.rhythmbox,
    });
  };
  return audio;
}

/** A finished song counts as played. */
function count(track: Track) {
  if (track.station) return;
  const { settings, setSetting } = useOS.getState();
  const old = settings.musicStats[track.id];
  setSetting("musicStats", {
    ...settings.musicStats,
    [track.id]: { rating: 0, ...old, plays: (old?.plays ?? 0) + 1, last: Date.now() },
  });
}

function load(track: Track) {
  const player = element();
  usePlayer.setState({ current: track, position: 0, duration: 0, loading: true });
  player.src = contentUrl(track.url);
  player.volume = volumeNow();
  void player.play().catch(() => undefined);
}
const volumeNow = () => {
  const { volume, playerVolume } = useOS.getState().settings;
  return Math.min(1, playerVolume * (volume / 100));
};

/** Plays `track`, going on through `list` afterwards. */
export function playTrack(track: Track, list: Track[]) {
  const { current } = usePlayer.getState();
  if (current) played = [...played.slice(-99), current];
  usePlayer.setState({ list });
  load(track);
}
export function togglePlay() {
  const { current, list } = usePlayer.getState();
  if (!current) return list[0] && playTrack(list[0], list);
  const player = element();
  if (!player.paused) player.pause();
  // A paused station has moved on: join it again.
  else if (current.station) load(current);
  else void player.play().catch(() => undefined);
}
export function seek(seconds: number) {
  element().currentTime = seconds;
  usePlayer.setState({ position: seconds });
}
export function skip(step: 1 | -1) {
  const { list, current, shuffle, repeat, queue } = usePlayer.getState();
  if (!current) return;
  if (step < 0) {
    // Previous starts the song again unless it has only just begun.
    const before = element().currentTime > 3 ? undefined : played.pop();
    return before ? load(before) : seek(0);
  }
  if (queue[0]) {
    usePlayer.setState({ queue: queue.slice(1) });
    return playTrack(queue[0], list);
  }
  const at = list.findIndex(({ id }) => id === current.id);
  const others = list.filter((track) => track !== list[at]);
  const next = shuffle ? others[Math.floor(Math.random() * others.length)] : list[at + 1];
  if (next) playTrack(next, list);
  else if (repeat && list[0]) playTrack(list[0], list);
  else stop();
}
export function stop() {
  if (!audio) return;
  audio.pause();
  audio.removeAttribute("src");
  audio.load();
  usePlayer.setState({ current: null, playing: false, loading: false, position: 0, duration: 0 });
}

useOS.subscribe((state, before) => {
  if (
    audio &&
    (state.settings.volume !== before.settings.volume || state.settings.playerVolume !== before.settings.playerVolume)
  )
    audio.volume = volumeNow();
});
usePlayer.subscribe(({ current, playing }, before) => {
  if (current === before.current && playing === before.playing) return;
  useNowPlaying.setState({
    current: current && {
      title: current.title,
      artist: current.artist || (current.station ? "Radio" : "Unknown"),
      icon: ICONS.rhythmbox,
      appId: "rhythmbox",
      playing,
      toggle: togglePlay,
      previous: current.station ? undefined : () => skip(-1),
      next: current.station ? undefined : () => skip(1),
    },
  });
});
