// AisleRiot with its default game, Klondike: drag cards between the piles, double-click to send one home, click the
// stock to deal. Undo, redo, hints and restarting the same deal work as in the original; statistics are kept.
import { useEffect, useReducer, useRef, useState } from "react";
import {
  collect,
  deal,
  draw,
  fits,
  FOUNDATIONS,
  hint,
  homeFor,
  isRed,
  isWon,
  move,
  run,
  score,
  SUITS,
  TABLEAU,
  type Card,
  type Game,
} from "../../lib/klondike";
import { useOS } from "../../os/store";
import { Redo, Undo } from "../../os/symbolic-apps";
import { track } from "../../os/useDragResize";
import { HeaderButton, MainMenu, type ShortcutGroup } from "../../shell/adw";
import { Dialog, HeaderSlot } from "../../shell/chrome";
import type { AppProps } from "../registry";

const SHORTCUTS: ShortcutGroup[] = [
  {
    title: "Game",
    shortcuts: [
      ["Ctrl+N", "New game"],
      ["Ctrl+R", "Restart"],
      ["Ctrl+Z", "Undo"],
      ["Ctrl+Shift+Z", "Redo"],
      ["Ctrl+H", "Hint"],
      ["Space", "Deal the next cards"],
      ["Ctrl+D", "Move all possible cards home"],
      ["F11", "Full screen"],
    ],
  },
];

type Play = { first: Game; past: Game[]; game: Game; future: Game[] };
type Action = { type: "new" | "restart" | "undo" | "redo" } | { type: "play"; game: Game | null };

const begin = (first: Game): Play => ({ first, past: [], game: first, future: [] });
function reducer(play: Play, action: Action): Play {
  const { first, past, game, future } = play;
  switch (action.type) {
    case "new":
      return begin(deal());
    case "restart":
      return begin(first);
    case "undo":
      return past.length ? { first, past: past.slice(0, -1), game: past.at(-1)!, future: [game, ...future] } : play;
    case "redo":
      return future.length ? { first, past: [...past, game], game: future[0]!, future: future.slice(1) } : play;
    case "play":
      return action.game ? { first, past: [...past, game], game: action.game, future: [] } : play;
  }
}

const RANKS = ["", "A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const NAMES = ["clubs", "diamonds", "hearts", "spades"];
const SIDES = (rows: number[]) => rows.flatMap((y): [number, number][] => [[0, y], [2, y]]); // prettier-ignore
/** Where the pips go: column 0–2 and height 0–1. */
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 0.5]],
  2: [[1, 0], [1, 1]],
  3: [[1, 0], [1, 0.5], [1, 1]],
  4: SIDES([0, 1]),
  5: [...SIDES([0, 1]), [1, 0.5]],
  6: SIDES([0, 0.5, 1]),
  7: [...SIDES([0, 0.5, 1]), [1, 0.25]],
  8: [...SIDES([0, 0.5, 1]), [1, 0.25], [1, 0.75]],
  9: [...SIDES([0, 1 / 3, 2 / 3, 1]), [1, 0.5]],
  10: [...SIDES([0, 1 / 3, 2 / 3, 1]), [1, 1 / 6], [1, 5 / 6]],
}; // prettier-ignore

