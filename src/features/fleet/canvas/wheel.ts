// The wheel and the trackpad. What a gesture means is decided once, by its first event.
import { clamp } from "./geometry";
import { listenOn } from "./store";
import type { Canvas } from "./types";

/** This much silence ends a gesture. */
const SILENCE = 150;
/** A first jump of this many pixels straight up or down comes from a mouse. */
const NOTCH = 80;
/** One line of a wheel that counts in lines. */
const LINE = 16;

type Meaning = "pinch" | "zoom" | "pan" | "scroll";

function meaningOf(event: WheelEvent): Meaning {
  const within = event.target instanceof Element ? event.target.closest("[data-own]") : null;
  const zooms = event.ctrlKey || event.metaKey;
  // A menu and a panel beside its card do not scale with the board.
  if (within && (!zooms || within.closest(":popover-open"))) return "scroll";
  if (zooms) return event.deltaMode === 0 ? "pinch" : "zoom";
  return event.deltaMode !== 0 || (Math.abs(event.deltaY) >= NOTCH && event.deltaX === 0) ? "zoom" : "pan";
}

export function listenToWheel({ camera, dialog, menus, store }: Canvas, signal: AbortSignal) {
  let meaning: Meaning = "pan";
  let hadKey = false;
  let last = -Infinity;
  listenOn(dialog, signal)("wheel", (event) => {
    if (store.get().ui.peek !== null) return;
    const hasKey = event.ctrlKey || event.metaKey;
    if (event.timeStamp - last > SILENCE || hasKey !== hadKey) meaning = meaningOf(event);
    [last, hadKey] = [event.timeStamp, hasKey];
    // The browser would zoom the whole page.
    if (meaning !== "scroll" || hasKey) event.preventDefault();
    if (meaning === "scroll") return;
    event.stopPropagation();
    if (store.get().ui.menu) menus.close();
    const unit = event.deltaMode === 0 ? 1 : LINE;
    if (meaning === "pan") return camera.pan(-event.deltaX * unit, -event.deltaY * unit);
    const by = clamp(event.deltaY * unit, -100, 100) * (meaning === "pinch" ? 0.009 : 0.0025);
    camera.zoom(Math.exp(-by), { x: event.clientX, y: event.clientY });
  });
}
