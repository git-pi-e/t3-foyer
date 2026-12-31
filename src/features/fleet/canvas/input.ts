// Keys, focus, the right mouse button and dropped files. The parts mark their elements, and pointer.ts, wheel.ts and this file read the marks.
import { middleOf, ZOOM } from "./geometry";
import { listenToPointer, type Pointer } from "./pointer";
import { listenOn } from "./store";
import type { Canvas, ItemId, Point } from "./types";
import { listenToWheel } from "./wheel";

/*
 * data-item="<id>" with data-kind="card|machine|project|tile" is on the element that has the box.
 * data-grip is on what drags it: the whole card or machine, or the bar of a frame or tile.
 * data-resize is on its corner.
 * data-own is on content that keeps its own pointer, wheel and menu: a chat, a tile's body, a sheet, the header, a menu.
 * Buttons, links and fields never start a drag, and a drag never ends in a click.
 */

const FIELD = "input, textarea, select, [contenteditable]";
/** Content that gets every key, Escape as well. */
const ALL_KEYS = ".shell-view, [data-keys]";
/** Content that the arrow keys scroll. */
const SCROLLS = ".fc-sheet, .attention, .body";
const ARROWS: Readonly<Record<string, Point>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

const elementOf = ({ target }: Event) => (target instanceof Element ? target : null);

/** Closes the one thing that is in front, and at last the canvas. */
function stepBack({ actions, ink, menus, store }: Canvas, pointer: Pointer) {
  const { ui } = store.get();
  if (ui.menu) menus.close();
  else if (pointer.cancel()) return;
  else if (ui.big) store.ui({ big: null });
  else if (ui.pop) store.ui({ pop: null });
  else if (ui.asks) store.ui({ asks: false });
  else if (ui.sheet) store.ui({ sheet: null });
  else if (ui.drawing) ink.escape();
  else if (ui.selected.size > 0 || ink.selected().size > 0) {
    actions.select(new Set());
    ink.select(new Set());
  } else actions.close();
}

/** The nearest card in one direction. A step to the side costs more than the way ahead. */
function neighbour({ store }: Canvas, from: ItemId | undefined, way: Point): ItemId | undefined {
  const { model, layout } = store.get();
  const start = layout.boxes.get(from ?? "");
  if (!start) return model.shown[0];
  const here = middleOf(start);
  let [best, least]: [ItemId | undefined, number] = [undefined, Infinity];
  for (const id of model.shown) {
    const box = layout.boxes.get(id);
    if (!box || id === from) continue;
    const { x, y } = middleOf(box);
    const ahead = (x - here.x) * way.x + (y - here.y) * way.y;
    const aside = Math.abs((x - here.x) * way.y) + Math.abs((y - here.y) * way.x);
    const cost = ahead + aside * 2;
    if (ahead > 1 && cost < least) [best, least] = [id, cost];
  }
  return best;
}

function goTo(canvas: Canvas, way: Point) {
  const id = neighbour(canvas, document.activeElement?.closest<HTMLElement>('[data-kind="card"]')?.dataset.item, way);
  const box = canvas.store.get().layout.boxes.get(id ?? "");
  if (!id || !box) return;
  canvas.camera.reveal(box);
  canvas.dialog.querySelector<HTMLElement>(`[data-item="${CSS.escape(id)}"] > strong`)?.focus({ preventScroll: true });
}

/** Keys of the board itself. True when it was one. */
function boardKey(canvas: Canvas, { key, target }: KeyboardEvent): boolean {
  const { api, camera, ink } = canvas;
  const way = ARROWS[key];
  if (way) {
    if (target instanceof Element && target.closest(SCROLLS)) return false;
    goTo(canvas, way);
  } else if (key === "f" || key === "F") camera.fit("all");
  else if (key === "0") camera.actual();
  else if (key === "+" || key === "=") camera.zoom(ZOOM.step);
  else if (key === "-") camera.zoom(1 / ZOOM.step);
  // While drawing, the drawings take this key and stop.
  else if ((key === "d" || key === "D") && api.canDraw) ink.start();
  else return false;
  return true;
}