/** A card drawn at 100 × 140 and scaled to its place. */
function CardFace({ card }: { card: Card }) {
  if (!card.up)
    return (
      <svg viewBox="0 0 100 140" className="block size-full">
        <rect x="0.5" y="0.5" width="99" height="139" rx="7" fill="#fff" stroke="#0005" />
        <rect x="6" y="6" width="88" height="128" rx="4" fill="#77216f" />
        <path
          d="M6 6 94 134M94 6 6 134M50 6v128M6 70h88M6 38l88 64M94 38 6 102"
          stroke="#e95420"
          strokeWidth="2"
          opacity="0.75"
        />
        <circle cx="50" cy="70" r="17" fill="#e95420" stroke="#fff" strokeWidth="3" />
      </svg>
    );
  const color = isRed(card) ? "#c7162b" : "#1b1b1b";
  const suit = SUITS[card.suit]!;
  const corner = (
    <g fill={color} textAnchor="middle" fontWeight="700">
      <text x="13" y="20" fontSize="19">
        {RANKS[card.rank]}
      </text>
      <text x="13" y="37" fontSize="17">
        {suit}
      </text>
    </g>
  );
  return (
    <svg
      viewBox="0 0 100 140"
      className="block size-full font-sans"
      aria-label={`${RANKS[card.rank]} of ${NAMES[card.suit]}`}
    >
      <rect x="0.5" y="0.5" width="99" height="139" rx="7" fill="#fff" stroke="#0005" />
      {corner}
      <g transform="rotate(180 50 70)">{corner}</g>
      {card.rank > 10 ? (
        <g textAnchor="middle" fill={color}>
          <rect
            x="25"
            y="16"
            width="50"
            height="108"
            rx="4"
            fill={isRed(card) ? "#fbe3df" : "#e6e3ee"}
            stroke={color}
          />
          <path d="M25 70h50" stroke={color} strokeDasharray="3 3" />
          {[0, 180].map((angle) => (
            <g key={angle} transform={`rotate(${angle} 50 70)`}>
              <text x="50" y="60" fontSize="42" fontWeight="700" fontFamily="Georgia, serif">
                {RANKS[card.rank]}
              </text>
              <text x="35" y="30" fontSize="15">
                {suit}
              </text>
            </g>
          ))}
        </g>
      ) : (
        PIPS[card.rank]!.map(([column, height], index) => (
          <text
            key={index}
            x={30 + column * 20}
            y={26 + height * 88}
            fontSize={card.rank === 1 ? 54 : 24}
            fill={color}
            textAnchor="middle"
            dominantBaseline="central"
            transform={height > 0.5 ? `rotate(180 ${30 + column * 20} ${26 + height * 88})` : undefined}
          >
            {suit}
          </text>
        ))
      )}
    </svg>
  );
}

type Held = { from: string; count: number; dx: number; dy: number };

