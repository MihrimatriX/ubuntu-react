import { expect, test } from "bun:test";
import { crc32, unzip, zip } from "../src/lib/zip";
import { HOME, TRASH, expireTrash, trash, trashed } from "../src/os/fs";
import { seedFs } from "../src/os/seed";

const bytes = (text: string) => new TextEncoder().encode(text);
const text = (data: Uint8Array) => new TextDecoder().decode(data);

test("crc32 matches the standard check value", () => {
  expect(crc32(bytes("123456789"))).toBe(0xcbf43926);
});

test("zip → unzip keeps names, folders, contents and times", async () => {
  const mtime = new Date(2024, 3, 25, 14, 30, 10).getTime();
  const archive = await zip([
    { name: "Müzik", data: new Uint8Array(), dir: true, mtime },
    { name: "Müzik/long.txt", data: bytes("ubuntu ".repeat(500)), mtime },
    { name: "short.txt", data: bytes("hi"), mtime },
  ]);
  expect(archive.size).toBeLessThan(1000); // the repetitive file is deflated
  const entries = await unzip(archive);
  expect(entries.map((entry) => [entry.name, !!entry.dir, entry.mtime])).toEqual([
    ["Müzik", true, mtime],
    ["Müzik/long.txt", false, mtime],
    ["short.txt", false, mtime],
  ]);
  expect(text(entries[1]!.data)).toBe("ubuntu ".repeat(500));
  expect(text(entries[2]!.data)).toBe("hi");
});

test("unzip refuses what is not an archive", async () => {
  expect(unzip(new Blob(["just text"]))).rejects.toThrow("not a zip archive");
});

test("the Trash forgets items after the chosen number of days", () => {
  const fs = trash(seedFs(), `${HOME}/README.txt`);
  expect(trashed(expireTrash(fs, 7))).toHaveLength(1);
  const later = expireTrash(fs, 7, Date.now() + 8 * 86_400_000);
  expect(trashed(later)).toHaveLength(0);
  expect(later[TRASH]).toBeDefined();
});
