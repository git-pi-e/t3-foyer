// Dragging, panning, selecting and pinching. A press becomes one of them once it has moved far enough.
import { boxOf } from "./geometry";
import { layOut } from "./stage";
import { listenOn } from "./store";
import type { Canvas, ItemId, Move, Point } from "./types";

/** A press on something may tremble this much before it becomes a drag, and on the empty board less. */
const REACH = { item: 10, board: 5, pan: 0 } as const;

/** What a drag does. It gets the pointer at most once for each frame. */
interface Drag {
  readonly to: (at: Point) => void;
  readonly drop: () => void;
  readonly cancel: () => void;
}

/** What a press could become. */
interface Chance {
  readonly reach: number;
  readonly begin: () => Drag;
  readonly tap?: () => void;
}

interface Press extends Chance {
  readonly pointer: number;
  readonly start: Point;
  now: Point;
  drag: Drag | null;
}

const NOT_A_GRIP = "button, a, input, textarea, select, label, [contenteditable]";
const NONE: ReadonlySet<string> = new Set();
const at = ({ clientX, clientY }: MouseEvent): Point => ({ x: clientX, y: clientY });
const only = (id: string | null): ReadonlySet<string> => (id === null ? NONE : new Set([id]));
const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

export type Pointer = ReturnType<typeof listenToPointer>;

