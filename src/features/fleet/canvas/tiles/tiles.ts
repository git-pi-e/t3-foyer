// Opens, pins, grows and closes tiles. Everything it knows is in the store.
import { boxAt, clamp, LEAST_TILE } from "../geometry";
import { isEmptyNote } from "../saved";
import type { BoardState, Box, Canvas, ItemId, NewTile, Point, ShellTile, Size, Tile, Tiles, TileType } from "../types";
import { TILE_KINDS } from "./registry";
import { tell } from "./shell";

/** How large a new tile is, in board units. */
const SIZES: Readonly<Record<NewTile["type"], Size>> = { note: { w: 300, h: 232 }, preview: { w: 510, h: 370 }, shell: { w: 580, h: 360 } };
/** Between a card and a tile that starts beside it. */
const GAP = 34;
/** The most a pinned panel takes each way. */
const MOST = 1_600;
/** What a new tile stays clear of at the window's edges, in pixels. */
const ROOM = { side: 24, top: 80, bottom: 84 };

/** A panel that is only open beside its card, not on the board. */
export const isLoose = ({ owner, floating }: Tile) => owner !== undefined && floating !== true;

const without = <T,>(table: Readonly<Record<string, T>>, id: string): Readonly<Record<string, T>> =>
  Object.fromEntries(Object.entries(table).filter(([key]) => key !== id));

const panelOf = ({ saved }: BoardState, owner: ItemId, type: TileType) =>
  Object.values(saved.tiles).find((tile) => tile.type === type && tile.owner === owner);

const elementOf = ({ dialog }: Canvas, id: ItemId) => dialog.querySelector<HTMLElement>(`.tile[data-item="${CSS.escape(id)}"]`);

/** Its first field takes the keyboard, or the tile itself. A terminal takes it over once it has loaded. */
function focusTile(canvas: Canvas, id: ItemId) {
  // React puts a new tile into the page after this event.
  requestAnimationFrame(() => {
    const tile = elementOf(canvas, id);
    const field = tile?.querySelector<HTMLElement>(".body :is(textarea, input:not([type=checkbox]))");
    (field ?? tile)?.focus({ preventScroll: true });
  });
}

/** Moves a box by as little as it takes to have all of it in view. */
function intoView({ camera }: Canvas, box: Box): Box {
  const { w, h } = camera.size();
  const least = camera.toBoard({ x: ROOM.side, y: ROOM.top });
  const most = camera.toBoard({ x: w - ROOM.side, y: h - ROOM.bottom });
  return {
    ...box,
    x: clamp(box.x, least.x, Math.max(least.x, most.x - box.w)),
    y: clamp(box.y, least.y, Math.max(least.y, most.y - box.h)),
  };
}

/** Takes away a panel that was closed. A card's note stays once something is in it. */
export function forgetPanel({ store }: Canvas, id: ItemId) {
  const tile = store.get().saved.tiles[id];
  if (!tile || !isLoose(tile) || (tile.type === "note" && !isEmptyNote(tile))) return;
  store.save(({ tiles }) => ({ tiles: without(tiles, id) }));
}

function contentOf(tile: NewTile | { readonly type: TileType }) {
  if (tile.type === "note") return { ...tile, text: "", tasks: [], photos: [] };
  if (tile.type === "shell") return { ...tile, threadId: `fleet-shell-${crypto.randomUUID()}`, terminalId: "fleet" };
  return tile;
}

/** Ends the shell itself. Without this it would run on with nobody to see it. */
async function stopShell({ api, actions }: Canvas, { env, threadId, terminalId, label }: ShellTile) {
  const isStopped = await tell(api, env, api.terminal?.close, { threadId, terminalId, deleteHistory: true });
  if (!isStopped) actions.notify(`The shell of “${label}” could not be stopped and may still run.`);
}

