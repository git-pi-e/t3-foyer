// Gives everything on the board its place. Pure, and called for every frame of a drag.
// What a person placed stays exactly there. The rest has slots of its own and moves down when something is in its way.
import { familiesOf, groundOf, packer, put, slotsIn, type Families, type Ground } from "./families";
import { around, boxAt, CARD, HUB } from "./geometry";
import { arrangeGrouped } from "./grouped";
import { isLive } from "./model";
import { branch, curve, trunk } from "./routes";
import type { BoardState, Box, Frame, Hue, ItemId, Layout, Link, Model, SavedBoard, Tile } from "./types";

/** The order in which things first appeared in this visit, so that a change of state never moves a card. */
export interface Order {
  readonly rank: (id: ItemId) => number;
}

const PITCH = 360;
const BETWEEN_MACHINES = 72;

interface Arranged {
  readonly ground: Ground;
  readonly frames: ReadonlyMap<ItemId, Frame>;
  /** How the line from a machine gets to a card or frame that is in its slot. Everything else has a plain curve. */
  readonly ways: ReadonlyMap<ItemId, typeof curve>;
}

/** Machines side by side, each with its threads in columns below. */
function arrangePlain(saved: SavedBoard, machines: ReadonlyArray<string>, families: Families): Arranged {
  const ground = groundOf(({ id }) => saved.positions[id]);
  const { reserve, pack } = packer(families);
  const ways = new Map<ItemId, typeof curve>();
  const packs: Array<() => void> = [];
  let left = 0;
  for (const machine of machines) {
    const cards = families.roots.get(machine)!;
    const count = slotsIn(ground, cards);
    const inRow = count <= (machines.length === 1 ? 3 : 1);
    const columns = inRow ? count : count <= 3 ? 1 : Math.max(2, Math.round(Math.sqrt(count / 1.65)));
    const width = Math.max(HUB.w, (columns - 1) * PITCH + CARD.w);
    const middle = left + (width - HUB.w) / 2;
    const hub = saved.hubs[machine] ?? { x: middle, y: 0 };
    const corner = { x: left + hub.x - middle, y: hub.y + HUB.h + (inRow && machines.length === 1 ? 82 : 52) };
    put(ground, machine, boxAt(hub, HUB));
    reserve(ground, cards);
    if (!inRow) for (const card of cards) if (!ground.own(card)) ways.set(card.id, trunk);
    packs.push(() => pack(ground, cards, columns, PITCH, corner));
    left += width + BETWEEN_MACHINES;
  }
  // Every machine and every chosen place is known before the first card looks for room.
  for (const go of packs) go();
  return { ground, frames: new Map(), ways };
}

/** Most links of a large board are never drawn, so a path is only worked out when somebody asks for it. */
const linkOf = (from: ItemId, to: ItemId, hue: Hue, live: boolean, far: boolean, path: () => string): Link => ({
  id: `${from}>${to}`,
  from,
  to,
  hue,
  live,
  far,
  get path() {
    return path();
  },
});

function linksOf({ model, saved }: Input, { ground, frames, ways }: Arranged): Link[] {
  const { boxes, byHand } = ground;
  const links: Link[] = [];
  const add = (from: ItemId, to: ItemId, hue: Hue, live: boolean, path = curve, far = false) => {
    const [a, b] = [boxes.get(from), boxes.get(to)];
    if (a && b) links.push(linkOf(from, to, hue, live, far, () => path(a, b)));
  };
  const hueOf = (machine: string, project: ItemId | null) =>
    (saved.projects && project ? model.projects.get(project)?.hue : undefined) ?? model.machines.get(machine)?.hue ?? 1;
  const live = new Set<ItemId>();
  for (const id of model.placed) {
    const card = model.cards.get(id);
    if (card && isLive(card) && card.project) live.add(card.project);
    if (!card || !boxes.has(id)) continue;
    const parent = boxes.has(card.parent ?? "") ? model.cards.get(card.parent!) : undefined;
    const far = parent !== undefined && parent.machine !== card.machine;
    if ((!parent || far) && !frames.has(card.project ?? "")) add(card.machine, id, hueOf(card.machine, null), isLive(card), ways.get(id));
    if (parent) add(parent.id, id, hueOf(parent.machine, parent.project), isLive(card), far || byHand.has(id) ? curve : branch, far);
  }
  for (const id of frames.keys()) {
    const machine = model.projects.get(id)?.machine;
    if (machine) add(machine, id, hueOf(machine, null), live.has(id), ways.get(id));
  }
  return links;
}

