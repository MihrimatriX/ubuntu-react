// The find bar of GNOME Text Editor: it floats over the top right corner of the document, counts the matches and can
// grow a second row for replacing. CodeMirror does the searching; its own panel stays hidden.
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  openSearchPanel,
  replaceAll,
  replaceNext,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";

import type { EditorView } from "@codemirror/view";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useOS } from "../../os/store";
import { ChevronDown, ChevronUp, EllipsisVertical, SwapVertical, X } from "../../os/symbolic";
import { HeaderButton, toast } from "../../shell/adw";

const COUNT_LIMIT = 9999;

export function SearchBar({
  view,
  windowId,
  replacing,
  setReplacing,
  /** Changes whenever the bar is asked for again, so the field takes the focus back. */
  request,
  /** Changes with the document and the cursor, so the count stays right. */
  version,
  onClose,
}: {
  view: EditorView;
  windowId: string;
  replacing: boolean;
  setReplacing: (on: boolean) => void;
  request: number;
  version: string;
  onClose: () => void;
}) {
  const [text, setText] = useState("");
  const [replacement, setReplacement] = useState("");
  const [options, setOptions] = useState({ regexp: false, caseSensitive: false, wholeWord: false });
  const [count, setCount] = useState({ at: 0, total: 0 });
  const field = useRef<HTMLInputElement>(null);
  const query = new SearchQuery({ search: text, replace: replacement, literal: !options.regexp, ...options });

  // Opening the bar searches for the selected text, like GNOME does.
  const open = useEffectEvent(() => {
    openSearchPanel(view);
    const { from, to } = view.state.selection.main;
    const selected = view.state.sliceDoc(from, Math.min(to, from + 200));
    if (selected && !selected.includes("\n")) setText(selected);
    field.current?.focus();
    field.current?.select();
  });
  useEffect(() => open(), [view, request]);

  const search = useEffectEvent(() => {
    view.dispatch({ effects: setSearchQuery.of(query) });
    if (!query.valid) return;
    // Typing jumps to the first match from where the cursor is.
    const from = view.state.selection.main.from;
    const cursor = query.getCursor(view.state, from);
    let next = cursor.next();
    if (next.done) next = query.getCursor(view.state).next();
    if (!next.done)
      view.dispatch({ selection: { anchor: next.value.from, head: next.value.to }, scrollIntoView: true });
  });
  useEffect(() => search(), [text, options]);
  useEffect(() => {
    view.dispatch({ effects: setSearchQuery.of(query) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `query` is rebuilt from exactly these on every render
  }, [replacement]);

  const recount = useEffectEvent(() => {
    let [at, total] = [0, 0];
    const { from, to } = view.state.selection.main;
    if (query.valid) {
      const cursor = query.getCursor(view.state);
      for (let next = cursor.next(); !next.done && total < COUNT_LIMIT; next = cursor.next()) {
        total++;
        if (next.value.from === from && next.value.to === to) at = total;
      }
    }
    setCount({ at, total });
  });
  useEffect(() => recount(), [text, options, version]);

  const close = () => {
    closeSearchPanel(view);
    onClose();
    view.focus();
  };
  const missing = text !== "" && !count.total;
  const toggle = (key: keyof typeof options) => () => setOptions((all) => ({ ...all, [key]: !all[key] }));
  return (
    <div
      role="search"
      className="anim-pop absolute right-4 top-0 z-20 flex w-[420px] max-w-[calc(100%-32px)] flex-col gap-1.5 rounded-b-xl border border-t-0 border-line bg-header p-1.5 text-fg shadow-lg"
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
      }}
    >
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          <input
            ref={field}
            aria-label="Find"
            placeholder="Find"
            value={text}
            className={`field w-full pr-20 ${missing || (!query.valid && text) ? "ring-2 ring-[#c01c28]" : ""}`}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              (e.shiftKey ? findPrevious : findNext)(view);
            }}
          />
          {text && (
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-dim">
              {count.at} of {count.total}
              {count.total === COUNT_LIMIT && "+"}
            </span>
          )}
        </div>
        <HeaderButton label="Previous Match (Shift+Enter)" disabled={!count.total} onClick={() => findPrevious(view)}>
          <ChevronUp />
        </HeaderButton>
        <HeaderButton label="Next Match (Enter)" disabled={!count.total} onClick={() => findNext(view)}>
          <ChevronDown />
        </HeaderButton>
        <HeaderButton label="Find and Replace" active={replacing} onClick={() => setReplacing(!replacing)}>
          <SwapVertical />
        </HeaderButton>
        <HeaderButton
          label="Search Options"
          onClick={(e) =>
            useOS.getState().openPopover(e.currentTarget, [
              { label: "Regular Expressions", checked: options.regexp, action: toggle("regexp") },
              { label: "Case Sensitive", checked: options.caseSensitive, action: toggle("caseSensitive") },
              { label: "Match Whole Word Only", checked: options.wholeWord, action: toggle("wholeWord") },
            ])
          }
        >
          <EllipsisVertical />
        </HeaderButton>
        <HeaderButton label="Close Search" onClick={close}>
          <X />
        </HeaderButton>
      </div>
      {replacing && (
        <div className="flex items-center gap-1.5">
          <input
            aria-label="Replace"
            placeholder="Replace"
            value={replacement}
            className="field min-w-0 flex-1"
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              replaceNext(view);
            }}
          />
          <button className="btn" disabled={!count.total} onClick={() => replaceNext(view)}>
            Replace
          </button>
          <button
            className="btn"
            disabled={!count.total}
            onClick={() => {
              const { total } = count;
              replaceAll(view);
              toast(windowId, `${total} replacement${total === 1 ? "" : "s"} made`);
            }}
          >
            Replace All
          </button>
        </div>
      )}
    </div>
  );
}
