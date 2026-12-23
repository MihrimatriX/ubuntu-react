// The pages Firefox makes itself: the new tab page, private browsing, the error page for sites that refuse to be
// embedded, Settings (about:preferences), and files of this computer.
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { contentUrl } from "../../os/blobs";
import { list } from "../../os/fs";
import { fileIcon, ICONS } from "../../os/icons";
import { useOS } from "../../os/store";
import { ExternalLink, Search, VenetianMask } from "../../os/symbolic";
import { loadText } from "../editor/documents";
import { localTarget, preparePage } from "./local";
import { EMBEDDABLE, ENGINES, engineOf, filePathOf, fileUrl, HOME_URL, hostOf } from "./url";

const PAGE = "bg-[#f9f9fb] text-[#15141a] dark:bg-[#2b2a33] dark:text-white";
const LINK = "text-[#0061e0] hover:underline dark:text-[#80ebff]";

function SearchBox({ onGo, dark }: { onGo: (text: string) => void; dark?: boolean }) {
  const engine = useOS((state) => state.settings.firefoxEngine);
  return (
    <form
      className={`mt-8 flex w-[min(600px,90%)] items-center gap-3 rounded-lg px-4 shadow-md ${dark ? "bg-[#42414d] text-white" : "bg-white dark:bg-[#42414d]"}`}
      onSubmit={(e) => {
        e.preventDefault();
        onGo(new FormData(e.currentTarget).get("q")?.toString() ?? "");
      }}
    >
      <Search className="size-4 opacity-60" />
      <input
        name="q"
        autoFocus
        aria-label="Search"
        placeholder={`Search with ${engineOf(engine).name} or enter address`}
        className="h-12 flex-1 bg-transparent outline-none"
      />
    </form>
  );
}

