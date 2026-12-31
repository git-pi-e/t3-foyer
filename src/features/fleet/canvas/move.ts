// Moving and sizing things by hand. Each frame lays out a copy of the board, so the person sees what a release will save.
import { arrange, type Order } from "./arrange";
import { CARD, CHAT, clamp, LEAST_CARD, LEAST_TILE, moved } from "./geometry";
import type { BoardState, Box, Canvas, Card, ItemId, Layout, Move, SavedBoard, Size, Tile } from "./types";

type Change = (dx: number, dy: number) => Partial<SavedBoard>;

const MOST_TILE = 1_600;

/** A copy of a table with some entries moved. */
const shifted = <T extends { readonly x: number; readonly y: number } | null>(table: Readonly<Record<string, T>>, moves: (id: string) => boolean, dx: number, dy: number) =>
  Object.fromEntries(Object.entries(table).map(([id, at]) => [id, at !== null && moves(id) ? moved(at, dx, dy) : at])) as Record<string, T>;

/** The frame that a card's place counts from. A subagent is in the frame of its topmost parent. */
function frameOf({ model, layout }: BoardState, card: Card) {
  let top = card;
  for (let above = model.cards.get(card.parent ?? ""); above?.machine === card.machine && layout.boxes.has(above.id); above = model.cards.get(top.parent ?? "")) top = above;
  return layout.frames.get(top.project ?? "");
}

/** A card at a place in the present view. That also pins it. */
export function placed(state: BoardState, card: Card, box: Box): Partial<SavedBoard> {
  const { pins, positions, grouped, frames, projects } = state.saved;
  const { id } = card;
  const pinned = { ...pins, [id]: true as const };
  if (!projects) return { pins: pinned, positions: { ...positions, [id]: { ...positions[id], ...box } } };
  const frame = frameOf(state, card);
  const at = frame ? moved(box, -frame.origin.x, -frame.origin.y) : box;
  return {
    pins: pinned,
    grouped: { ...grouped, [id]: { ...grouped[id], ...at, frame: frame?.id ?? null } },
    // The frame stays where it is from now on, or the card would slip away under the pointer.
    ...(frame ? { frames: { ...frames, [frame.id]: frames[frame.id] ?? frame.origin } } : {}),
  };
}

/** A machine takes everything on it along, also what was placed by hand. */
function movedMachine({ saved, layout }: BoardState, id: string, dx: number, dy: number): Partial<SavedBoard> {
  const hub = layout.boxes.get(id)!;
  const at = { x: hub.x + dx, y: hub.y + dy };
  const prefix = `${JSON.stringify([id]).slice(0, -1)},`;
  const isIts = (key: string) => key.startsWith(prefix);
  if (!saved.projects) return { hubs: { ...saved.hubs, [id]: at }, positions: shifted(saved.positions, isIts, dx, dy) };
  return {
    groupedHubs: { ...saved.groupedHubs, [id]: at },
    // A card inside a frame moves with the frame.
    grouped: shifted(saved.grouped, (key) => isIts(key) && saved.grouped[key]!.frame === null, dx, dy),
    frames: shifted(saved.frames, isIts, dx, dy),
    collapsed: shifted(saved.collapsed, isIts, dx, dy),
  };
}

function movedFrame({ saved, layout }: BoardState, id: ItemId, dx: number, dy: number): Partial<SavedBoard> {
  const { origin, folded } = layout.frames.get(id)!;
  const { x, y } = layout.boxes.get(id)!;
  const frames = { ...saved.frames, [id]: { ...saved.frames[id], x: origin.x + dx, y: origin.y + dy } };
  return { frames, ...(folded ? { collapsed: { ...saved.collapsed, [id]: { x: x + dx, y: y + dy } } } : {}) };
}

function movedTile({ layout }: BoardState, tile: Tile, dx: number, dy: number): Tile {
  const isLoose = tile.owner === undefined && tile.frame === undefined;
  const isHome = isLoose || layout.boxes.has(tile.owner ?? "") || layout.frames.has(tile.frame ?? "");
  // Without its card or frame a tile lies where it was last.
  return isHome || !tile.last ? moved(tile, dx, dy) : { ...tile, last: moved(tile.last, dx, dy) };
}

