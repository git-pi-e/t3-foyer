// Puts the drawings together for the rest of the canvas.
import { useSyncExternalStore } from "react";

import { reportFault } from "../../../../kernel/slot";
import { useCanvas } from "../context";
import { around } from "../geometry";
import { readPalette, type Palette } from "../palette";
import type { Canvas, Ink, MenuEntry } from "../types";
import { entriesFor, takeKey, TOOLS } from "./commands";
import { createDrawings, NO_DRAFT, type Drawings, type InkState, type Tool } from "./drawings";
import { chosen, endText } from "./edits";
import type { Brush } from "./paint";
import { addPictures, choosePictures, pictureOf } from "./picture";
import { readStyle, STYLE_KEY } from "./records";
import { createSaving } from "./saving";
import type { Gesture } from "./selection";
import { distance } from "./shapes";
import { inBox } from "./tools";

/** What the tools and the bars need besides what the rest of the canvas sees. */
export interface InkInside extends Ink, Drawings {
  readonly brush: (zoom: number) => Brush;
  /** The picture in a drawing. It can still be loading. */
  readonly picture: (src: string) => HTMLImageElement;
  /** The drag that goes on. */
  readonly held: () => Gesture | null;
  readonly hold: (gesture: Gesture) => void;
  /** Keeps the drag or throws it away. */
  readonly release: (how: "end" | "cancel") => void;
  /** Keeps the drag or the text in progress. */
  readonly finish: () => void;
  readonly pick: (tool: Tool) => void;
  readonly choosePictures: () => void;
  /** The menu of "To agent". */
  readonly recipients: () => ReadonlyArray<MenuEntry>;
  readonly retry: () => void;
}

/** Only for the files in this folder. */
export const insideOf = (canvas: Canvas) => canvas.ink as InkInside;

/** Draws again only when the selected part of the drawings changed. */
export function useInk<T>(select: (state: InkState) => T): T {
  const ink = insideOf(useCanvas());
  return useSyncExternalStore(ink.subscribe, () => select(ink.state()));
}

/** After the last move of a card, this long until its arrows are stored where they ended. */
const REST = 400;
const NONE: ReadonlySet<string> = new Set();

