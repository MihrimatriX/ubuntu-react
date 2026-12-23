// What is playing, for the media controls in the top bar's message list (GNOME Shell reads this over MPRIS). The
// playing app keeps it up to date; it is null when nothing is loaded.
import { create } from "zustand";

export type NowPlaying = {
  title: string;
  artist: string;
  icon: string;
  appId: string;
  playing: boolean;
  toggle: () => void;
  previous?: () => void;
  next?: () => void;
};
export const useNowPlaying = create<{ current: NowPlaying | null }>(() => ({ current: null }));
