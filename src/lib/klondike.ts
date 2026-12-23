// Klondike, the solitaire AisleRiot starts with. Piles are named "stock", "waste", "f0"…"f3" (foundations) and
// "t0"…"t6" (tableau); the last card of a pile is its top. Every function returns a new game or null when the rules
// do not allow the move.
export type Card = { id: number; suit: number; rank: number; up: boolean };
export type Game = Record<string, Card[]>;
export type Move = { from: string; count: number; to: string };

export const SUITS = ["♣", "♦", "♥", "♠"];
export const FOUNDATIONS = ["f0", "f1", "f2", "f3"];
export const TABLEAU = ["t0", "t1", "t2", "t3", "t4", "t5", "t6"];
export const isRed = ({ suit }: Card) => suit === 1 || suit === 2;

export function shuffled<T>(items: T[], random = Math.random): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

export function deal(random = Math.random): Game {
  const deck = shuffled(
    Array.from({ length: 52 }, (_, id): Card => ({ id, suit: Math.floor(id / 13), rank: (id % 13) + 1, up: false })),
    random,
  );
  const game: Game = { stock: [], waste: [] };
  FOUNDATIONS.forEach((pile) => (game[pile] = []));
  TABLEAU.forEach((pile, column) => {
    game[pile] = deck.splice(0, column + 1).map((card, index) => ({ ...card, up: index === column }));
  });
  return { ...game, stock: deck };
}

/** Turns `count` cards from the stock onto the waste; an empty stock takes the waste back. */
export function draw(game: Game, count: number): Game | null {
  const { stock = [], waste = [] } = game;
  if (!stock.length) {
    if (!waste.length) return null;
    return { ...game, stock: waste.toReversed().map((card) => ({ ...card, up: false })), waste: [] };
  }
  const drawn = stock.slice(-count).reverse();
  return { ...game, stock: stock.slice(0, -count), waste: [...waste, ...drawn.map((card) => ({ ...card, up: true }))] };
}

/** The top `count` cards of a pile when they may be picked up together: a face-up run of alternating colors. */
export function run(game: Game, from: string, count: number): Card[] | null {
  const cards = game[from]!.slice(-count);
  if (cards.length !== count || from === "stock" || !cards[0]?.up) return null;
  if (count > 1 && !from.startsWith("t")) return null;
  const linked = cards.every((card, index) => {
    const above = cards[index - 1];
    return !above || (above.rank === card.rank + 1 && isRed(above) !== isRed(card));
  });
  return linked ? cards : null;
}

export function fits(game: Game, cards: Card[], to: string): boolean {
  const top = game[to]!.at(-1);
  const first = cards[0]!;
  if (to.startsWith("f"))
    return cards.length === 1 && (top ? top.suit === first.suit && first.rank === top.rank + 1 : first.rank === 1);
  if (!to.startsWith("t")) return false;
  return top ? top.up && top.rank === first.rank + 1 && isRed(top) !== isRed(first) : first.rank === 13;
}

export function move(game: Game, { from, count, to }: Move): Game | null {
  const cards = from === to ? null : run(game, from, count);
  if (!cards || !fits(game, cards, to)) return null;
  const rest = game[from]!.slice(0, -count);
  // The card that comes to light turns over.
  const last = rest.at(-1);
  if (last && !last.up) rest[rest.length - 1] = { ...last, up: true };
  return { ...game, [from]: rest, [to]: [...game[to]!, ...cards] };
}

/** Where a double-click sends the top card. */
export const homeFor = (game: Game, from: string): string | undefined => {
  const card = run(game, from, 1);
  return card && !from.startsWith("f") ? FOUNDATIONS.find((pile) => fits(game, card, pile)) : undefined;
};

export const score = (game: Game) => FOUNDATIONS.reduce((sum, pile) => sum + game[pile]!.length, 0);
export const isWon = (game: Game) => score(game) === 52;

/** Sends every card home that can go, one after the other. */
export function collect(game: Game): Game {
  for (const from of ["waste", ...TABLEAU]) {
    const to = homeFor(game, from);
    if (to) return collect(move(game, { from, count: 1, to })!);
  }
  return game;
}

/** A useful move: home first, then one that turns a card over or empties the waste; else to deal, or null. */
export function hint(game: Game): Move | "deal" | null {
  for (const from of ["waste", ...TABLEAU]) {
    const to = homeFor(game, from);
    if (to) return { from, count: 1, to };
  }
  for (const from of [...TABLEAU, "waste"]) {
    const pile = game[from]!;
    const count = from === "waste" ? 1 : pile.filter((card) => card.up).length;
    const cards = count ? run(game, from, count) : null;
    // Moving a king that already has its own column gains nothing.
    if (!cards || (count === pile.length && from !== "waste" && cards[0]!.rank === 13)) continue;
    const to = TABLEAU.find((target) => target !== from && fits(game, cards, target));
    if (to) return { from, count, to };
  }
  return game.stock!.length || game.waste!.length ? "deal" : null;
}
