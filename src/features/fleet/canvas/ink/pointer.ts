// Turns what the pointer does on the drawing area into gestures, and takes copied and pasted things.
// ../pointer.ts comes first and keeps the wheel, a second finger, the middle button and Space for the view.
import { clamp } from "../geometry";
import { listenOn } from "../store";
import { copy, chosen, paste, remove } from "./edits";
import type { InkInside } from "./ink";
import type { Pointer } from "./selection";
import { cursorAt, press, pressTwice } from "./tools";

/** Within this many pixels of the window's edge a drag moves the view, at most this many pixels in a second. */
const EDGE = 26;
const FASTEST = 700;
const MODIFIERS = new Set(["Shift", "Alt", "Meta", "Control"]);

export function listenForInk(ink: InkInside, area: HTMLElement): () => void {
  const { actions, camera, dialog } = ink.canvas;
  const ending = new AbortController();
  const { signal } = ending;
  /** Where the pointer was last, for pasting and for when only a key or the view changes. */
  let last: PointerEvent | null = null;

  const pointerOf = (event: MouseEvent, keys: MouseEvent | KeyboardEvent = event): Pointer => {
    const screen = { x: event.clientX, y: event.clientY };
    return { screen, at: camera.toBoard(screen), shift: keys.shiftKey, alt: keys.altKey, command: keys.metaKey || keys.ctrlKey };
  };
  const goOn = (to: Pointer) => ink.held()?.move(to, [to]);

  /** Goes on under a still pointer for as long as the drag does. */
  const scroll = (before: number) =>
    requestAnimationFrame((now) => {
      if (!last || !ink.held()) return;
      const { w, h } = camera.size();
      const speed = (at: number, length: number) => clamp((EDGE - at) / EDGE, 0, 1) - clamp((at - length + EDGE) / EDGE, 0, 1);
      const [x, y] = [speed(last.clientX, w), speed(last.clientY, h)];
      if (x !== 0 || y !== 0) {
        const far = (FASTEST * Math.min(50, now - before)) / 1_000;
        camera.pan(x * far, y * far);
        goOn(pointerOf(last));
      }
      scroll(now);
    });

  const down = (event: PointerEvent) => {
    const isMenu = event.ctrlKey && event.pointerType === "mouse" && navigator.platform.startsWith("Mac");
    if (event.button !== 0 || isMenu || ink.held()) return;
    // Keeps the focus where it is, so the keys go on working.
    event.preventDefault();
    actions.focus();
    // A view that still glides would take the stroke along.
    camera.hold();
    if (ink.state().panel) ink.set({ panel: null });
    const gesture = press(ink, pointerOf(event));
    if (!gesture) return;
    area.setPointerCapture(event.pointerId);
    ink.hold(gesture);
    last = event;
    if (!gesture.still) scroll(performance.now());
  };
  const move = (event: PointerEvent) => {
    const gesture = ink.held();
    if (gesture && event.pointerId !== last?.pointerId) return;
    last = event;
    if (!gesture) area.style.cursor = cursorAt(ink, pointerOf(event));
    // The release never arrived.
    else if (event.buttons === 0) ink.release("end");
    else gesture.move(pointerOf(event), [...event.getCoalescedEvents(), event].map((step) => pointerOf(step)));
  };
  const over = (event: PointerEvent) => event.pointerId === last?.pointerId && ink.release("end");

  /** The second button opens no menu in the middle of a drag. */
  const onMenu = (event: MouseEvent) => {
    if (!ink.held()) return;
    event.preventDefault();
    event.stopPropagation();
  };
  const onKey = (event: KeyboardEvent) => last && MODIFIERS.has(event.key) && goOn(pointerOf(last, event));

  const isOurs = ({ target }: ClipboardEvent) => !(target as Element).closest?.("input, textarea, [contenteditable=true], [data-own]");
  const onCopy = (event: ClipboardEvent) => {
    const text = isOurs(event) ? copy(ink) : null;
    if (text === null) return;
    event.clipboardData?.setData("text/plain", text);
    event.preventDefault();
    if (event.type === "cut") remove(ink, chosen(ink.state()));
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!isOurs(event)) return;
    ink.finish();
    const { w, h } = camera.size();
    const at = camera.toBoard({ x: last?.clientX ?? w / 2, y: last?.clientY ?? h / 2 });
    const files = [...(event.clipboardData?.files ?? [])];
    if (files.length > 0) ink.addPictures(files, at);
    else paste(ink, at, event.clipboardData?.getData("text/plain") ?? null);
    event.preventDefault();
  };

  const onArea = listenOn(area, signal);
  onArea("pointerdown", down);
  onArea("pointermove", move);
  onArea("pointerup", over);
  onArea("pointercancel", over);
  onArea("lostpointercapture", over);
  onArea("dblclick", (event) => pressTwice(ink, pointerOf(event)));
  const on = listenOn(dialog, signal);
  // A second finger moves the view, and what the first one began was not meant.
  on("pointerdown", ({ isPrimary, pointerType }) => pointerType === "touch" && !isPrimary && ink.release("cancel"));
  on("keydown", onKey);
  on("keyup", onKey);
  on("copy", onCopy);
  on("cut", onCopy);
  on("paste", onPaste);
  window.addEventListener("blur", () => ink.release("end"), { signal });
  // On the window, to come before ../input.ts, which would open the menu.
  window.addEventListener("contextmenu", onMenu, { signal, capture: true });
  return () => {
    ink.release("end");
    ending.abort();
  };
}
