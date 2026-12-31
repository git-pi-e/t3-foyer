// The arrangement by project: a frame around the threads of each, in rows below their machine.
import { clear, groundOf, packer, put, ROW, slotsIn, type Families, type Ground } from "./families";
import { around, boxAt, CARD, FRAME, HUB, moved } from "./geometry";
import { aisle } from "./routes";
import type { Box, Card, Frame, ItemId, Point, SavedBoard, Size, Tile } from "./types";

const PITCH = CARD.w + ROW;
const GAP = 32;
const BETWEEN_MACHINES = 96;
const BELOW_MACHINE = 64;
/** A row of frames is about this long before the next one begins. */
const LINE = 1_100;

/** One project, measured from its own origin. */
interface Group {
  readonly id: ItemId;
  readonly ground: Ground;
  readonly count: number;
  /** The drawn frame, which wraps whatever its cards and tiles cover. */
  readonly box: Box;
  /** The room it takes in its row, as if nothing in it was ever moved. */
  readonly slot: Size;
}

type Packer = ReturnType<typeof packer>;

function groupOf(id: ItemId, cards: ReadonlyArray<Card>, saved: SavedBoard, { reserve, pack }: Packer): Group {
  const { side, top, least } = FRAME;
  const ground = groundOf(({ id: card }) => (saved.grouped[card]?.frame === id ? saved.grouped[card] : undefined));
  const slots = slotsIn(ground, cards);
  const columns = slots <= 2 ? slots : Math.max(2, Math.round(Math.sqrt(slots / 1.3)));
  reserve(ground, cards);
  const height = pack(ground, cards, columns, PITCH, { x: side, y: top });
  const tiles = Object.values(saved.tiles).filter((tile: Tile) => tile.frame === id);
  const inside = around([...ground.boxes.values(), ...tiles])!;
  return {
    id,
    ground,
    count: cards.filter(({ dim }) => !dim).length,
    box: { x: inside.x - side, y: inside.y - top, w: Math.max(least, inside.w + 2 * side), h: inside.h + top + side },
    slot: { w: Math.max(least, columns * PITCH - ROW + 2 * side), h: top + height + side },
  };
}

/** Hands out slots in rows, and begins a new row when one is full. */
function rows() {
  let [x, y, height, width] = [0, 0, 0, HUB.w];
  return {
    take({ w, h }: Size): Point {
      if (x > 0 && x + w > LINE) [x, y, height] = [0, y + height + GAP, 0];
      const slot = { x, y };
      width = Math.max(width, x + w);
      x += w + GAP;
      height = Math.max(height, h);
      return slot;
    },
    width: () => width,
  };
}

export function arrangeGrouped(saved: SavedBoard, machines: ReadonlyArray<string>, families: Families) {
  const packing = packer(families);
  const ground = groundOf(({ id }) => (saved.grouped[id]?.frame === null ? saved.grouped[id] : undefined));
  const frames = new Map<ItemId, Frame>();
  const ways = new Map<ItemId, ReturnType<typeof aisle>>();
  /** What has no place of its own. It looks for one after all the rest is there. */
  const waiting: Array<() => void> = [];

  const show = ({ id, count, ground: inside }: Group, origin: Point, folded: boolean, box: Box) => {
    put(ground, id, box);
    frames.set(id, { id, origin, folded, count });
    if (folded) return;
    for (const [card, inner] of inside.boxes) ground.boxes.set(card, moved(inner, origin.x, origin.y));
    for (const card of inside.byHand) ground.byHand.add(card);
  };

  const placeGroup = (group: Group, slot: Point) => {
    const { id, box: inside } = group;
    const folded = Object.hasOwn(saved.collapsed, id);
    const origin: Point = saved.frames[id] ?? slot;
    const bar = folded ? saved.collapsed[id] : null;
    const size = folded ? { w: FRAME.least, h: FRAME.folded } : inside;
    const box = boxAt(bar ?? { x: origin.x + inside.x, y: origin.y + inside.y }, size);
    if (saved.frames[id] || bar) return show(group, origin, folded, box);
    waiting.push(() => {
      const place = clear(ground, box);
      show(group, moved(origin, 0, place.y - box.y), folded, place);
    });
  };

  const placeLoose = (card: Card, slot: Point) => {
    if (ground.own(card)) packing.place(ground, card, slot);
    else waiting.push(() => packing.place(ground, card, slot));
  };

  let left = 0;
  for (const machine of machines) {
    const cards = families.roots.get(machine)!;
    const loose = cards.filter(({ project }) => project === null);
    const line = rows();
    const groups = [...Map.groupBy(cards.filter(({ project }) => project !== null), ({ project }) => project!)].map(([id, members]) => {
      const group = groupOf(id, members, saved, packing);
      const height = Object.hasOwn(saved.collapsed, id) ? FRAME.folded : group.slot.h;
      return { group, slot: saved.frames[id]?.free ? { x: 0, y: 0 } : line.take({ w: group.slot.w, h: height }) };
    });
    const singles = loose.map((card) => ({
      card,
      slot: ground.own(card)?.free ? { x: 0, y: 0 } : line.take({ w: CARD.w, h: packing.heightOf(ground, card) }),
    }));
    const middle = left + (line.width() - HUB.w) / 2;
    const hub = saved.groupedHubs[machine] ?? { x: middle, y: 0 };
    const [dx, dy] = [left + hub.x - middle, hub.y + HUB.h + BELOW_MACHINE];
    put(ground, machine, boxAt(hub, HUB));
    packing.reserve(ground, loose);
    const lane = aisle(dx);
    for (const { group, slot } of groups) {
      if (slot.y > 0 && !saved.frames[group.id]) ways.set(group.id, lane);
      placeGroup(group, moved(slot, dx, dy));
    }
    for (const { card, slot } of singles) {
      if (slot.y > 0 && !ground.own(card)) ways.set(card.id, lane);
      placeLoose(card, moved(slot, dx, dy));
    }
    left += line.width() + BETWEEN_MACHINES;
  }
  for (const settle of waiting) settle();
  return { ground, frames, ways };
}
