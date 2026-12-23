// Binary file contents. The VFS lives in localStorage (~5 MB of text), so files brought in from the real computer
// (photos, music, videos, PDFs, zips) keep only a reference there, "idb:<id>", and their bytes in IndexedDB. All of
// them get an object URL before the desktop renders, so everything else can turn content into a URL synchronously.
const PREFIX = "idb:";
const STORE = "blobs";

const urls = new Map<string, string>();
const blobs = new Map<string, Blob>();

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("ubuntu-react", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB is not available"));
  });
}

/** Runs one transaction and resolves with the request's result once it is durable. */
async function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = run(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = transaction.onabort = () => reject(transaction.error ?? new Error("Storage is full"));
    });
  } finally {
    db.close();
  }
}

const remember = (ref: string, blob: Blob) => {
  blobs.set(ref, blob);
  urls.set(ref, URL.createObjectURL(blob));
};

export const isBlobRef = (content: string | undefined): boolean => !!content?.startsWith(PREFIX);

/** Stores `blob` and returns the content string for its file. Rejects when the browser's storage is full. */
export async function storeBlob(blob: Blob): Promise<string> {
  const ref = PREFIX + crypto.randomUUID();
  await transact("readwrite", (store) => store.put(blob, ref));
  remember(ref, blob);
  return ref;
}

/** File content as something <img>, <video> or fetch() can load: references resolve, URLs stay as they are. */
export const contentUrl = (content: string) => (isBlobRef(content) ? (urls.get(content) ?? "") : content);

/** The bytes behind a file's content, whichever way it is stored. */
export async function contentBlob(content: string, mime: string): Promise<Blob> {
  if (isBlobRef(content)) return blobs.get(content) ?? new Blob([]);
  const isUrl = content.startsWith("data:") || (mime.startsWith("image/") && !content.trimStart().startsWith("<"));
  return isUrl ? (await fetch(content)).blob() : new Blob([content], { type: mime });
}

/** Loads every stored blob, deleting those no file refers to any more. Without IndexedDB there is nothing to load. */
export async function loadBlobs(used: Set<string>): Promise<void> {
  try {
    const keys = (await transact("readonly", (store) => store.getAllKeys())) as string[];
    const values = (await transact("readonly", (store) => store.getAll())) as Blob[];
    const orphans = keys.filter((key) => !used.has(key));
    keys.forEach((key, index) => used.has(key) && remember(key, values[index]!));
    await Promise.all(orphans.map((key) => transact("readwrite", (store) => store.delete(key))));
  } catch {
    // Private windows can refuse IndexedDB: files stored there simply have no content.
  }
}
