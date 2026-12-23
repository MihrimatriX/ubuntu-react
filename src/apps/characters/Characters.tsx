// GNOME Characters: categories in the sidebar, a grid of characters, search by name, and a dialog with the large
// glyph, its code point and Copy. Copied characters are kept under Recently Used.
import { useState } from "react";
import { useOS } from "../../os/store";
import { EmojiRecent, Search } from "../../os/symbolic";
import { HeaderButton, MainMenu, StatusPage, toast } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";
import { CATEGORIES } from "./data";

const RECENT = "Recently Used";
const RECENT_LIMIT = 100;
const NAMES = new Map(CATEGORIES.flatMap((item) => item.chars));
const codePoints = (char: string) =>
  [...char].map((part) => `U+${part.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`).join(" ");

export default function Characters({ windowId }: AppProps) {
  const [category, setCategory] = useState(CATEGORIES[0]!.name);
  const [query, setQuery] = useState<string | null>(null);
  const recent = useOS((state) => state.settings.recentCharacters);
  const [picked, setPicked] = useState<[string, string] | null>(null);
  const needle = query?.trim().toLowerCase();
  const shown = needle
    ? CATEGORIES.flatMap((item) => item.chars).filter(
        ([char, name]) => char === needle || name.toLowerCase().includes(needle),
      )
    : category === RECENT
      ? recent.map((char): [string, string] => [char, NAMES.get(char) ?? char])
      : CATEGORIES.find((item) => item.name === category)!.chars;

  const copy = async (entry: [string, string]) => {
    setPicked(null);
    const kept = recent.filter((char) => char !== entry[0]);
    useOS.getState().setSetting("recentCharacters", [entry[0], ...kept].slice(0, RECENT_LIMIT));
    try {
      await navigator.clipboard.writeText(entry[0]);
      toast(windowId, "Character copied to clipboard");
    } catch {
      toast(windowId, "The browser blocked access to the clipboard");
    }
  };

  return (
    <div className="relative flex h-full">
      <HeaderSlot windowId={windowId}>
        <HeaderButton label="Search" active={query !== null} onClick={() => setQuery(query === null ? "" : null)}>
          <Search />
        </HeaderButton>
      </HeaderSlot>
      <MainMenu windowId={windowId} appId="characters" />
      <nav aria-label="Categories" className="flex w-[200px] shrink-0 flex-col gap-0.5 overflow-y-auto bg-sidebar p-2">
        {[{ name: RECENT, icon: EmojiRecent }, ...CATEGORIES].map(({ name, icon: Icon }) => (
          <button
            key={name}
            aria-current={!needle && name === category ? "page" : undefined}
            className={`flex h-9 shrink-0 items-center gap-3 rounded-md px-3 text-left text-sm ${!needle && name === category ? "bg-fg/10 font-bold" : "hover:bg-hover"}`}
            onClick={() => {
              setCategory(name);
              setQuery(null);
            }}
          >
            <Icon className="size-4" />
            {name}
          </button>
        ))}
      </nav>
      <div className="flex min-w-0 flex-1 flex-col bg-view">
        {query !== null && (
          <div className="border-b border-line p-2">
            <input
              autoFocus
              value={query}
              aria-label="Search characters"
              placeholder="Search"
              className="field w-full"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setQuery(null)}
            />
          </div>
        )}
        {shown.length ? (
          <div className="grid min-h-0 content-start grid-cols-[repeat(auto-fill,minmax(3.25rem,1fr))] gap-1 overflow-y-auto p-3">
            {shown.map((entry) => (
              <button
                key={entry[0]}
                aria-label={entry[1]}
                title={entry[1]}
                className="grid aspect-square place-items-center rounded-lg text-2xl hover:bg-hover"
                onClick={() => setPicked(entry)}
              >
                {entry[0]}
              </button>
            ))}
          </div>
        ) : (
          <StatusPage
            compact
            icon={needle ? <Search /> : <EmojiRecent />}
            title={needle ? "No Results Found" : "No Recent Characters"}
            description={needle ? "Try a different search" : "Characters you copy will appear here"}
          />
        )}
      </div>
      {picked && (
        <Dialog
          title={picked[1]}
          body={codePoints(picked[0])}
          onCancel={() => setPicked(null)}
          actions={[{ label: "Copy Character", style: "accent", run: () => void copy(picked) }]}
        >
          <p className="select-text py-2 text-center text-8xl">{picked[0]}</p>
        </Dialog>
      )}
    </div>
  );
}