export function HomePage({ onGo, isPrivate }: { onGo: (text: string) => void; isPrivate: boolean }) {
  if (isPrivate)
    return (
      <div className="flex h-full flex-col items-center overflow-auto bg-[#25003e] pt-16 text-white">
        <VenetianMask className="size-16 text-[#c689ff]" />
        <h1 className="mt-3 text-3xl font-medium">Private browsing</h1>
        <SearchBox onGo={onGo} dark />
        <div className="mt-10 max-w-lg rounded-lg bg-white/10 p-5 text-sm leading-relaxed">
          <b>You’re in a private window.</b> Firefox clears your search and browsing history when you close all private
          windows. This doesn’t make you anonymous.
        </div>
      </div>
    );
  return (
    <div className={`flex h-full flex-col items-center overflow-auto pt-16 ${PAGE}`}>
      <img src={ICONS.firefox} alt="" className="size-20" />
      <h1 className="mt-3 text-3xl font-medium">Firefox</h1>
      <SearchBox onGo={onGo} />
      <div className="mt-10 grid grid-cols-4 gap-4">
        {EMBEDDABLE.map((site) => (
          <button
            key={site.url}
            onClick={() => onGo(site.url)}
            className="flex w-24 flex-col items-center gap-2 rounded-lg p-2 text-xs hover:bg-black/5 dark:hover:bg-white/10"
          >
            <span className="grid size-14 place-items-center rounded-xl bg-white text-xl font-bold text-[#E95420] shadow dark:bg-[#42414d]">
              {site.title[0]}
            </span>
            <span className="w-full truncate text-center">{site.title}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Problem({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`flex h-full items-center justify-center p-8 ${PAGE}`}>
      <div className="max-w-lg">
        <h1 className="text-2xl font-light">{title}</h1>
        <div className="mt-4 text-sm opacity-80">{children}</div>
        {actions && <div className="mt-6 flex gap-3">{actions}</div>}
      </div>
    </div>
  );
}

export function BlockedPage({ url, onRetry }: { url: string; onRetry: () => void }) {
  return (
    <Problem
      title="Hmm. This site can’t be shown here."
      actions={
        <>
          <a className="btn btn-accent" href={url} target="_blank" rel="noopener noreferrer">
            <ExternalLink className="size-4" />
            Open in New Tab
          </a>
          <button className="btn" onClick={onRetry}>
            Try Anyway
          </button>
        </>
      }
    >
      <b>{hostOf(url)}</b> sends a security header (X-Frame-Options or CSP frame-ancestors) that stops it from loading
      inside another page.
    </Problem>
  );
}

export const OfflinePage = ({ url, onRetry }: { url: string; onRetry: () => void }) => (
  <Problem
    title="Unable to connect"
    actions={
      <button className="btn btn-accent" onClick={onRetry}>
        Try Again
      </button>
    }
  >
    Firefox can’t establish a connection to the server at <b>{hostOf(url)}</b>. Check your network connection in Quick
    Settings.
  </Problem>
);

/** about:preferences: startup and home page, the search engine, and the browsing history. */
export function PreferencesPage() {
  const { firefoxHome: home, firefoxEngine: engine, firefoxHistory: history } = useOS((state) => state.settings);
  const setSetting = useOS((state) => state.setSetting);
  const custom = home !== HOME_URL && home !== "about:blank";
  const section = "mt-8 text-xl font-medium";
  return (
    <div className={`h-full overflow-auto px-6 py-8 ${PAGE}`}>
      <div className="mx-auto max-w-2xl">
        <h1 className="text-3xl font-medium">Settings</h1>
        <h2 className={section}>Home</h2>
        <label className="mt-3 flex items-center justify-between gap-4 text-sm">
          Homepage and new windows
          <select
            aria-label="Homepage"
            className="field w-64"
            value={custom ? "custom" : home}
            onChange={(e) => setSetting("firefoxHome", e.target.value === "custom" ? "https://" : e.target.value)}
          >
            <option value={HOME_URL}>Firefox Home (Default)</option>
            <option value="custom">Custom URLs…</option>
            <option value="about:blank">Blank Page</option>
          </select>
        </label>
        {custom && (
          <input
            aria-label="Homepage address"
            className="field ml-auto mt-2 block w-64"
            placeholder="Paste a URL…"
            value={home}
            onChange={(e) => setSetting("firefoxHome", e.target.value)}
          />
        )}
        <h2 className={section}>Default Search Engine</h2>
        <label className="mt-3 flex items-center justify-between gap-4 text-sm">
          Used in the address bar and on the new tab page
          <select
            aria-label="Default search engine"
            className="field w-64"
            value={engine}
            onChange={(e) => setSetting("firefoxEngine", e.target.value)}
          >
            {Object.entries(ENGINES).map(([id, { name }]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <h2 className={section}>History</h2>
        <div className="mt-3 flex items-center justify-between gap-4 text-sm">
          {history.length ? `${history.length} page${history.length === 1 ? "" : "s"} remembered` : "No history"}
          <button className="btn" disabled={!history.length} onClick={() => setSetting("firefoxHistory", [])}>
            Clear History…
          </button>
        </div>
      </div>
    </div>
  );
}

/** A file or folder of this computer: folders as an index, web pages in a sandbox, media and text as they are. */
export function LocalPage({
  url,
  onOpen,
  onTitle,
}: {
  url: string;
  onOpen: (url: string, inTab: boolean) => void;
  onTitle: (title: string) => void;
}) {
  const fs = useOS((state) => state.fs);
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState<{ html?: string; text?: string | null } | null>(null);
  const path = filePathOf(url) ?? "/";
  const node = fs[path];
  const mime = node?.mime ?? "";
  const kind = !node
    ? "missing"
    : node.type === "dir"
      ? "folder"
      : /^text\/html/.test(mime)
        ? "page"
        : (/^(image|audio|video)\//.exec(mime)?.[1] ?? (mime === "application/pdf" ? "pdf" : "text"));

  const load = useEffectEvent((isCurrent: () => boolean) => {
    if (kind === "page")
      void preparePage(fs, path).then(({ title, html }) => {
        if (!isCurrent()) return;
        setPage({ html });
        if (title) onTitle(title);
      });
    else if (kind === "text") void Promise.resolve(loadText(node!)).then((text) => isCurrent() && setPage({ text }));
  });
  // `node` changes when the file is saved again, which reloads the page.
  useEffect(() => {
    let current = true;
    load(() => current);
    return () => void (current = false);
  }, [path, node]);

  const follow = useEffectEvent((event: MessageEvent) => {
    if (event.source !== frame.current?.contentWindow || event.data?.type !== "firefox-link") return;
    const { target, tab } = event.data as { target: string; tab: boolean };
    const local = localTarget(path, target);
    if (local || /^https?:/i.test(target)) onOpen(local ? fileUrl(local) : target, !!tab);
  });
  useEffect(() => {
    const listener = (event: MessageEvent) => follow(event);
    addEventListener("message", listener);
    return () => removeEventListener("message", listener);
  }, []);

  if (kind === "missing")
    return (
      <Problem title="File not found">
        Firefox can’t find the file at <b>{path}</b>. It could have been moved, edited, or deleted.
      </Problem>
    );
  if (kind === "folder") {
    const names = list(fs, path).filter((name) => !name.startsWith("."));
    const child = (name: string) => (path === "/" ? `/${name}` : `${path}/${name}`);
    return (
      <div className={`h-full overflow-auto p-8 text-sm ${PAGE}`}>
        <h1 className="border-b border-current/20 pb-2 text-2xl">Index of {decodeURI(url)}</h1>
        {path !== "/" && (
          <button
            className={`mt-4 ${LINK}`}
            onClick={() => onOpen(fileUrl(path.slice(0, path.lastIndexOf("/")) || "/"), false)}
          >
            Up to higher level directory
          </button>
        )}
        <table className="mt-4 [&_td]:pr-12 [&_td]:py-1">
          <tbody>
            {names.map((name) => {
              const item = fs[child(name)]!;
              return (
                <tr key={name}>
                  <td>
                    <button
                      className={`flex items-center gap-2 ${LINK}`}
                      onClick={() => onOpen(fileUrl(child(name)), false)}
                    >
                      <img src={fileIcon(child(name), item)} alt="" className="size-5" />
                      {name}
                    </button>
                  </td>
                  <td className="text-right">
                    {item.type === "file" && `${Math.max(1, Math.round(item.size / 1024))} KB`}
                  </td>
                  <td>{new Date(item.mtime).toLocaleString("en-US", { dateStyle: "short", timeStyle: "medium" })}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );
  }
  const source = contentUrl(node!.content ?? "");
  if (kind === "image")
    return (
      <div className="grid h-full place-items-center overflow-auto bg-[#222]">
        <img src={source} alt={path} className="max-h-full max-w-full" />
      </div>
    );
  if (kind === "video" || kind === "audio")
    return (
      <div className="grid h-full place-items-center bg-black">
        <video
          controls
          autoPlay
          src={source}
          className={`max-h-full ${kind === "audio" ? "h-24 w-96" : "max-w-full"}`}
        />
      </div>
    );
  if (kind === "pdf") return <iframe src={source} title={path} className="size-full border-0" />;
  if (kind === "page")
    return page?.html === undefined ? null : (
      // Without allow-same-origin the page cannot reach this desktop or its storage.
      <iframe
        ref={frame}
        title={path}
        srcDoc={page.html}
        sandbox="allow-scripts allow-forms allow-modals"
        className="size-full border-0 bg-white"
      />
    );
  if (page?.text === null)
    return (
      <Problem title="This file can’t be shown">
        Firefox does not know how to display <b>{hostOf(url)}</b>.
      </Problem>
    );
  return (
    <pre className={`h-full overflow-auto whitespace-pre-wrap p-2 font-mono text-[13px] ${PAGE}`}>{page?.text}</pre>
  );
}