function listenToKeys(canvas: Canvas, pointer: Pointer, signal: AbortSignal) {
  const { actions, dialog, ink, sessions, store } = canvas;
  const on = listenOn(dialog, signal);

  /** True when the canvas takes the key. */
  const takes = (event: KeyboardEvent): boolean => {
    const { ui } = store.get();
    const target = elementOf(event);
    const hasCommand = event.metaKey || event.ctrlKey;
    if (ui.peek !== null || event.isComposing) return false;
    if (event.key === "Escape" && event.shiftKey && ui.big) {
      store.ui({ big: null });
      return true;
    }
    if (target?.closest(ALL_KEYS) || (ui.menu && target?.closest(".ctx"))) return false;
    if (event.key.toLowerCase() === "n" && hasCommand && !event.shiftKey && !event.altKey) {
      if (!event.repeat) void sessions.start(null, null);
      return true;
    }
    // A chat hears Escape first, see below.
    if (target?.closest(".fleet-chat")) return false;
    const field = target?.closest(FIELD);
    if (event.key === "Escape") {
      const tile = field?.closest<HTMLElement>('[data-kind="tile"]')?.dataset.item;
      if (tile && tile !== ui.pop && tile !== ui.big) actions.focus();
      else stepBack(canvas, pointer);
      return true;
    }
    if (field) return false;
    if (ui.drawing && ink.key(event)) return true;
    if (hasCommand || event.altKey) return false;
    if (event.key === " " && !target?.closest("button")) {
      pointer.holdSpace(true);
      return true;
    }
    return boardKey(canvas, event);
  };

  const down = (event: KeyboardEvent) => {
    if (!takes(event)) return;
    event.preventDefault();
    event.stopPropagation();
  };
  on("keydown", down);
  // kernel/escape.ts sends these, before T3 could take them.
  dialog.addEventListener("foyer-shortcut", (event) => down((event as CustomEvent<KeyboardEvent>).detail), { signal });
  // What nobody here took ends at the canvas. T3 would write it into a message, or stop an agent with it.
  const end = (event: Event) => {
    if (store.get().ui.peek === null) event.stopPropagation();
  };
  for (const type of ["keyup", "keypress", "paste", "keydown"] as const) on(type, end, false);
  on(
    "keydown",
    (event) => {
      if (event.key !== "Escape" || event.defaultPrevented || store.get().ui.peek !== null || !elementOf(event)?.closest(".fleet-chat")) return;
      event.preventDefault();
      actions.focus();
    },
    false,
  );
  window.addEventListener("keyup", ({ key }) => key === " " && pointer.holdSpace(false), { capture: true, signal });
  window.addEventListener("blur", () => pointer.holdSpace(false), { signal });
}

/** Keeps the focus inside the canvas, and out of a chat that nobody asked for. */
function listenToFocus({ actions, camera, dialog, stage, store }: Canvas, signal: AbortSignal) {
  const on = listenOn(dialog, signal);
  let used: Element | null | undefined;
  /** The key that was pressed last, or null after a press of the pointer. */
  let key: string | null = null;
  on("pointerdown", (event) => {
    key = null;
    used = elementOf(event)?.closest(".fleet-chat");
  });
  on("keydown", (event) => (key = event.key));
  on("focusin", (event) => {
    if (store.get().ui.peek !== null) return;
    const target = elementOf(event);
    const box = stage.boxOf(target?.closest<HTMLElement>("[data-item]")?.dataset.item ?? "");
    if (key === "Tab" && box) camera.reveal(box);
    const chat = target?.closest(".fleet-chat");
    if (!chat) return;
    if (key === "Tab") used = chat;
    // T3 puts the cursor into the message field of every chat that appears.
    if (used !== chat) actions.focus();
  });
  on("focusout", ({ relatedTarget }) => {
    if (relatedTarget !== null) return;
    requestAnimationFrame(() => {
      const { open, ui } = store.get();
      if (open && ui.peek === null && document.hasFocus() && document.activeElement === document.body) actions.focus();
    });
  });
  // A dropdown keeps the focus, and with it the keys of the board. Someone who uses the keyboard may want its next entry.
  on("change", ({ target }) => target instanceof HTMLSelectElement && key === null && actions.focus());
}

function listenToMenu({ camera, dialog, ink, menus, store }: Canvas, pointer: Pointer, signal: AbortSignal) {
  listenOn(dialog, signal)("contextmenu", (event) => {
    const target = elementOf(event);
    if (store.get().ui.peek !== null || !target || target.closest("[data-own]") || target.closest(FIELD)) return;
    event.preventDefault();
    pointer.cancel();
    const screen = { x: event.clientX, y: event.clientY };
    const at = camera.toBoard(screen);
    const drawing = ink.entriesAt(at);
    if (drawing) return menus.open(screen, drawing);
    const { item = "", kind } = target.closest<HTMLElement>("[data-item]")?.dataset ?? {};
    if (kind === "card" || kind === "machine" || kind === "project") menus.openFor({ kind, id: item, at }, screen);
    else menus.openFor({ kind: "canvas", id: "", at }, screen);
  });
}

/** Pictures become drawings. The browser would open anything else in place of T3. */
function listenToFiles({ actions, api, camera, dialog, ink }: Canvas, signal: AbortSignal) {
  const on = listenOn(dialog, signal);
  on("dragover", (event) => event.dataTransfer?.types.includes("Files") && event.preventDefault(), false);
  on(
    "drop",
    (event) => {
      const files = [...(event.dataTransfer?.files ?? [])];
      if (event.defaultPrevented || files.length === 0) return;
      event.preventDefault();
      if (api.canDraw) ink.addPictures(files, camera.toBoard({ x: event.clientX, y: event.clientY }));
      else actions.notify("Drawing is off, so a picture can only go into a note.");
    },
    false,
  );
}

export function listen(canvas: Canvas, signal: AbortSignal): void {
  const pointer = listenToPointer(canvas, signal);
  listenToWheel(canvas, signal);
  listenToKeys(canvas, pointer, signal);
  listenToFocus(canvas, signal);
  listenToMenu(canvas, pointer, signal);
  listenToFiles(canvas, signal);
}
