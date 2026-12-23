// Ubuntu 24.04's own backgrounds. A setting or a VFS file refers to a built-in one by its bundled URL; the default
// (and Fuwafuwa) has a second picture for the dark style, like GNOME's picture-uri / picture-uri-dark pair.
import clouds from "../../public/wallpapers/clouds.webp";
import fuji from "../../public/wallpapers/fuji-san.webp";
import fuwafuwaDark from "../../public/wallpapers/fuwafuwa-nanbatto-san-dark.webp";
import fuwafuwa from "../../public/wallpapers/fuwafuwa-nanbatto-san.webp";
import littleNumbat from "../../public/wallpapers/little-numbat-boy.webp";
import monument from "../../public/wallpapers/monument-valley.webp";
import numbatDark from "../../public/wallpapers/numbat-dark.webp";
import numbat from "../../public/wallpapers/numbat.webp";
import province from "../../public/wallpapers/province-of-the-south-of-france.webp";
import lightbulb from "../../public/wallpapers/rainbow-lightbulb.webp";
import cloudsThumb from "../../public/wallpapers/thumbs/clouds.webp";
import fujiThumb from "../../public/wallpapers/thumbs/fuji-san.webp";
import fuwafuwaDarkThumb from "../../public/wallpapers/thumbs/fuwafuwa-nanbatto-san-dark.webp";
import fuwafuwaThumb from "../../public/wallpapers/thumbs/fuwafuwa-nanbatto-san.webp";
import littleNumbatThumb from "../../public/wallpapers/thumbs/little-numbat-boy.webp";
import monumentThumb from "../../public/wallpapers/thumbs/monument-valley.webp";
import numbatDarkThumb from "../../public/wallpapers/thumbs/numbat-dark.webp";
import numbatThumb from "../../public/wallpapers/thumbs/numbat.webp";
import provinceThumb from "../../public/wallpapers/thumbs/province-of-the-south-of-france.webp";
import lightbulbThumb from "../../public/wallpapers/thumbs/rainbow-lightbulb.webp";
import { contentUrl } from "./blobs";

type Wallpaper = { name: string; url: string; thumb: string; dark?: { url: string; thumb: string } };

export const WALLPAPERS: Wallpaper[] = [
  { name: "Numbat", url: numbat, thumb: numbatThumb, dark: { url: numbatDark, thumb: numbatDarkThumb } },
  { name: "Fuji san", url: fuji, thumb: fujiThumb },
  {
    name: "Fuwafuwa nanbatto san",
    url: fuwafuwa,
    thumb: fuwafuwaThumb,
    dark: { url: fuwafuwaDark, thumb: fuwafuwaDarkThumb },
  },
  { name: "Little numbat boy", url: littleNumbat, thumb: littleNumbatThumb },
  { name: "Monument valley", url: monument, thumb: monumentThumb },
  { name: "Province of the south of France", url: province, thumb: provinceThumb },
  { name: "Clouds", url: clouds, thumb: cloudsThumb },
  { name: "Rainbow lightbulb", url: lightbulb, thumb: lightbulbThumb },
];

export const DEFAULT_WALLPAPER = numbat;

const builtIn = (url: string) => WALLPAPERS.find((item) => item.url === url);

/** The picture to show for a background setting in the given style. */
export const wallpaperFor = (url: string, theme: "light" | "dark") =>
  (theme === "dark" && builtIn(url)?.dark?.url) || contentUrl(url);

/** A small version for icons and pickers; pictures the user added are their own thumbnail. */
export const thumbnailOf = (url: string) => builtIn(url)?.thumb ?? contentUrl(url);

/** File name of a built-in wallpaper in ~/Pictures/Wallpapers. */
export const wallpaperFile = (item: Wallpaper) => `${item.name.toLowerCase().replace(/ /g, "-")}.webp`;
