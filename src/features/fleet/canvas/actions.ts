// What a person can do to the board as a whole.
import { arrange, type Order } from "./arrange";
import { belongs } from "./derive";
import { around, boxAt, CARD, FRAME, near } from "./geometry";
import { createMover, placed } from "./move";
import type { Actions, Canvas, Card, ItemId, Point, SavedBoard, Tile } from "./types";

const NOTICE = { plain: 5_500, action: 9_000 } as const;
const FLASH = 900;
/** How long each way out takes, with the wait before it. The stylesheet plays it. */
const LEAVE = { read: 500, settle: 840, hide: 420 } as const;
/** T3 needs a moment to list a thread as settled. After this long its card comes back. */
const SETTLED_WITHIN = 4_000;
/** A card dropped this close to its project's frame stays at that spot. */
const REACH = 160;
const COLUMN = { away: 96, between: 48, gap: 32, least: 900 } as const;

const without = <T>(table: Readonly<Record<string, T>>, id: string): Readonly<Record<string, T>> => {
  const { [id]: _, ...rest } = table;
  return rest;
};

/** A table with one entry as it was in an older copy. */
const withOld = <T>(table: Readonly<Record<string, T>>, old: Readonly<Record<string, T>>, id: string) =>
  old[id] === undefined ? without(table, id) : { ...table, [id]: old[id] };

/** Everything that says where things are, in both views. */
const placesOf = ({ positions, grouped, frames, collapsed, hubs, groupedHubs }: SavedBoard) => ({ positions, grouped, frames, collapsed, hubs, groupedHubs });

