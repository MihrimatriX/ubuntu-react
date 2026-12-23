// Firefox's address bar: the identity box, the address itself with suggestions from open tabs, bookmarks and history
// (↑/↓ to choose), the zoom badge and the bookmark star with its small editor.
import { useEffect, useEffectEvent, useRef, useState, type Ref } from "react";
import { useOS } from "../../os/store";
import { FileText, LockClosed, LockOpen, Search, Star, StarFilled } from "../../os/symbolic";
import { ICONS } from "../../os/icons";
import { Favicon } from "./Favicon";
import { displayUrl, engineOf, HOME_URL, normalizeUrl, securityOf, suggest, type Suggestion } from "./url";

const SOURCE: Record<Suggestion["kind"], string> = {
  search: "",
  visit: "Visit",
  tab: "Switch to Tab",
  bookmark: "",
  history: "",
};

export function AddressBar({
  url,
  title,
  tabs,
  zoom,
  isPrivate,
  inputRef,
  editingBookmark,
  setEditingBookmark,
  onGo,
  onSwitch,
  onResetZoom,
  onLeave,
}: {
  url: string;
  title: string;
  tabs: { id: number; url: string; title: string }[];
  zoom: number;
  isPrivate: boolean;
  inputRef: Ref<HTMLInputElement>;
  editingBookmark: boolean;
  setEditingBookmark: (open: boolean) => void;
  onGo: (url: string) => void;
  onSwitch: (tab: number) => void;
  onResetZoom: () => void;
  /** The address was entered or given up: the keyboard belongs to the page again. */
  onLeave: () => void;
}) {
  const {
    firefoxBookmarks: bookmarks,
    firefoxHistory: history,
    firefoxEngine: engine,
  } = useOS((state) => state.settings);
  const [address, setAddress] = useState("");
  const [editing, setEditing] = useState(false);
  const [chosen, setChosen] = useState(-1);
  const [typed, setTyped] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const security = securityOf(url);
  const bookmarked = bookmarks.some((bookmark) => bookmark.url === url);
  const placeholder = `Search with ${engineOf(engine).name} or enter address`;
  const rows = editing
    ? suggest(typed ? address : "", { tabs, bookmarks, history: isPrivate ? [] : history, engine })
    : [];
  // Another page (or the end of typing) puts the page's own address back.
  useEffect(() => {
    if (!editing) setAddress(displayUrl(url));
  }, [url, editing]);

  const leave = () => {
    setEditing(false);
    form.current?.querySelector("input")?.blur();
    onLeave();
  };
  const take = (row: Suggestion | undefined) => {
    leave();
    if (row?.tab !== undefined) onSwitch(row.tab);
    else onGo(row?.url ?? normalizeUrl(address, engine));
  };
  const identity = {
    newtab: { icon: <Search className="size-4" />, label: "Search" },
    internal: { icon: <img src={ICONS.firefox} alt="" className="size-4" />, label: "Firefox" },
    local: { icon: <FileText className="size-4" />, label: "This page is stored on your computer" },
    secure: { icon: <LockClosed className="size-4" />, label: "Connection secure" },
    insecure: { icon: <LockOpen className="size-4 text-red-600" />, label: "Connection not secure" },
  }[editing && typed ? "newtab" : security];

  return (
    <form
      ref={form}
      className={`relative mx-1 flex h-8 flex-1 items-center gap-1 bg-[#f0f0f4] px-1 focus-within:ring-2 focus-within:ring-[#0061e0] dark:bg-[#1c1b22] ${rows.length ? "z-30 rounded-t-md" : "rounded-md"}`}
      onSubmit={(e) => {
        e.preventDefault();
        take(rows[chosen]);
      }}
    >
      <span
        aria-label={identity.label}
        title={identity.label}
        className="grid h-6 shrink-0 place-items-center rounded px-1.5 opacity-80"
      >
        {identity.icon}
      </span>
      {security === "insecure" && !editing && <span className="-ml-1 shrink-0 text-xs text-fg-dim">Not Secure</span>}
      <input
        ref={inputRef}
        role="combobox"
        aria-label="Address"
        aria-expanded={rows.length > 0}
        aria-controls="address-suggestions"
        value={chosen >= 0 && rows[chosen] ? (rows[chosen].kind === "search" ? rows[chosen].title : displayUrl(rows[chosen].url)) : address} // prettier-ignore
        spellCheck={false}
        placeholder={placeholder}
        onChange={(e) => {
          setAddress(e.target.value);
          setTyped(true);
          setChosen(-1);
        }}
        onFocus={(e) => {
          setEditing(true);
          setTyped(false);
          setChosen(-1);
          setAddress(url === HOME_URL ? "" : url);
          const field = e.target;
          requestAnimationFrame(() => field.select());
        }}
        onBlur={() => setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") leave();
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          // One step past either end returns to the typed text.
          const next = chosen + (e.key === "ArrowDown" ? 1 : -1);
          setChosen(next >= rows.length ? -1 : next < -1 ? rows.length - 1 : next);
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
      />
      {zoom !== 1 && (
        <button
          type="button"
          title="Reset zoom (Ctrl+0)"
          onClick={onResetZoom}
          className="shrink-0 rounded-full bg-black/10 px-2 py-0.5 text-xs hover:bg-black/15 dark:bg-white/15"
        >
          {Math.round(zoom * 100)}%
        </button>
      )}
      {url !== HOME_URL && (
        <button
          type="button"
          aria-label={bookmarked ? "Edit bookmark for this page" : "Bookmark this page"}
          aria-pressed={bookmarked}
          title={bookmarked ? "Edit bookmark (Ctrl+D)" : "Bookmark this page (Ctrl+D)"}
          onClick={() => setEditingBookmark(!editingBookmark)}
          className="grid size-6 shrink-0 place-items-center rounded hover:bg-black/10 dark:hover:bg-white/10"
        >
          {bookmarked ? <StarFilled className="size-4 text-[#0061e0]" /> : <Star className="size-4" />}
        </button>
      )}
      {rows.length > 0 && (
        <ul
          id="address-suggestions"
          role="listbox"
          aria-label="Suggestions"
          className="absolute inset-x-0 top-8 z-30 overflow-hidden rounded-b-md border-t border-black/10 bg-[#f0f0f4] py-1 text-sm shadow-xl ring-2 ring-[#0061e0] [clip-path:inset(0_-10px_-20px_-10px)] dark:border-white/10 dark:bg-[#1c1b22]"
        >
          {rows.map((row, index) => (
            <li
              key={`${row.kind}${row.url}`}
              role="option"
              aria-selected={index === chosen}
              // Keeps the focus in the field, which would close the list before the click arrives.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => take(row)}
              className={`mx-1 flex h-8 cursor-default items-center gap-2.5 rounded px-2 ${index === chosen ? "bg-[#0061e0] text-white" : "hover:bg-black/10 dark:hover:bg-white/10"}`}
            >
              {row.kind === "search" ? <Search className="size-4 shrink-0" /> : <Favicon url={row.url} />}
              <span className="truncate">{row.title}</span>
              <span
                className={`min-w-0 flex-1 truncate ${index === chosen ? "" : "text-[#0061e0] dark:text-[#80ebff]"}`}
              >
                {row.kind === "search"
                  ? `— Search with ${engineOf(engine).name}`
                  : SOURCE[row.kind]
                    ? `— ${SOURCE[row.kind]}`
                    : `— ${displayUrl(row.url)}`}
              </span>
              {row.kind === "bookmark" && <StarFilled className="size-3.5 shrink-0 opacity-60" />}
            </li>
          ))}
        </ul>
      )}
      {editingBookmark && (
        <BookmarkEditor key={url} url={url} title={title} onClose={() => setEditingBookmark(false)} />
      )}
    </form>
  );
}

/** "Edit bookmark": opening it on a page without a bookmark adds one, as the star does in Firefox. */
function BookmarkEditor({ url, title, onClose }: { url: string; title: string; onClose: () => void }) {
  const bookmarks = useOS((state) => state.settings.firefoxBookmarks);
  const setSetting = useOS((state) => state.setSetting);
  const [added] = useState(() => !bookmarks.some((bookmark) => bookmark.url === url));
  const [name, setName] = useState(() => bookmarks.find((bookmark) => bookmark.url === url)?.title ?? title);
  const without = bookmarks.filter((bookmark) => bookmark.url !== url);
  const add = useEffectEvent(() => {
    if (added && without.length === bookmarks.length) setSetting("firefoxBookmarks", [...bookmarks, { title, url }]);
  });
  useEffect(() => add(), []);
  const save = () => {
    const entry = { title: name.trim() || title, url };
    const known = without.length < bookmarks.length;
    setSetting("firefoxBookmarks", known ? bookmarks.map((bookmark) => (bookmark.url === url ? entry : bookmark)) : [...bookmarks, entry]); // prettier-ignore
    onClose();
  };
  return (
    <>
      <span className="fixed inset-0 z-20" onPointerDown={onClose} />
      <div
        role="dialog"
        aria-label={added ? "Add bookmark" : "Edit bookmark"}
        className="anim-pop absolute right-0 top-10 z-30 w-80 rounded-lg border border-black/10 bg-white p-4 text-sm text-[#15141a] shadow-xl dark:border-white/10 dark:bg-[#42414d] dark:text-white"
        onKeyDown={(e) => {
          if (e.key === "Escape") onClose();
          if (e.key !== "Enter") return;
          e.preventDefault();
          save();
        }}
      >
        <h3 className="text-center font-bold">{added ? "Add bookmark" : "Edit bookmark"}</h3>
        <label className="mt-3 block">
          Name
          <input autoFocus value={name} className="field mt-1 w-full" onChange={(e) => setName(e.target.value)} />
        </label>
        <p className="mt-3">
          Location
          <span className="mt-1 block rounded-md bg-black/5 px-3 py-2 dark:bg-white/10">Bookmarks Toolbar</span>
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setSetting("firefoxBookmarks", without);
              onClose();
            }}
          >
            {added ? "Cancel" : "Remove bookmark"}
          </button>
          <button type="button" className="btn btn-accent" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </>
  );
}