export function listenToPointer(canvas: Canvas, signal: AbortSignal) {
  const { actions, camera, dialog, ink, stage, store } = canvas;
  const board = () => dialog.querySelector<HTMLElement>(".fc-board");
  const fingers = new Map<number, Point>();
  let press: Press | null = null;
  let frame = 0;
  let space = false;
  let swallows = false;
  /** Gets the click that ends at the sheet over a moving view. */
  let below: Element | null = null;

  /** What a press is for. A view that still runs on has a clear sheet over it, see board.css, and nobody means that. */
  function targetOf({ target, clientX, clientY }: PointerEvent): Element | null {
    if (space || dialog.dataset.moving !== "hand" || target !== board()) return target instanceof Element ? target : null;
    delete dialog.dataset.moving;
    const found = document.elementFromPoint(clientX, clientY);
    below = found === target ? null : found;
    return found;
  }

  const showHand = (held = Boolean(press?.drag)) => {
    const element = board();
    if (space || held) element?.setAttribute("data-pan", held ? "held" : "");
    else element?.removeAttribute("data-pan");
  };

  function pan(start: Point): Drag {
    let last = start;
    showHand(true);
    return {
      to: (now) => {
        camera.pan(now.x - last.x, now.y - last.y);
        last = now;
      },
      drop: showHand,
      cancel: showHand,
    };
  }

  /** The way is measured on the board, so it stays right when the view moves below the pointer. */
  function carry(start: Point, move: Move): Drag {
    const from = camera.toBoard(start);
    return {
      ...move,
      to: (now) => {
        const { x, y } = camera.toBoard(now);
        move.by(x - from.x, y - from.y);
      },
    };
  }

  function select(start: Point, adds: boolean): Drag {
    const from = camera.toBoard(start);
    const [items, drawings] = [store.get().ui.selected, ink.selected()];
    const line = dialog.querySelector<HTMLElement>(".fc-box")!;
    const choose = (nextItems: ReadonlySet<ItemId>, nextDrawings: ReadonlySet<string>) => {
      if (!sameSet(nextItems, store.get().ui.selected)) actions.select(nextItems);
      if (!sameSet(nextDrawings, ink.selected())) ink.select(nextDrawings);
    };
    const drop = () => {
      line.hidden = true;
    };
    return {
      to: (now) => {
        const box = boxOf(from, camera.toBoard(now));
        line.hidden = false;
        const { left, top, width, height } = camera.toScreen(box);
        layOut(line, { x: left, y: top, w: width, h: height });
        choose(new Set([...(adds ? items : NONE), ...stage.within(box)]), new Set([...(adds ? drawings : NONE), ...ink.within(box)]));
      },
      drop,
      cancel: () => {
        drop();
        choose(items, drawings);
      },
    };
  }

  /** Something that is selected takes the whole selection along. Anything else moves alone. */
  function grab(start: Point, item: ItemId | null, drawing: string | null): Drag {
    const { selected } = store.get().ui;
    const isSelected = (item !== null && selected.has(item)) || (drawing !== null && ink.selected().has(drawing));
    if (isSelected) return carry(start, actions.move(selected, ink.selected()));
    actions.select(NONE);
    ink.select(only(drawing));
    return carry(start, actions.move(only(item), only(drawing)));
  }

  const clearBoard = () => {
    const { ui } = store.get();
    if (ui.selected.size > 0 || ui.pop || ui.asks) store.ui({ selected: NONE, pop: null, asks: false });
    if (ink.selected().size > 0) ink.select(NONE);
  };

  /** Null when the press is not for the board. */
  function chanceOf(event: PointerEvent, target: Element): Chance | null {
    const start = at(event);
    if (event.button === 1 || (event.button === 0 && space)) return { reach: REACH.pan, begin: () => pan(start) };
    if (event.button !== 0 || target.closest("[data-own]") || target.closest(NOT_A_GRIP)) return null;
    const item = target.closest<HTMLElement>("[data-item]")?.dataset.item;
    if (item && target.closest("[data-resize]")) return { reach: REACH.board, begin: () => carry(start, actions.resize(item)) };
    if (item && target.closest("[data-grip]")) return { reach: REACH.item, begin: () => grab(start, item, null) };
    // While drawing, the drawings listen for themselves.
    if (store.get().ui.drawing) return null;
    const drawing = ink.at(camera.toBoard(start));
    if (drawing) return { reach: REACH.item, begin: () => grab(start, null, drawing), tap: clearBoard };
    if (event.pointerType === "touch") return { reach: REACH.item, begin: () => pan(start), tap: clearBoard };
    return { reach: REACH.board, begin: () => select(start, event.shiftKey), tap: clearBoard };
  }

  /** Ends a drag and puts everything back. False when there was none. */
  function cancel(): boolean {
    const drag = press?.drag;
    press = null;
    cancelAnimationFrame(frame);
    frame = 0;
    drag?.cancel();
    return Boolean(drag);
  }

  function step() {
    frame = 0;
    press?.drag?.to(press.now);
  }

  function pinch(event: PointerEvent) {
    const measure = ([a, b]: ReadonlyArray<Point>) => ({ x: (a!.x + b!.x) / 2, y: (a!.y + b!.y) / 2, far: Math.hypot(a!.x - b!.x, a!.y - b!.y) });
    const old = measure([...fingers.values()]);
    fingers.set(event.pointerId, at(event));
    const now = measure([...fingers.values()]);
    camera.pan(now.x - old.x, now.y - old.y);
    if (old.far > 0 && now.far > 0) camera.zoom(now.far / old.far, now);
  }

  function begin(started: Press) {
    board()?.setPointerCapture(started.pointer);
    started.drag = started.begin();
  }

  function down(event: PointerEvent) {
    below = null;
    if (store.get().ui.peek !== null) return;
    const target = targetOf(event);
    if (!target?.closest(".fc-board")) return;
    if (event.pointerType === "touch") {
      // Nobody hears a finger leave when what it touched is gone by then.
      if (event.isPrimary) fingers.clear();
      fingers.set(event.pointerId, at(event));
      if (fingers.size === 2) {
        cancel();
        event.stopPropagation();
      }
      if (fingers.size > 1) return;
    }
    const chance = chanceOf(event, target);
    if (!chance) return;
    cancel();
    press = { ...chance, pointer: event.pointerId, start: at(event), now: at(event), drag: null };
    if (chance.reach > 0) return;
    // The middle button would start the browser's own scrolling, and the drawings would take the press as well.
    event.preventDefault();
    event.stopPropagation();
    begin(press);
  }

  function moveOn(event: PointerEvent) {
    if (fingers.has(event.pointerId) && fingers.size === 2) return pinch(event);
    if (!press || event.pointerId !== press.pointer) return;
    // The release happened where nobody could hear it.
    if (event.buttons === 0) return up(event);
    press.now = at(event);
    if (!press.drag) {
      if (Math.hypot(press.now.x - press.start.x, press.now.y - press.start.y) < press.reach) return;
      begin(press);
    }
    frame ||= requestAnimationFrame(step);
  }

  function up(event: PointerEvent) {
    fingers.delete(event.pointerId);
    if (!press || event.pointerId !== press.pointer) return;
    if (frame) step();
    const { drag, tap } = press;
    press = null;
    if (drag) {
      // A drag never ends in a click. The browser sends one right after this event, or none after a touch.
      swallows = true;
      setTimeout(() => (swallows = false));
      drag.drop();
    } else if (event.type === "pointerup") tap?.();
  }

  function click(event: MouseEvent) {
    const meant = event.target === board() ? below : null;
    if (!swallows && !meant) return;
    event.stopPropagation();
    event.preventDefault();
    below = null;
    if (!swallows) meant?.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: event.clientX, clientY: event.clientY }));
  }

  const on = listenOn(dialog, signal);
  on("pointerdown", down);
  on("pointermove", moveOn);
  on("pointerup", up);
  on("pointercancel", ({ pointerId }) => {
    fingers.delete(pointerId);
    if (press?.pointer === pointerId) cancel();
  });
  on("click", click);
  window.addEventListener("blur", cancel, { signal });

  return {
    cancel,
    /** While Space is held every drag moves the view. */
    holdSpace: (held: boolean) => {
      if (space === held) return;
      space = held;
      showHand();
    },
  };
}