export function createActions(canvas: Canvas, own: Pick<Actions, "open" | "close">, order: Order): Actions {
  const { api, camera, dialog, stage, store } = canvas;
  const mover = createMover(canvas, order);
  let notices = 0;
  let flashing: ReturnType<typeof setTimeout> | undefined;

  const cardOf = (id: ItemId) => store.get().model.cards.get(id);

  const notify: Actions["notify"] = (text, action) => {
    const id = (notices += 1);
    store.ui({ notice: { id, text, ...(action ? { action } : {}) } });
    setTimeout(() => store.get().ui.notice?.id === id && store.ui({ notice: null }), action ? NOTICE.action : NOTICE.plain);
  };

  const flash: Actions["flash"] = (ids) => {
    clearTimeout(flashing);
    store.ui({ flash: new Set(ids) });
    flashing = setTimeout(() => store.ui({ flash: new Set() }), FLASH);
  };

  const back = (id: ItemId) => {
    const leaving = new Map(store.get().ui.leaving);
    if (leaving.delete(id)) store.ui({ leaving });
  };
  /** Plays a card's way out, before the others close the gap. T3 says when a settled one is gone. */
  const leave = (id: ItemId, how: keyof typeof LEAVE) => {
    store.ui({ leaving: new Map(store.get().ui.leaving).set(id, how) });
    if (how !== "settle") setTimeout(back, LEAVE[how], id);
  };

  const readIt = ({ id, finished }: Card, { seen }: SavedBoard) => ({ seen: finished === null ? seen : { ...seen, [id]: finished } });

  const markRead = (id: ItemId) => {
    const state = store.get();
    const card = cardOf(id);
    if (!card?.news) return;
    if (state.ui.peek !== id && !belongs(state, { ...card, news: null })) leave(id, "read");
    store.save((saved) => readIt(card, saved));
  };

  const keepsPanels = (id: ItemId) => Object.values(store.get().saved.tiles).some(({ owner }) => owner === id);

  async function settle(id: ItemId) {
    const card = cardOf(id);
    const command = api.threadCommands?.settle;
    const { saved: before, ui } = store.get();
    // Enter that is held down on the button asks again and again.
    if (!card || !command || ui.leaving.has(id)) return;
    leave(id, "settle");
    store.save((saved) => ({ pins: without(saved.pins, id), ...readIt(card, saved) }));
    const began = Date.now();
    const { environmentId, threadId } = card.ref;
    const result = await api.run(api.store, command, { environmentId, input: { threadId } }, { reportFailure: false }).catch(() => null);
    if (result?._tag !== "Success") {
      back(id);
      store.save(({ pins, seen }) => ({ pins: withOld(pins, before.pins, id), seen: withOld(seen, before.seen, id) }));
      return notify(`T3 Code could not settle “${card.title}”.`);
    }
    while (Date.now() - began < (cardOf(id)?.open ? SETTLED_WITHIN : LEAVE.settle)) await new Promise((resolve) => setTimeout(resolve, 100));
    back(id);
  }

  const hide = (id: ItemId) => {
    if (keepsPanels(id)) notify("Its panels keep this card on the canvas. Remove them to hide it.");
    else leave(id, "hide");
    store.save(({ hidden, pins }) => ({ hidden: { ...hidden, [id]: true }, pins: without(pins, id) }));
  };

  /** Where a card dropped at a point goes in the view by project, and whether that is somewhere else. */
  function placeInProject({ project, id }: Card, at: Point): { readonly change: Partial<SavedBoard>; readonly moved?: true } {
    const { saved, layout } = store.get();
    const grouped = (place: Point, frame: ItemId | null) => ({ grouped: { ...saved.grouped, [id]: { ...boxAt(place, CARD), frame, free: true as const } } });
    if (project === null) return { change: grouped(at, null) };
    const [frame, box] = [layout.frames.get(project), layout.boxes.get(project)];
    // The first card of a frame, in the frame's own first slot.
    if (!frame || !box) {
      const origin = { x: at.x - FRAME.side, y: at.y - FRAME.top, free: true as const };
      return { change: { frames: { ...saved.frames, [project]: origin }, grouped: without(saved.grouped, id) } };
    }
    if (frame.folded) return { change: { collapsed: without(saved.collapsed, project) }, moved: true };
    if (near(box, boxAt(at, CARD), REACH)) return { change: grouped({ x: at.x - frame.origin.x, y: at.y - frame.origin.y }, project) };
    return { change: grouped({ x: FRAME.side, y: box.y + box.h - FRAME.side + 24 - frame.origin.y }, project), moved: true };
  }

  const place: Actions["place"] = (id, at) => {
    const card = cardOf(id);
    if (!card) return;
    const { saved } = store.get();
    const base = { hidden: without(saved.hidden, id), pins: { ...saved.pins, [id]: true as const } };
    if (!at) return store.save(base);
    camera.hold();
    if (!saved.projects) return store.save({ ...base, positions: { ...saved.positions, [id]: { ...boxAt(at, CARD), free: true } } });
    const { change, moved } = placeInProject(card, at);
    store.save({ ...base, ...change });
    const box = moved && stage.boxOf(id);
    if (!box) return;
    camera.reveal(box);
    flash([id]);
  };

  /** The table that holds a place for one thing in the present view. */
  const tableOf = (id: ItemId) => {
    const { model, saved } = store.get();
    if (model.machines.has(id)) return saved.projects ? "groupedHubs" : "hubs";
    if (model.projects.has(id)) return "frames";
    return saved.projects ? "grouped" : "positions";
  };

  const reset = (id: ItemId) => {
    const { saved } = store.get();
    const name = tableOf(id);
    const folded = saved.collapsed[id] ? { collapsed: { ...saved.collapsed, [id]: null } } : {};
    store.save({ [name]: without<unknown>(saved[name], id), ...folded });
  };

  /** Tiles that belong to nothing, in columns to the right of everything else. */
  function linedUp(saved: SavedBoard): SavedBoard["tiles"] {
    const { boxes, frames } = arrange({ model: store.get().model, saved }, order);
    const loose = Object.values(saved.tiles).filter(({ id, owner, frame }) => owner === undefined && !frames.has(frame ?? "") && boxes.has(id));
    const others = new Map(boxes);
    for (const { id } of loose) others.delete(id);
    const rest = around(others.values());
    const start: Point = rest ? { x: rest.x + rest.w + COLUMN.away, y: rest.y } : { x: 0, y: 0 };
    const deep = Math.max(COLUMN.least, rest?.h ?? 0);
    let { x, y } = start;
    let wide = 0;
    const lined = loose.map((tile): readonly [ItemId, Tile] => {
      if (y > start.y && y + tile.h > start.y + deep) [x, y, wide] = [x + wide + COLUMN.between, start.y, 0];
      const at = { x, y };
      y += tile.h + COLUMN.gap;
      wide = Math.max(wide, tile.w);
      return [tile.id, tile.frame === undefined ? { ...tile, ...at } : { ...tile, last: at }];
    });
    return { ...saved.tiles, ...Object.fromEntries(lined) };
  }

  const tidy = () => {
    const before = store.get().saved;
    const cleared = before.projects
      ? { ...before, grouped: {}, frames: {}, groupedHubs: {}, collapsed: Object.fromEntries(Object.keys(before.collapsed).map((id) => [id, null])) }
      : { ...before, positions: {}, hubs: {} };
    store.save({ ...placesOf(cleared), tiles: linedUp(cleared) });
    camera.fit("all");
    /** A note written since then keeps its text, and only goes back to its spot. */
    const undone = (tile: Tile): Tile => {
      const old = before.tiles[tile.id];
      return old ? { ...tile, x: old.x, y: old.y, ...(old.last ? { last: old.last } : {}) } : tile;
    };
    const run = () => {
      store.save(({ tiles }) => ({ ...placesOf(before), tiles: Object.fromEntries(Object.entries(tiles).map(([id, tile]) => [id, undone(tile)])) }));
      camera.fit("all");
    };
    notify("Everything is back in order.", { label: "Undo", run });
  };

  return {
    ...own,
    setScope: (scope) => store.set({ scope }),
    setMachine: (machine) => {
      store.set({ machine });
      camera.look();
    },
    setGrouped: (projects) => {
      store.save({ projects });
      camera.look();
    },
    notify,
    flash,
    markRead,
    leavePeek: () => {
      const state = store.get();
      const card = cardOf(state.ui.peek ?? "");
      if (card && !belongs(state, card)) leave(card.id, "read");
      store.ui({ peek: null });
    },
    pin: (id) => {
      const [card, box] = [cardOf(id), stage.boxOf(id)];
      if (card && box) store.save(placed(store.get(), card, box));
    },
    unpin: (id) => {
      store.save(({ pins, positions, grouped }) => ({ pins: without(pins, id), positions: without(positions, id), grouped: without(grouped, id) }));
      if (keepsPanels(id)) notify("Its panels still keep this card on the canvas in Home.");
    },
    settle: (id) => void settle(id),
    hide,
    place,
    fold: (project, folded) => {
      const box = stage.boxOf(project);
      const bar = box && { x: box.x, y: box.y };
      store.save(({ collapsed }) => ({ collapsed: folded ? { ...collapsed, [project]: bar } : without(collapsed, project) }));
    },
    isPlaced: (id) => Object.hasOwn(store.get().saved[tableOf(id)], id),
    reset,
    tidy,
    select: (selected) => store.ui({ selected }),
    move: (ids, drawings) => mover.move(ids, drawings.size > 0 ? canvas.ink.move(drawings) : null),
    resize: mover.resize,
    retry: () => store.set({}),
    focus: () => dialog.querySelector<HTMLElement>(".fc-board")?.focus({ preventScroll: true }),
  };
}
