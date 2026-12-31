// Puts the parts of the canvas together, opens and closes it, and says whether it lies over T3 or beside it.
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { reportFault } from "../../../kernel/slot";
import type { FleetApi, FleetBoard } from "../api";
import { followTheme } from "../look";
import { quickView, type Peek } from "../quick-view";
import { createActions } from "./actions";
import { createCamera } from "./camera";
import { createMenus } from "./chrome/menus";
import { createSessions } from "./chrome/sessions";
import { CanvasContext } from "./context";
import { createSlots, derive } from "./derive";
import { createFeed } from "./feed";
import { createInk } from "./ink/ink";
import { listen } from "./input";
import { followNear } from "./near";
import { EMPTY_BOARD, KEY, readBoard, UNREADABLE_KEY } from "./saved";
import { Shell } from "./Shell";
import { createStage } from "./stage";
import { CLOSED_UI, createStore } from "./store";
import { createTiles } from "./tiles/tiles";
import type { Canvas, SavedBoard } from "./types";

type Unfinished = { -readonly [Name in keyof Canvas]: Canvas[Name] };

/** Ends the canvas of an earlier install. */
let remove: () => void = () => {};

/** What was saved, or null when nobody can read it. Its text then goes under a second key before anything takes its place. */
function load(): SavedBoard | null {
  try {
    const source = localStorage.getItem(KEY);
    const board = readBoard(source, Date.now());
    if (board === null) localStorage.setItem(UNREADABLE_KEY, source ?? "");
    return board;
  } catch (error) {
    reportFault("fleet storage", error);
    return null;
  }
}

/**
 * The canvas is a modal dialog, so nothing behind it takes a key.
 * T3's own menus open in the page, and a modal dialog would block them. So with a chat in a card it is an ordinary dialog, and T3's page behind it rests.
 */
function layer({ dialog, store }: Canvas) {
  const { open, chats, ui } = store.get();
  const page = document.getElementById("root");
  const isGuest = open && ui.peek === null;
  const shares = chats.size > 0;
  if (page) page.inert = isGuest && shares;
  if (!isGuest || shares !== dialog.matches(":modal")) return;
  // Opening a dialog again moves the focus to its first button.
  const focused = document.activeElement;
  dialog.close();
  if (shares) dialog.show();
  else {
    dialog.showModal();
    // It is now in front of the menus and panels that were already open.
    for (const front of dialog.querySelectorAll<HTMLElement>(":popover-open")) {
      front.hidePopover();
      front.showPopover();
    }
  }
  if (focused instanceof HTMLElement && dialog.contains(focused)) focused.focus({ preventScroll: true });
}

export function install(api: FleetApi): FleetBoard {
  remove();
  const dialog = document.createElement("dialog");
  dialog.id = "t3-fleet";
  dialog.ariaLabel = "Canvas";
  document.body.append(dialog);

  const canvas = { api, dialog } as Unfinished;
  // The speed measurement fills the board through this.
  Object.assign(dialog, { canvas });
  const say = (text: string) => canvas.actions.notify(text);
  const slots = createSlots();
  const around = { slots, hasChats: () => api.mountChat !== undefined, onFault: (error: unknown) => reportFault("fleet board", error) };
  canvas.store = createStore((next, previous) => derive(next, previous, around), () => say("This browser has no room left for the canvas. Remove a picture from a note, or this change is lost."));
  canvas.camera = createCamera(canvas);
  canvas.stage = createStage(canvas);
  canvas.menus = createMenus(canvas);
  canvas.sessions = createSessions(canvas);
  canvas.tiles = createTiles(canvas);
  canvas.ink = createInk(canvas);
  const { store, camera, ink, stage } = canvas;
  const feed = createFeed(canvas);

  const open = () => {
    if (store.get().open) return;
    const saved = load();
    slots.forget();
    // The board has to be there before anything is measured or takes the focus.
    flushSync(() => store.set({ open: true, saved: saved ?? EMPTY_BOARD }));
    dialog.showModal();
    layer(canvas);
    canvas.peek.arrive();
    if (!saved) say("The saved canvas could not be read. A copy of it stays on this device.");
    camera.begin();
    feed.start();
    ink.open();
    canvas.actions.focus();
  };
  const keep = () => {
    camera.save();
    store.flush();
  };
  const closed = () => {
    // The browser also sends this when the canvas changes its layer, and by then it is open again.
    if (dialog.open || !store.get().open) return;
    canvas.peek.endPeek();
    feed.stop();
    keep();
    ink.close();
    dialog.removeAttribute("data-dragging");
    store.set({ open: false, scope: "home", machine: null, chats: new Set(), near: null, tiny: false, ui: CLOSED_UI });
    layer(canvas);
  };
  const actions = createActions(canvas, { open, close: () => canvas.peek.leave() }, slots);
  canvas.actions = actions;

  const root = createRoot(dialog);
  // The quick view looks for its own elements right away.
  flushSync(() =>
    root.render(
      <CanvasContext value={canvas}>
        <Shell />
      </CanvasContext>,
    ),
  );

  let peek: Peek | null = null;
  canvas.peek = quickView({
    dialog,
    router: api.router,
    get: () => peek,
    set: (next) => {
      peek = next;
      if (!next) actions.leavePeek();
    },
    boxOf: stage.screenOf,
    markRead: ({ id, ref }) => {
      store.ui({ peek: id });
      if (ref) actions.markRead(id);
    },
    closeAll: () => store.ui({ menu: null, pop: null, big: null, asks: false }),
    notify: say,
    hasChats: () => store.get().chats.size > 0,
    syncChats: () => layer(canvas),
    focus: actions.focus,
    redraw: actions.retry,
  });

  const ending = new AbortController();
  const { signal } = ending;
  listen(canvas, signal);
  dialog.addEventListener("close", closed, { signal });
  // Escape goes through input.ts, which closes one thing at a time.
  dialog.addEventListener("cancel", (event) => event.preventDefault(), { signal });
  window.addEventListener("pagehide", keep, { signal });
  const stops = [
    followNear(canvas),
    followTheme(dialog, (theme) => store.set({ theme, look: store.get().look + 1 })),
    // The drawings load after the first look at the board.
    ink.onChange(camera.refit),
    store.subscribe((next, previous) => {
      // A drag shows its own layout, and at its end the one that is here by then.
      if (next.layout !== previous.layout && !dialog.hasAttribute("data-dragging")) {
        stage.show(next.layout, previous.open && previous.layout.bounds ? "glide" : "still");
        camera.refit();
      }
      if (next.chats !== previous.chats) layer(canvas);
      // The board must not move under a pen.
      if (next.ui.drawing && !previous.ui.drawing) camera.hold();
    }),
  ];

  remove = () => {
    ending.abort();
    for (const stop of stops) stop();
    feed.stop();
    ink.close();
    root.unmount();
    dialog.remove();
  };
  return { open, close: actions.close, isOpen: () => store.get().open };
}