export function createInk(canvas: Canvas): Ink {
  const { store, dialog } = canvas;
  const drawings: Drawings = createDrawings(canvas, (changes) => saving.save(changes));
  const { state, set } = drawings;
  const fail = (error: unknown, text: string) => {
    reportFault("fleet drawings", error);
    canvas.actions.notify(text);
  };
  const saving = createSaving({
    onLoad: (records, unreadable) => {
      drawings.load(records, unreadable);
      rest();
    },
    onTrouble: (error) => {
      fail(error, "Drawings are not saving yet. Keep this window open, it tries again by itself.");
      set({ trouble: true });
    },
    onSaved: () => state().trouble && set({ trouble: false }),
    onUnread: (error) => fail(error, "The saved drawings could not be read yet. It tries again by itself."),
  });
  const pictures = new Map<string, HTMLImageElement>();
  let gesture: Gesture | null = null;
  let palette: { readonly look: number; readonly colours: Palette } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stops: ReadonlyArray<() => void> = [];
  let isLoaded = false;

  const canDraw = () => canvas.api.canDraw;
  const isDrawing = () => store.get().ui.drawing;

  const readColours = () => {
    const { look } = store.get();
    if (palette?.look !== look) palette = { look, colours: readPalette(dialog) };
    return palette.colours;
  };

  function picture(src: string) {
    const known = pictures.get(src);
    if (known) return known;
    const made = new Image();
    made.onload = () => set({ pictures: state().pictures + 1 });
    made.src = src;
    pictures.set(src, made);
    return made;
  }

  function release(how: "end" | "cancel") {
    const last = gesture;
    if (!last) return;
    gesture = null;
    last[how]?.();
    if (how === "cancel") drawings.drop();
  }

  function finish() {
    release("end");
    endText(drawings);
  }

  /** Stores where arrows end now, so that they stay there when their card leaves the canvas. */
  function rest() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (state().draft !== NO_DRAFT) return rest();
      const moved = drawings.attached().flatMap((line) => {
        const now = drawings.rested(line);
        return distance(line.a, now.a) + distance(line.b, now.b) > 0.5 ? [[line.id, now] as const] : [];
      });
      if (moved.length > 0) drawings.amend(new Map(moved));
    }, REST);
  }

  const deselect = () => {
    set({ selected: NONE });
    if (store.get().ui.selected.size > 0) canvas.actions.select(NONE);
  };

  const ink: InkInside = {
    ...drawings,
    undo: () => {
      finish();
      drawings.undo();
    },
    finish,
    release,
    picture,
    brush: (zoom) => ({
      palette: readColours(),
      dark: store.get().theme === "dark",
      zoom,
      routeOf: drawings.pathOf,
      pictureOf: picture,
      editing: state().editing,
    }),
    held: () => gesture,
    hold: (next) => (gesture = next),
    retry: saving.retry,
    pick: (tool) => {
      finish();
      const isShape = TOOLS.some((entry) => entry.tool === tool && entry.more);
      set({ tool, panel: null, ...(isShape ? { shape: tool } : {}) });
      if (tool !== "select") deselect();
    },
    choosePictures: () => choosePictures(ink),
    recipients: () => {
      const { selected } = state();
      finish();
      const wanted = selected.size > 0 ? chosen(state()) : [...state().records.values()];
      const box = around(wanted.map(drawings.boxOfRecord));
      return canvas.sessions.recipients(() => pictureOf(ink, wanted), () => box && { x: box.x + box.w + 34, y: box.y });
    },

    start: () => {
      if (!canDraw() || isDrawing()) return;
      dialog.dataset.drawing = "";
      set({ panel: null, ...(state().selected.size > 0 ? { tool: "select" } : {}) });
      store.ui({ drawing: true, menu: null, pop: null, big: null, sheet: null, asks: false });
      canvas.actions.focus();
    },
    stop: () => {
      if (!isDrawing()) return;
      finish();
      deselect();
      set({ panel: null });
      delete dialog.dataset.drawing;
      store.ui({ drawing: false });
      canvas.actions.focus();
    },
    escape: () => {
      const { editing, panel, selected, tool } = state();
      if (gesture) release("cancel");
      else if (editing) endText(drawings);
      else if (panel) set({ panel: null });
      else if (selected.size > 0 || store.get().ui.selected.size > 0) deselect();
      else if (tool !== "select") set({ tool: "select" });
      else ink.stop();
      return isDrawing();
    },
    key: (event) => {
      // During a drag only Escape and the keys that change the drag count.
      if (gesture) return true;
      // The field takes its own keys, so with this one the person went on to something else.
      endText(drawings);
      return takeKey(ink, event);
    },
    bounds: () => around([...state().records.values()].map(drawings.boxOfRecord)),
    isEmpty: () => state().records.size === 0,
    unreadable: () => state().unreadable,
    at: (point) => (canDraw() ? (drawings.hit(point)?.id ?? null) : null),
    within: (box) => (canDraw() ? inBox(drawings, box) : NONE),
    selected: () => state().selected,
    select: (ids) => set({ selected: drawings.withGroups(ids) }),
    move: (moved) => {
      let by = { x: 0, y: 0 };
      return {
        by: (x, y) => {
          by = { x, y };
          drawings.show([], { moved, by });
        },
        drop: () => drawings.carry(moved, by.x, by.y),
        cancel: drawings.drop,
      };
    },
    entriesAt: (point) => {
      if (!canDraw()) return null;
      finish();
      const record = drawings.hit(point, { locked: true, inside: isDrawing() });
      if (!record && !isDrawing()) return null;
      if (!record) deselect();
      else if (!state().selected.has(record.id)) ink.select(new Set([record.id]));
      return entriesFor(ink, point);
    },
    addPictures: (files, at) => {
      if (canDraw()) void addPictures(ink, files, at);
    },
    open: () => {
      if (!isLoaded) {
        isLoaded = true;
        set({ style: readStyle(localStorage.getItem(STYLE_KEY)) });
        saving.load();
        window.addEventListener("pagehide", () => {
          finish();
          saving.leave();
        });
      }
      // Another window can turn drawing off.
      stops = [canvas.stage.onShow(rest), store.subscribe(({ ui }) => ui.drawing && !canDraw() && ink.stop())];
    },
    close: () => {
      ink.stop();
      for (const stop of stops) stop();
      clearTimeout(timer);
      pictures.clear();
      set({ selected: NONE });
    },
    onChange: (listener) =>
      drawings.subscribe((next, previous) => {
        if (next.records !== previous.records || next.selected !== previous.selected) listener();
      }),
  };
  return ink;
}
