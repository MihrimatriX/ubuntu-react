// Song details out of music files: ID3v2 (MP3) and Vorbis comments (FLAC, Ogg). Only the start of the file is needed,
// and anything unreadable simply gives no tags.
export type Tags = { title?: string; artist?: string; album?: string; genre?: string; track?: number; year?: number };

const FRAMES: Record<string, keyof Tags> = {
  TIT2: "title",
  TPE1: "artist",
  TALB: "album",
  TCON: "genre",
  TRCK: "track",
  TYER: "year",
  TDRC: "year",
};
const COMMENTS: Record<string, keyof Tags> = {
  TITLE: "title",
  ARTIST: "artist",
  ALBUM: "album",
  GENRE: "genre",
  TRACKNUMBER: "track",
  DATE: "year",
};
const ENCODINGS = ["latin1", "utf-16", "utf-16be", "utf-8"];

function put(tags: Tags, key: keyof Tags | undefined, text: string) {
  const value = text.replace(/\0+$/, "").split("\0")[0]!.trim();
  if (!key || !value || tags[key]) return;
  if (key === "track" || key === "year") tags[key] = parseInt(value, 10) || undefined;
  else tags[key] = value;
}

function readId3(data: Uint8Array): Tags {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const version = data[3]!;
  /** 28 bits, seven per byte. */
  const syncsafe = (at: number) => (data[at]! << 21) | (data[at + 1]! << 14) | (data[at + 2]! << 7) | data[at + 3]!;
  const end = Math.min(data.length, 10 + syncsafe(6));
  const tags: Tags = {};
  for (let at = 10; at + 10 <= end && data[at];) {
    const id = String.fromCharCode(...data.subarray(at, at + 4));
    const size = version >= 4 ? syncsafe(at + 4) : view.getUint32(at + 4);
    const body = data.subarray(at + 10, at + 10 + size);
    if (FRAMES[id]) put(tags, FRAMES[id], new TextDecoder(ENCODINGS[body[0]!] ?? "utf-8").decode(body.subarray(1)));
    at += 10 + size;
  }
  return tags;
}

/** A Vorbis comment block: the encoder's name, then "KEY=value" lines, each with its length in front. */
function readComments(data: Uint8Array, start: number): Tags {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tags: Tags = {};
  let at = start + 4 + view.getUint32(start, true);
  const count = view.getUint32(at, true);
  at += 4;
  for (let i = 0; i < count && at + 4 <= data.length; i++) {
    const length = view.getUint32(at, true);
    const line = new TextDecoder().decode(data.subarray(at + 4, at + 4 + length));
    const split = line.indexOf("=");
    put(tags, COMMENTS[line.slice(0, split).toUpperCase()], line.slice(split + 1));
    at += 4 + length;
  }
  return tags;
}

const indexOf = (data: Uint8Array, text: string) => {
  const bytes = [...text].map((letter) => letter.charCodeAt(0));
  return data.findIndex((_, at) => bytes.every((byte, i) => data[at + i] === byte));
};

export function readTags(data: Uint8Array): Tags {
  try {
    const magic = String.fromCharCode(...data.subarray(0, 4));
    if (magic.startsWith("ID3")) return readId3(data);
    if (magic === "fLaC")
      for (let at = 4; at + 4 < data.length;) {
        const size = (data[at + 1]! << 16) | (data[at + 2]! << 8) | data[at + 3]!;
        if ((data[at]! & 0x7f) === 4) return readComments(data, at + 4);
        if (data[at]! & 0x80) break;
        at += 4 + size;
      }
    if (magic === "OggS") {
      const opus = indexOf(data, "OpusTags");
      const vorbis = opus < 0 ? indexOf(data, "\x03vorbis") : -1;
      if (opus >= 0) return readComments(data, opus + 8);
      if (vorbis >= 0) return readComments(data, vorbis + 7);
    }
  } catch {
    // A cut-off or damaged header: show the file name instead.
  }
  return {};
}

/** "Artist - Title.mp3" and "03 Title.ogg" are common names for files without tags. */
export function tagsFromName(name: string): Tags {
  const stem = name.replace(/\.[^.]+$/, "").replace(/_/g, " ");
  const [, track, rest = stem] = stem.match(/^(\d{1,2})[ .-]+(.+)$/) ?? [];
  const [artist, title] = rest.split(/ - (.+)/);
  return title
    ? { artist, title, track: Number(track) || undefined }
    : { title: rest, track: Number(track) || undefined };
}
