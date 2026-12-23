// The one context menu. Anyone calls useOS().openMenu(event, items) with a plain item array; this renders it, flips it
// back inside the viewport after measuring, and supports ↑/↓/Home/End/Enter/Esc. An item with `items` opens a submenu
// beside it on hover, click or →; ← goes back.
import { useEffectEvent, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronRight } from "../os/symbolic";
import { useOS, type MenuItem } from "../os/store";

const MARGIN = 6;
type Size = { width: number; height: number };
type Point = { x: number; y: number };

/** `size` pixels from `start`, or ending at `end` when that would leave the screen; always inside it. */
const fit = (start: number, end: number, size: number, limit: number) =>
  Math.max(MARGIN, start + size > limit - MARGIN ? Math.min(end - size, limit - size - MARGIN) : start);

function Panel({
  items,
  place,
  focus,
  onBack,
}: {
  items: MenuItem[];
  place: (size: Size) => Point;
  /** Whether the keyboard moves into the panel when it opens. */
  focus: boolean;
  onBack?: () => void;
}) {
  const closeMenu = useOS((state) => state.closeMenu);
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [open, setOpen] = useState<{ index: number; box: DOMRect; focus: boolean } | null>(null);
  const checkable = items.some((item) => item !== "separator" && item.checked !== undefined);
  const buttons = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>(":scope > button:not(:disabled)") ?? [])];

  const settle = useEffectEvent(() => {
    setPosition(place(ref.current!.getBoundingClientRect()));
    setOpen(null);
    if (focus) buttons()[0]?.focus();
  });
  useLayoutEffect(() => settle(), [items]);

  const show = (index: number, button: HTMLElement, withFocus: boolean) =>
    setOpen({ index, box: button.getBoundingClientRect(), focus: withFocus });

  function onKeyDown(event: KeyboardEvent) {
    const all = buttons();
    const current = document.activeElement as HTMLButtonElement;
    const index = all.indexOf(current);
    const moves: Record<string, number> = {
      ArrowDown: index + 1,
      ArrowUp: index - 1,
      Home: 0,
      End: all.length - 1,
    };
    if (event.key === "Escape") closeMenu();
    else if (event.key === "ArrowLeft" && onBack) onBack();
    else if (event.key === "ArrowRight" && current?.getAttribute("aria-haspopup"))
      show(Number(current.dataset.index), current, true);
    else if (event.key in moves) all.at(moves[event.key]! % all.length)?.focus();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  const submenu = open && items[open.index];
  return (
    <>
      <div
        ref={ref}
        role="menu"
        onKeyDown={onKeyDown}
        onPointerDown={(e) => e.stopPropagation()}
        className="anim-pop absolute max-h-[calc(100vh-12px)] min-w-52 overflow-y-auto rounded-xl border border-line bg-popover p-1.5 text-sm text-fg shadow-2xl"
        style={{ left: position.x, top: position.y }}
      >
        {items.map((item, index) =>
          item === "separator" ? (
            <div key={index} role="separator" className="mx-2 my-1 h-px bg-line" />
          ) : item.heading ? (
            <div key={index} className="max-w-64 truncate px-3 pb-1 pt-0.5 text-xs font-bold text-fg-dim">
              {item.label}
            </div>
          ) : (
            <button
              key={index}
              role="menuitem"
              data-index={index}
              disabled={item.disabled}
              aria-haspopup={item.items ? "menu" : undefined}
              aria-expanded={item.items ? open?.index === index : undefined}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-left focus:bg-hover focus:outline-none disabled:opacity-40 ${open?.index === index ? "bg-hover" : ""}`}
              onPointerEnter={(e) => {
                e.currentTarget.focus({ preventScroll: true }); // as in GTK, pointer and keyboard share one highlight
                if (item.items) show(index, e.currentTarget, false);
                else setOpen(null);
              }}
              onClick={(e) => {
                if (item.items) return show(index, e.currentTarget, true);
                closeMenu();
                item.action?.();
              }}
            >
              {checkable && <span className="w-4">{item.checked && <Check className="size-4" />}</span>}
              <span className="flex-1">{item.label}</span>
              {item.shortcut && <span className="text-xs text-fg-dim">{item.shortcut}</span>}
              {item.items && <ChevronRight className="-mr-1 size-4 text-fg-dim" />}
            </button>
          ),
        )}
      </div>
      {open && submenu && submenu !== "separator" && submenu.items && (
        <Panel
          key={`${open.index}${open.focus}`}
          items={submenu.items}
          focus={open.focus}
          place={({ width, height }) => ({
            x: fit(open.box.right + 2, open.box.left - 2, width, innerWidth),
            y: fit(open.box.top - 7, open.box.bottom + 7, height, innerHeight),
          })}
          onBack={() => {
            ref.current?.querySelector<HTMLElement>(`[data-index="${open.index}"]`)?.focus();
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

export function ContextMenu() {
  const menu = useOS((state) => state.menu);
  const closeMenu = useOS((state) => state.closeMenu);
  if (!menu) return null;
  return (
    <div
      className="fixed inset-0 z-[9000]"
      onPointerDown={closeMenu}
      onContextMenu={(e) => {
        e.preventDefault();
        closeMenu();
      }}
    >
      <Panel
        items={menu.items}
        focus
        place={({ width, height }) => {
          // Popovers hang from the anchor's right edge (menu.x), context menus start at the pointer.
          const inside = (x: number) => Math.max(MARGIN, Math.min(x, innerWidth - width - MARGIN));
          return {
            x: menu.alignStart
              ? inside(menu.x)
              : menu.popover
                ? inside(menu.x - width)
                : fit(menu.x, menu.x, width, innerWidth),
            y: fit(menu.y, menu.y, height, innerHeight),
          };
        }}
      />
    </div>
  );
}