function movedItems(state: BoardState, ids: ReadonlySet<ItemId>, dx: number, dy: number): Partial<SavedBoard> {
  const { model, layout } = state;
  let saved = state.saved;
  for (const id of ids) {
    const [box, card, tile] = [layout.boxes.get(id), model.cards.get(id), saved.tiles[id]];
    if (!box) continue;
    const now = { ...state, saved };
    if (card) saved = { ...saved, ...placed(now, card, moved(box, dx, dy)) };
    else if (layout.frames.has(id)) saved = { ...saved, ...movedFrame(now, id, dx, dy) };
    else if (model.machines.has(id)) saved = { ...saved, ...movedMachine(now, id, dx, dy) };
    // A tile whose card moves as well comes along by itself.
    else if (tile && !ids.has(tile.owner ?? "")) saved = { ...saved, tiles: { ...saved.tiles, [id]: movedTile(state, tile, dx, dy) } };
  }
  return saved;
}

/** Two sizes hold a card: the usual one and the smallest with a readable chat. The switch is halfway. */
function cardSize({ w, h }: Size, canChat: boolean): Size {
  if (!canChat) return { w: Math.max(LEAST_CARD.w, w), h: Math.max(LEAST_CARD.h, h) };
  const way = (w - CARD.w) / (CHAT.w - CARD.w) + (h - CARD.h) / (CHAT.h - CARD.h);
  return way < 1 ? CARD : { w: Math.max(CHAT.w, w), h: Math.max(CHAT.h, h) };
}

/** Keeps where each tile lies now, for the day when its card or frame is gone. */
function withLast(tiles: SavedBoard["tiles"], { boxes }: Layout): SavedBoard["tiles"] {
  const changed = Object.values(tiles).flatMap((tile) => {
    const box = tile.owner === undefined && tile.frame === undefined ? undefined : boxes.get(tile.id);
    return box && (box.x !== tile.last?.x || box.y !== tile.last?.y) ? [[tile.id, { ...tile, last: { x: box.x, y: box.y } }] as const] : [];
  });
  return changed.length === 0 ? tiles : { ...tiles, ...Object.fromEntries(changed) };
}

export function createMover({ api, camera, stage, store }: Canvas, order: Order) {
  function run(held: ReadonlySet<ItemId>, change: Change, drawings: Move | null): Move {
    let latest: { readonly saved: Partial<SavedBoard>; readonly layout: Layout } | null = null;
    const end = () => stage.show(store.get().layout);
    return {
      by: (dx, dy) => {
        const { model, saved } = store.get();
        const part = change(dx, dy);
        const layout = arrange({ model, saved: { ...saved, ...part } }, order);
        latest = { saved: part, layout };
        stage.show(layout, "preview", held);
        drawings?.by(dx, dy);
      },
      drop: () => {
        if (latest) {
          const { saved, layout } = latest;
          camera.hold();
          store.save({ ...saved, tiles: withLast(saved.tiles ?? store.get().saved.tiles, layout) });
        }
        end();
        drawings?.drop();
      },
      cancel: () => {
        end();
        drawings?.cancel();
      },
    };
  }

  return {
    move: (ids: ReadonlySet<ItemId>, drawings: Move | null) => run(ids, (dx, dy) => movedItems(store.get(), ids, dx, dy), drawings),
    resize: (id: ItemId): Move =>
      run(new Set([id]), (dx, dy) => {
        const state = store.get();
        const [box, card, tile] = [state.layout.boxes.get(id), state.model.cards.get(id), state.saved.tiles[id]];
        if (!box) return {};
        const [w, h] = [box.w + dx, box.h + dy];
        if (card) return placed(state, card, { ...box, ...cardSize({ w, h }, !card.bare && api.mountChat !== undefined) });
        if (!tile) return {};
        const size = { w: clamp(w, LEAST_TILE.w, MOST_TILE), h: clamp(h, LEAST_TILE.h, MOST_TILE) };
        return { tiles: { ...state.saved.tiles, [id]: { ...tile, ...size } } };
      }, null),
  };
}
