// Works out what is on the board and where, after every change.
import { DAY } from "../../../core/format";
import { arrange } from "./arrange";
import { CHAT, MOST_ELEMENTS } from "./geometry";
import { isLive, kept } from "./model";
import type { BoardState, Card, ItemId, Layout, Machine, Model, Scope } from "./types";

/** The fields of the saved board that move something or decide who is on it. A change of any other leaves the layout alone. */
const MOVES = ["projects", "pins", "positions", "grouped", "frames", "collapsed", "hubs", "groupedHubs", "tiles", "hidden", "seen"] as const;

const MOST_ON_SHELF = 80;

const urgency = (card: Card) => (card.ask !== null ? 0 : isLive(card) ? 1 : card.state === "Failed" ? 2 : 3);

/** What needs the person comes first. Live threads by their start, others by their last change. */
const byUrgency = (a: Card, b: Card) => urgency(a) - urgency(b) || (isLive(a) ? (a.since ?? 0) - (b.since ?? 0) : b.updated - a.updated);

type Slots = ReturnType<typeof createSlots>;

export function createSlots() {
  const ranks = new Map<ItemId, number>();
  return {
    rank: (id: ItemId) => ranks.get(id) ?? Infinity,
    /** Gives a place in the order to each card and machine that has none yet. */
    learn: (cards: ReadonlyArray<Card>) => {
      const fresh = cards.filter(({ id }) => !ranks.has(id));
      // Subagents stay in the order in which T3 lists them.
      for (const { machine, id } of [...fresh.filter(({ listed }) => listed).sort(byUrgency), ...fresh]) {
        if (!ranks.has(machine)) ranks.set(machine, ranks.size);
        if (!ranks.has(id)) ranks.set(id, ranks.size);
      }
    },
    /** A new visit begins with the most urgent again. */
    forget: () => ranks.clear(),
  };
}

export interface Surroundings {
  readonly slots: Slots;
  readonly hasChats: () => boolean;
  readonly onFault: (error: unknown) => void;
}

type Belongs = (card: Card) => boolean;

/** Cards that stay whatever the scope says: pinned ones, and owners of a tile or note. */
function pinsOf({ pins, tiles }: BoardState["saved"]): ReadonlySet<ItemId> {
  const owners = Object.values(tiles).flatMap(({ owner }) => owner ?? []);
  return new Set([...Object.keys(pins), ...owners]);
}

function scopeOf(scope: Scope, pinned: ReadonlySet<ItemId>, now: number): Belongs {
  if (scope === "live") return isLive;
  const inHome: Belongs = (card) => (card.open && (card.listed || card.news !== null)) || isLive(card) || pinned.has(card.id);
  return scope === "home" ? inHome : (card) => inHome(card) || now - card.updated < 7 * DAY;
}

/** Whether a card would be on the canvas by itself. */
export const belongs = ({ scope, saved }: BoardState, card: Card) => scopeOf(scope, pinsOf(saved), Date.now())(card);

/** Which cards one scope shows, with those that are only there to say where another belongs. */
function pick(state: BoardState, scope: Scope): { readonly ids: ReadonlySet<ItemId>; readonly context: ReadonlySet<ItemId> } {
  const { model, saved, ui, machine } = state;
  const { cards } = model;
  const pinned = pinsOf(saved);
  const fits = scopeOf(scope, pinned, Date.now());
  const isHere = (card: Card) => machine === null || card.machine === machine;
  const isOff = (id: ItemId) => saved.hidden[id] === true && !pinned.has(id);
  const parentOf = ({ parent }: Card) => cards.get(parent ?? "");
  const isUnderHidden = (card: Card) => {
    for (let above: Card | undefined = card; above; above = parentOf(above)) if (isOff(above.id)) return true;
    return false;
  };
  const held = new Set<ItemId>([...ui.leaving.keys(), ui.peek ?? "", saved.tiles[ui.pop ?? ""]?.owner ?? ""]);
  const ids = new Set<ItemId>();
  for (const card of cards.values()) {
    if (isHere(card) && (held.has(card.id) || (fits(card) && (pinned.has(card.id) || !isUnderHidden(card))))) ids.add(card.id);
  }
  const context = new Set<ItemId>();
  for (const id of ids) {
    let card = cards.get(id)!;
    for (let above = parentOf(card); above && !ids.has(above.id); above = parentOf(card)) {
      // A thread that T3 lists by itself does not bring back a parent that is over.
      const isOver = card.listed && !above.open && !isLive(above);
      if (isOver || isOff(above.id) || !isHere(above)) break;
      ids.add(above.id);
      context.add(above.id);
      card = above;
    }
  }
  return { ids, context };
}

/** The list there was, when the new one says the same. */
const same = <T>(next: ReadonlyArray<T>, previous: ReadonlyArray<T>) =>
  next.length === previous.length && next.every((entry, index) => entry === previous[index]) ? previous : next;