export default function Solitaire({ windowId }: AppProps) {
  const [{ first, past, game, future }, dispatch] = useReducer(reducer, null, () => begin(deal()));
  const { solitaireDraw, solitaireStats } = useOS((state) => state.settings);
  const { setSetting } = useOS.getState();
  const [held, setHeld] = useState<Held | null>(null);
  const [shown, setShown] = useState<{ piles: string[]; text: string } | null>(null);
  const [stats, setStats] = useState(false);
  const [size, setSize] = useState({ w: 780, h: 560 });
  const root = useRef<HTMLDivElement>(null);
  const won = isWon(game);

  useEffect(() => {
    const el = root.current!;
    el.focus();
    useOS.getState().patchWindow(windowId, { title: "Klondike" });
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) =>
      setSize({ w: entry!.contentRect.width, h: entry!.contentRect.height }),
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [windowId]);
  // A deal counts once its first card moves, and as a win when the last one is home.
  const started = past.length === 1 && !future.length;
  useEffect(() => {
    if (!started && !won) return;
    const { solitaireStats: old } = useOS.getState().settings;
    setSetting("solitaireStats", won ? { ...old, won: old.won + 1 } : { ...old, played: old.played + 1 });
  }, [started, won, first, setSetting]);

  const play = (next: Game | null) => {
    setShown(null);
    dispatch({ type: "play", game: next });
  };
  const act = (type: "new" | "restart" | "undo" | "redo") => {
    setShown(null);
    dispatch({ type });
  };
  const dealCards = () => play(draw(game, solitaireDraw));
  const showHint = () => {
    const next = hint(game);
    if (!next) setShown({ piles: [], text: "No hint available right now" });
    else if (next === "deal") setShown({ piles: ["stock"], text: "Deal a new card from the deck" });
    else {
      const card = game[next.from]!.at(-next.count)!;
      setShown({ piles: [next.from, next.to], text: `Move the ${RANKS[card.rank]} of ${NAMES[card.suit]}` });
    }
  };

  const gap = Math.max(6, size.w * 0.016);
  const cardWidth = Math.min((size.w - gap * 8) / 7, (size.h - 40) / 5.2);
  const cardHeight = cardWidth * 1.4;
  const left = (size.w - cardWidth * 7 - gap * 6) / 2;
  const columnX = (column: number) => left + column * (cardWidth + gap);
  const place = (pile: string) => {
    const index = Number(pile[1]);
    if (pile === "stock") return { x: columnX(0), y: gap };
    if (pile === "waste") return { x: columnX(1), y: gap };
    if (pile.startsWith("f")) return { x: columnX(3 + index), y: gap };
    return { x: columnX(index), y: gap * 2.5 + cardHeight };
  };
  /** How far each card of a pile is from the pile's own place. */
  const offsets = (pile: string): { x: number; y: number }[] => {
    const cards = game[pile]!;
    if (pile === "waste") {
      const fanned = Math.min(cards.length, solitaireDraw);
      return cards.map((_, i) => ({ x: Math.max(0, i - (cards.length - fanned)) * cardWidth * 0.22, y: 0 }));
    }
    if (!pile.startsWith("t")) return cards.map(() => ({ x: 0, y: 0 }));
    const space = size.h - 28 - place(pile).y - cardHeight - gap;
    const wanted = cards.slice(0, -1).reduce((sum, card) => sum + (card.up ? 0.28 : 0.13), 0) * cardHeight;
    const squeeze = Math.min(1, space / (wanted || 1));
    let y = 0;
    return cards.map((card) => {
      const at = { x: 0, y };
      y += (card.up ? 0.28 : 0.13) * cardHeight * squeeze;
      return at;
    });
  };

  function pickUp(event: React.PointerEvent, from: string, count: number) {
    const cards = event.button === 0 ? run(game, from, count) : null;
    if (!cards) return;
    const pileAt = (x: number, y: number) => {
      const under = document.elementsFromPoint(x, y).map((el) => el.closest<HTMLElement>("[data-pile]")?.dataset.pile);
      return under.find((pile) => pile && pile !== from && fits(game, cards, pile));
    };
    let target: string | undefined;
    track(
      event,
      3,
      (dx, dy, pointer) => {
        setHeld({ from, count, dx, dy });
        // The middle of the card counts too, so it does not matter where it was grabbed.
        const box = root.current!.getBoundingClientRect();
        const index = game[from]!.length - count;
        const at = offsets(from)[index]!;
        const middle = {
          x: box.left + place(from).x + at.x + dx + cardWidth / 2,
          y: box.top + place(from).y + at.y + dy + cardHeight / 3,
        };
        target = pileAt(pointer.clientX, pointer.clientY) ?? pileAt(middle.x, middle.y);
      },
      () => {
        setHeld(null);
        if (target) play(move(game, { from, count, to: target }));
      },
    );
  }

  function onKeyDown(event: React.KeyboardEvent) {
    const key = event.key.toLowerCase();
    if (event.ctrlKey && key === "z") act(event.shiftKey ? "redo" : "undo");
    else if (event.ctrlKey && key === "n") act("new");
    else if (event.ctrlKey && key === "r") act("restart");
    else if (event.ctrlKey && key === "h") showHint();
    else if (event.ctrlKey && key === "d") play(collect(game));
    else if (key === " " && !event.ctrlKey) dealCards();
    else return;
    event.preventDefault();
  }

  const empty = (pile: string) => (
    <div
      key={`empty-${pile}`}
      data-pile={pile}
      className={`absolute grid place-items-center rounded-lg border-2 text-white/30 ${shown?.piles.includes(pile) ? "border-[#ffd866]" : "border-white/20"}`}
      style={{
        left: place(pile).x,
        top: place(pile).y,
        width: cardWidth,
        height: cardHeight,
        fontSize: cardWidth * 0.5,
      }}
      onClick={() => pile === "stock" && dealCards()}
    >
      {pile === "stock" ? "↻" : pile.startsWith("f") ? "A" : ""}
    </div>
  );
  return (
    <div
      ref={root}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      className="relative h-full overflow-hidden bg-[radial-gradient(circle_at_50%_30%,#2f7d52,#1b5637)] outline-none"
    >
      <HeaderSlot windowId={windowId}>
        <button className="btn btn-flat" onClick={() => act("new")}>
          New Game
        </button>
        <HeaderButton label="Undo" disabled={!past.length} onClick={() => act("undo")}>
          <Undo />
        </HeaderButton>
        <HeaderButton label="Redo" disabled={!future.length} onClick={() => act("redo")}>
          <Redo />
        </HeaderButton>
      </HeaderSlot>
      <HeaderSlot windowId={windowId} side="end">
        <button className="btn btn-flat" onClick={showHint}>
          Hint
        </button>
      </HeaderSlot>
      <MainMenu
        windowId={windowId}
        appId="solitaire"
        shortcuts={SHORTCUTS}
        items={[
          { label: "New Game", shortcut: "Ctrl+N", action: () => act("new") },
          { label: "Restart", shortcut: "Ctrl+R", disabled: !past.length, action: () => act("restart") },
          { label: "Move Cards Home", shortcut: "Ctrl+D", action: () => play(collect(game)) },
          "separator",
          { label: "Deal One Card", checked: solitaireDraw === 1, action: () => setSetting("solitaireDraw", 1) },
          { label: "Deal Three Cards", checked: solitaireDraw === 3, action: () => setSetting("solitaireDraw", 3) },
          "separator",
          { label: "Statistics", action: () => setStats(true) },
        ]}
      />
      {["stock", "waste", ...FOUNDATIONS, ...TABLEAU].map((pile) => {
        const { x, y } = place(pile);
        const at = offsets(pile);
        const cards = game[pile]!;
        // A deck of dozens of cards on one spot needs only its top ones drawn.
        const from = pile.startsWith("t") ? 0 : Math.max(0, cards.length - 4);
        return [
          empty(pile),
          ...cards.slice(from).map((card, shownIndex) => {
            const index = from + shownIndex;
            const count = cards.length - index;
            const lifted = held?.from === pile && count <= held.count;
            const marked = shown?.piles.includes(pile) && index === cards.length - 1;
            return (
              <div
                key={card.id}
                data-pile={pile}
                data-card={card.up ? `${RANKS[card.rank]}${SUITS[card.suit]}` : undefined}
                className={`absolute rounded-lg ${lifted ? "pointer-events-none drop-shadow-xl" : "transition-[left,top] duration-150"} ${marked ? "ring-4 ring-[#ffd866]" : ""}`}
                style={{
                  left: x + at[index]!.x,
                  top: y + at[index]!.y,
                  width: cardWidth,
                  height: cardHeight,
                  zIndex: lifted ? 100 + index : index + 1,
                  transform: lifted ? `translate(${held.dx}px, ${held.dy}px)` : undefined,
                }}
                onClick={() => pile === "stock" && dealCards()}
                onPointerDown={(event) => pickUp(event, pile, count)}
                onDoubleClick={() => {
                  const to = count === 1 ? homeFor(game, pile) : undefined;
                  if (to) play(move(game, { from: pile, count: 1, to }));
                }}
              >
                <CardFace card={card} />
              </div>
            );
          }),
        ];
      })}
      <footer className="absolute inset-x-0 bottom-0 z-[200] flex h-7 items-center gap-6 bg-window px-3 text-xs">
        <span>Stock left: {game.stock!.length}</span>
        <span className="flex-1 truncate text-center" role="status">
          {shown?.text}
        </span>
        <span>Score: {score(game)}</span>
      </footer>
      {won && (
        <div className="relative z-[300] h-full">
          <Dialog
            title="Congratulations, You Have Won!"
            body={`You have won ${solitaireStats.won} of ${solitaireStats.played} games.`}
            cancelLabel="Close Window"
            onCancel={() => useOS.getState().closeWindow(windowId)}
            actions={[{ label: "New Game", style: "accent", run: () => act("new") }]}
          />
        </div>
      )}
      {stats && (
        <div className="relative z-[300] h-full">
          <Dialog
            title="Klondike Statistics"
            onCancel={() => setStats(false)}
            actions={[
              { label: "Reset", style: "danger", run: () => setSetting("solitaireStats", { played: 0, won: 0 }) },
            ]}
            cancelLabel="Close"
          >
            <dl className="grid grid-cols-2 gap-y-1 text-sm [&>dd]:text-right">
              <dt>Wins</dt>
              <dd>{solitaireStats.won}</dd>
              <dt>Total</dt>
              <dd>{solitaireStats.played}</dd>
              <dt>Percentage</dt>
              <dd>{solitaireStats.played ? Math.round((solitaireStats.won / solitaireStats.played) * 100) : 0} %</dd>
            </dl>
          </Dialog>
        </div>
      )}
    </div>
  );
}