export function createTiles(canvas: Canvas): Tiles {
  const { store, camera, stage } = canvas;

  const put = (tile: Tile) => store.save(({ tiles }) => ({ tiles: { ...tiles, [tile.id]: tile } }));

  const show = (id: ItemId) => {
    const box = stage.boxOf(id);
    if (box) camera.reveal(box);
    canvas.actions.flash([id]);
  };

  /** Puts a tile on the board. Its place counts from the corner of its card or the origin of its frame. */
  const place = (tile: Omit<Tile, keyof Box | "last">, { x, y, w, h }: Box) => {
    const { owner, frame } = tile;
    const corner: Point = (owner ? stage.boxOf(owner) : store.get().layout.frames.get(frame ?? "")?.origin) ?? { x: 0, y: 0 };
    // Or the view fits itself around the tile and takes it away from the pointer.
    camera.hold();
    put({ ...tile, x: x - corner.x, y: y - corner.y, w, h, last: { x, y } } as Tile);
  };

  /** A card that is neither pinned nor tied to a tile goes back to its automatic place. */
  const release = (owner: ItemId) => {
    const { pins, tiles, positions, grouped } = store.get().saved;
    if (pins[owner] || Object.values(tiles).some((tile) => tile.owner === owner)) return;
    if (positions[owner] || grouped[owner]) store.save({ positions: without(positions, owner), grouped: without(grouped, owner) });
  };

  const add: Tiles["add"] = (tile, { at, owner, frame }) => {
    if (frame && store.get().layout.frames.get(frame)?.folded) canvas.actions.fold(frame, false);
    const id = crypto.randomUUID();
    const size = SIZES[tile.type];
    const card = owner ? stage.boxOf(owner) : null;
    const { w, h } = camera.size();
    const box = card
      ? boxAt({ x: card.x + card.w + GAP, y: card.y }, size)
      : intoView(canvas, boxAt(at ?? camera.toBoard({ x: w / 2, y: h / 2 }), size));
    place({ ...contentOf(tile), id, ...(owner ? { owner, floating: true } : {}), ...(frame ? { frame } : {}) }, box);
    if (card) show(id);
    focusTile(canvas, id);
    return id;
  };

  return {
    add,
    toggle: (card, type) => {
      if (type === "shell") {
        const { id: owner, machine, machineName, projectName, folder } = card;
        return void add({ type, env: machine, cwd: folder ?? "/", label: `${projectName || folder} on ${machineName}` }, { owner });
      }
      const state = store.get();
      const known = panelOf(state, card.id, type);
      if (known && !isLoose(known)) return show(known.id);
      if (known && state.ui.pop === known.id) return store.ui({ pop: null, big: null });
      const id = known?.id ?? crypto.randomUUID();
      if (!known) put({ ...contentOf({ type }), id, owner: card.id, x: 0, y: 0, ...TILE_KINDS[type].pop } as Tile);
      store.ui({ pop: id, big: null, menu: null });
      focusTile(canvas, id);
    },
    isOpen: (state, card, type) => {
      const tile = panelOf(state, card, type);
      return tile !== undefined && (!isLoose(tile) || state.ui.pop === tile.id);
    },
    pin: (id) => {
      const tile = store.get().saved.tiles[id];
      const screen = elementOf(canvas, id)?.getBoundingClientRect();
      if (!tile || !screen) return;
      const { z } = camera.view();
      const size = { w: clamp(screen.width / z, LEAST_TILE.w, MOST), h: clamp(screen.height / z, LEAST_TILE.h, MOST) };
      place({ ...tile, floating: true }, boxAt(camera.toBoard({ x: screen.left, y: screen.top }), size));
      store.ui({ pop: null, big: null });
    },
    grow: (id) => {
      const shown = id ?? store.get().ui.big;
      store.ui({ big: id });
      if (shown) focusTile(canvas, shown);
    },
    close: (id) => {
      const { saved, ui } = store.get();
      const tile = saved.tiles[id];
      if (ui.big === id || ui.pop === id) store.ui({ big: null, pop: ui.pop === id ? null : ui.pop });
      if (!tile || isLoose(tile)) return;
      if (tile.type === "note" && tile.owner !== undefined && !isEmptyNote(tile)) {
        const { floating: _floating, ...note } = tile;
        return put(note);
      }
      if (tile.type === "shell") void stopShell(canvas, tile);
      store.save(({ tiles }) => ({ tiles: without(tiles, id) }));
      if (tile.owner) release(tile.owner);
    },
    change: (id, change, when) =>
      store.save(({ tiles }) => (tiles[id] ? { tiles: { ...tiles, [id]: { ...tiles[id], ...change } as Tile } } : {}), when),
  };
}