/** Cards know whether they are only context and whether their news was read, and machines how many they have. */
function marked(state: BoardState, shown: ReadonlySet<ItemId>, context: ReadonlySet<ItemId>): Pick<Model, "cards" | "machines"> {
  const { model, saved } = state;
  const machines = new Map([...model.machines].map(([id, machine]) => [id, { ...machine, count: 0, running: 0 }]));
  const cards = new Map<ItemId, Card>();
  for (const [id, card] of model.cards) {
    const dim = context.has(id);
    const news = card.news !== null && (saved.seen[id] ?? 0) >= (card.finished ?? Infinity) ? null : card.news;
    cards.set(id, dim === card.dim && news === card.news ? card : { ...card, dim, news });
    const machine = machines.get(card.machine);
    if (!machine) continue;
    if (shown.has(id) && !dim) machine.count += 1;
    if (card.state === "Running" && !card.bare) machine.running += 1;
  }
  return { cards: kept(cards, model.cards), machines: kept<Machine>(machines, model.machines) };
}

function modelOf(state: BoardState, slots: Slots): Model {
  const { model, scope, machine } = state;
  const now = pick(state, scope);
  // Live keeps the places of Home and only takes the rest away, so nothing moves when the scope changes.
  const all = scope === "live" ? new Set([...pick(state, "home").ids, ...now.ids]) : now.ids;
  const { cards, machines } = marked(state, now.ids, now.context);
  slots.learn([...all].map((id) => cards.get(id)!));
  const placed = same([...all].sort((a, b) => slots.rank(a) - slots.rank(b)), model.placed);
  const shown = scope === "live" ? same(placed.filter((id) => now.ids.has(id)), model.shown) : placed;
  const here = [...cards.values()].filter((card) => machine === null || card.machine === machine);
  const shelf = here
    .filter((card) => card.open && card.listed && !now.ids.has(card.id))
    .sort((a, b) => Number(isLive(b)) - Number(isLive(a)) || b.updated - a.updated)
    .slice(0, MOST_ON_SHELF);
  // The parent of a subagent says that it asks, and T3 answers it there.
  const asks = here.filter((card) => card.ask !== null && (card.listed || !cards.has(card.parent ?? "")));
  const idsOf = (list: ReadonlyArray<Card>, previous: ReadonlyArray<ItemId>) => same(list.map(({ id }) => id), previous);
  return {
    machines,
    projects: model.projects,
    cards,
    placed,
    shown,
    shelf: idsOf(shelf, model.shelf),
    asks: idsOf(asks, model.asks),
    news: same(shown.filter((id) => cards.get(id)?.news), model.news),
    running: here.filter((card) => card.state === "Running" && !card.bare).length,
  };
}

/** Cards that are large enough for a chat. */
function chatsOf({ shown, cards }: Model, { boxes }: Layout, previous: ReadonlySet<ItemId>): ReadonlySet<ItemId> {
  const large = shown.filter((id) => {
    const box = boxes.get(id);
    return box !== undefined && box.w >= CHAT.w && box.h >= CHAT.h && cards.get(id)?.bare === false;
  });
  return large.length === previous.size && large.every((id) => previous.has(id)) ? previous : new Set(large);
}

const hasChanged = (next: BoardState, previous: BoardState): boolean =>
  !previous.open ||
  next.fault !== null ||
  next.model !== previous.model ||
  next.scope !== previous.scope ||
  next.machine !== previous.machine ||
  next.ui.leaving !== previous.ui.leaving ||
  next.ui.peek !== previous.ui.peek ||
  next.ui.pop !== previous.ui.pop ||
  MOVES.some((name) => next.saved[name] !== previous.saved[name]);

/** Never throws. On a fault it keeps the layout there was and says why in `fault`. */
export function derive(given: BoardState, previous: BoardState, { slots, hasChats, onFault }: Surroundings): BoardState {
  if (!given.open) return given;
  // A machine that T3 no longer knows cannot be picked any more, so nobody could take it back either.
  const next = given.machine === null || given.model.machines.has(given.machine) ? given : { ...given, machine: null };
  try {
    const changed = hasChanged(next, previous);
    const model = changed ? modelOf(next, slots) : next.model;
    const layout = changed ? arrange({ model, saved: next.saved }, slots) : next.layout;
    const chats = hasChats() ? chatsOf(model, layout, next.chats) : new Set<ItemId>();
    // A crowd starts with no elements, and near.ts makes those in view.
    const crowd = changed && next.near === null && model.shown.filter((id) => layout.boxes.has(id)).length > MOST_ELEMENTS;
    // Or the list would open by itself at the next question.
    const ui = next.ui.asks && model.asks.length === 0 ? { ...next.ui, asks: false } : next.ui;
    return { ...next, model, layout, ui, chats, near: crowd ? new Set() : next.near, fault: null };
  } catch (error) {
    if (previous.fault === null) onFault(error);
    return { ...next, fault: error instanceof Error ? error.message : String(error) };
  }
}
