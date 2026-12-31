// Cards with their subagents below them, in columns. Both arrangements of the board are made of these.
import { boxAt, CARD, Grid } from "./geometry";
import type { Box, Card, ItemId, Model, Place, Point } from "./types";

export const ROW = 24;
/** Automatic things come no closer than this to what is in their way. */
const CLEAR = 12;
const NESTED = { gap: 16, step: 22, levels: 5 } as const;

/** Something that holds boxes: the board, or the inside of one project frame. */
export interface Ground {
  readonly boxes: Map<ItemId, Box>;
  /** What automatic boxes keep clear of. */
  readonly taken: Grid<ItemId>;
  /** The cards that a person placed. */
  readonly byHand: Set<ItemId>;
  readonly own: (card: Card) => Place | undefined;
}

export const groundOf = (own: Ground["own"]): Ground => ({ boxes: new Map(), taken: new Grid(), byHand: new Set(), own });

export function put({ boxes, taken }: Ground, id: ItemId, box: Box) {
  boxes.set(id, box);
  taken.set(id, box);
}

/** The first free place straight below, or the box as it is. */
export function clear({ taken }: Ground, box: Box): Box {
  for (let place = box; ; ) {
    const bottom = taken.lowest(place, CLEAR);
    if (bottom === null) return place;
    place = { ...place, y: bottom + ROW };
  }
}

export interface Families {
  /** The top cards of each machine. A subagent on another machine counts as one there. */
  readonly roots: ReadonlyMap<string, ReadonlyArray<Card>>;
  readonly children: ReadonlyMap<ItemId, ReadonlyArray<Card>>;
}

export function familiesOf({ placed, cards }: Model): Families {
  const here = new Set(placed);
  const roots = new Map<string, Card[]>();
  const children = new Map<ItemId, Card[]>();
  for (const id of placed) {
    const card = cards.get(id);
    if (!card) continue;
    const hangs = card.parent !== null && here.has(card.parent) && cards.get(card.parent)?.machine === card.machine;
    const [lists, key] = hangs ? [children, card.parent!] : [roots, card.machine];
    const list = lists.get(key);
    if (list) list.push(card);
    else lists.set(key, [card]);
  }
  return { roots, children };
}

/** Whether a card has a slot among the automatic ones. One that was dropped at a chosen spot has none. */
const hasSlot = (ground: Ground, card: Card) => ground.own(card)?.free !== true;
export const slotsIn = (ground: Ground, cards: ReadonlyArray<Card>) => Math.max(1, cards.filter((card) => hasSlot(ground, card)).length);

export function packer({ children }: Families) {
  const below = (card: Card) => children.get(card.id) ?? [];

  /** The height of a family before anyone touched it. Its slot keeps that, so a drag never pulls a neighbour up. */
  const heightOf = (ground: Ground, card: Card): number =>
    below(card).reduce((height, child) => height + (hasSlot(ground, child) ? NESTED.gap + heightOf(ground, child) : 0), CARD.h);

  /** Takes the places that people chose, so that whatever is placed before them already keeps clear. */
  function reserve(ground: Ground, cards: Iterable<Card>) {
    for (const card of cards) {
      const own = ground.own(card);
      if (own) ground.taken.set(card.id, own);
      reserve(ground, below(card));
    }
  }

  function place(ground: Ground, card: Card, slot: Point, level = 0) {
    const own = ground.own(card);
    const inset = Math.min(level, NESTED.levels) * NESTED.step;
    const { x, y, w, h } = own ?? clear(ground, boxAt(slot, { w: CARD.w - inset, h: CARD.h }));
    if (own) ground.byHand.add(card.id);
    put(ground, card.id, { x, y, w, h });
    const next = { x: x + (level < NESTED.levels ? NESTED.step : 0), y: y + h + NESTED.gap };
    for (const child of below(card)) {
      place(ground, child, next, level + 1);
      if (hasSlot(ground, child)) next.y += NESTED.gap + heightOf(ground, child);
    }
  }

  /** Each family goes into the column that is shortest so far. Returns the height of the longest one. */
  function pack(ground: Ground, cards: ReadonlyArray<Card>, columns: number, pitch: number, corner: Point): number {
    const heights = Array.from({ length: columns }, () => 0);
    const slots = cards.map((card): readonly [Card, Point] => {
      const height = Math.min(...heights);
      const column = heights.indexOf(height);
      if (hasSlot(ground, card)) heights[column] = height + heightOf(ground, card) + ROW;
      return [card, { x: corner.x + column * pitch, y: corner.y + height }];
    });
    // The families of cards placed by hand come first, because those cards do not move.
    for (const [card, slot] of slots) if (ground.own(card)) place(ground, card, slot);
    for (const [card, slot] of slots) if (!ground.own(card)) place(ground, card, slot);
    return Math.max(CARD.h, Math.max(...heights) - ROW);
  }

  return { heightOf, reserve, place, pack };
}
