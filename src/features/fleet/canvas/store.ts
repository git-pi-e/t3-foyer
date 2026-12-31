// The one place that holds what the canvas shows. The camera and a running drag are not in it, because they change every frame.
import { EMPTY_BOARD, KEY, writeBoard } from "./saved";
import type { BoardState, Store, Ui } from "./types";

/** Quick changes such as typing are written once, this long after the last one. */
const LATER = 300;

export const CLOSED_UI: Ui = {
  menu: null,
  sheet: null,
  asks: false,
  pop: null,
  big: null,
  peek: null,
  drawing: false,
  selected: new Set(),
  flash: new Set(),
  leaving: new Map(),
  notice: null,
};

export const EMPTY_STATE: BoardState = {
  open: false,
  theme: "light",
  look: 0,
  scope: "home",
  machine: null,
  saved: EMPTY_BOARD,
  model: { machines: new Map(), projects: new Map(), cards: new Map(), shown: [], placed: [], shelf: [], asks: [], news: [], running: 0 },
  layout: { boxes: new Map(), frames: new Map(), links: [], bounds: null },
  ui: CLOSED_UI,
  near: null,
  tiny: false,
  chats: new Set(),
  fault: null,
};

/** Listeners for one thing. `on` returns what ends one. */
export function createEvent<Said extends ReadonlyArray<unknown> = []>() {
  const listeners = new Set<(...said: Said) => void>();
  return {
    call: (...said: Said) => {
      for (const listener of [...listeners]) listener(...said);
    },
    on: (listener: (...said: Said) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** Hears events in the canvas for as long as the signal lasts, as a rule before anything in it does. */
export const listenOn =
  (element: HTMLElement, signal: AbortSignal) =>
  <Name extends keyof HTMLElementEventMap>(name: Name, listener: (event: HTMLElementEventMap[Name]) => void, capture = true) =>
    element.addEventListener(name, listener, { capture, signal });

/**
 * `derive` works out everything that follows from a change, such as the layout after a card moved.
 * It runs before anyone hears of the change, so no part ever sees half of one.
 */
export function createStore(derive: (next: BoardState, previous: BoardState) => BoardState, onFull: () => void): Store {
  let state = EMPTY_STATE;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waits = false;
  const changed = createEvent<[next: BoardState, previous: BoardState]>();

  const set = (change: Partial<BoardState>) => {
    const previous = state;
    state = derive({ ...previous, ...change }, previous);
    changed.call(state, previous);
  };

  const flush = () => {
    clearTimeout(timer);
    if (!waits) return true;
    waits = false;
    try {
      localStorage.setItem(KEY, writeBoard(state.saved));
      return true;
    } catch {
      onFull();
      return false;
    }
  };

  return {
    get: () => state,
    set,
    ui: (change) => set({ ui: { ...state.ui, ...change } }),
    save: (change, when = "now") => {
      set({ saved: { ...state.saved, ...(typeof change === "function" ? change(state.saved) : change) } });
      waits = true;
      clearTimeout(timer);
      if (when === "now") flush();
      else timer = setTimeout(flush, LATER);
    },
    flush,
    subscribe: changed.on,
  };
}