/** Where a tile lies, or null while it has no place to be seen. */
function tileBox(tile: Tile, { model, saved }: Input, { ground, frames }: Arranged): Box | null {
  const { x, y, w, h, last } = tile;
  const at = (from: { readonly x: number; readonly y: number }) => ({ x: from.x + x, y: from.y + y, w, h });
  if (tile.owner !== undefined) {
    if (!tile.floating) return null;
    const card = ground.boxes.get(tile.owner);
    if (card) return at(card);
    // The thread is gone for good, and not only off the canvas. A change of its files has nothing to show any more.
    const orphan = model.cards.size > 0 && !model.cards.has(tile.owner) && tile.type !== "git";
    return orphan && last ? { ...last, w, h } : null;
  }
  if (tile.frame === undefined) return { x, y, w, h };
  const frame = saved.projects ? frames.get(tile.frame) : undefined;
  if (frame) return frame.folded ? null : at(frame.origin);
  return last ? { ...last, w, h } : null;
}

function addTiles(input: Input, arranged: Arranged, links: Link[]) {
  const { boxes } = arranged.ground;
  const { model, saved } = input;
  for (const tile of Object.values(saved.tiles)) {
    const box = tileBox(tile, input, arranged);
    if (!box) continue;
    boxes.set(tile.id, box);
    const [owner, card] = [model.cards.get(tile.owner ?? ""), boxes.get(tile.owner ?? "")];
    if (owner && card) {
      const hue = model.machines.get(owner.machine)?.hue ?? 1;
      links.push(linkOf(owner.id, tile.id, hue, true, false, () => curve(card, box)));
    }
  }
}

/** Takes away what Live leaves out. The rest stays where it is in Home. */
function withoutHidden({ placed, shown, cards, projects }: Model, saved: SavedBoard, boxes: Map<ItemId, Box>, frames: Map<ItemId, Frame>) {
  const stays = new Set(shown);
  for (const id of shown) {
    const card = cards.get(id);
    if (card?.project) stays.add(card.project);
    if (card) stays.add(card.machine);
  }
  for (const id of placed) {
    const card = cards.get(id);
    if (!stays.has(id)) boxes.delete(id);
    if (card && !stays.has(card.machine)) boxes.delete(card.machine);
  }
  for (const id of frames.keys()) {
    if (projects.has(id) && stays.has(id)) continue;
    boxes.delete(id);
    frames.delete(id);
  }
  for (const { id, owner } of Object.values(saved.tiles)) if (owner !== undefined && cards.has(owner) && !stays.has(owner)) boxes.delete(id);
}

type Input = Pick<BoardState, "model" | "saved">;

export function arrange(input: Input, order: Order): Layout {
  const { model, saved } = input;
  const families = familiesOf(model);
  const machines = [...families.roots.keys()].sort((a, b) => order.rank(a) - order.rank(b));
  const arranged: Arranged = saved.projects ? arrangeGrouped(saved, machines, families) : arrangePlain(saved, machines, families);
  const { boxes } = arranged.ground;
  const links = linksOf(input, arranged);
  addTiles(input, arranged, links);
  const frames = new Map(arranged.frames);
  if (model.shown === model.placed) return { boxes, frames, links, bounds: around(boxes.values()) };
  withoutHidden(model, saved, boxes, frames);
  return { boxes, frames, links: links.filter(({ from, to }) => boxes.has(from) && boxes.has(to)), bounds: around(boxes.values()) };
}
