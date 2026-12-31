// Keeps two canvas elements up to date: the lower one with everything at rest, and the upper one with what is in the hand.
import { reportFault } from "../../../../kernel/slot";
import type { View } from "../types";
import { byOrder, NO_DRAFT } from "./drawings";
import type { InkInside } from "./ink";
import { paintMarks } from "./marks";
import { paintRecord, type Brush } from "./paint";
import type { InkRecord, LineRecord } from "./records";
import { distance, isLine } from "./shapes";

/** The lower canvas reaches this many pixels beyond the window, so that a pan has something to show. */
const MARGIN = 192;
/** Of both together. */
const MOST_PIXELS = 48_000_000;
/** A repaint that takes longer than this waits until a zoom is over. */
const SLOW = 7;
const AFTER_ZOOM = 90;
const ERASED = 0.18;

export function createPainter(ink: InkInside, lower: HTMLCanvasElement, upper: HTMLCanvasElement): () => void {
  const { camera, stage, store } = ink.canvas;
  const [below, above] = [lower.getContext("2d")!, upper.getContext("2d")!];
  /** The view that the lower canvas was painted for. */
  let painted: View | null = null;
  let scale = 1;
  let cost = 0;
  let frame = 0;
  let zooming: ReturnType<typeof setTimeout> | undefined;
  let settling: ReturnType<typeof setTimeout> | undefined;
  /** Painted on the upper canvas, so the lower one leaves them out. */
  let lifted: ReadonlySet<string> = new Set();
  /** Arrows whose card moves by itself. */
  let following: ReadonlySet<string> = new Set();
  /** Where the attached lines were when the lower canvas was painted. */
  let ends = new Map<string, LineRecord>();
  const stale = { lower: true, upper: true };
  const broken = new WeakSet<InkRecord>();

  /** `x` and `y` are where the origin of the board is, in pixels. */
  function draw(context: CanvasRenderingContext2D, record: InkRecord, brush: Brush, x: number, y: number) {
    if (broken.has(record)) return;
    context.setTransform(scale * brush.zoom, 0, 0, scale * brush.zoom, scale * x, scale * y);
    try {
      paintRecord(context, record, brush);
    } catch (error) {
      reportFault("fleet drawing", error);
      // What it left behind on the canvas is unknown, so everything else starts again without it.
      broken.add(record);
      context.reset();
      all();
    }
  }

  /** What the hand holds, with the arrows that go along. */
  function inHand(): ReadonlySet<string> {
    const { draft } = ink.state();
    if (draft === NO_DRAFT && following.size === 0) return following;
    const held = new Set([...draft.records.keys(), ...draft.moved, ...following]);
    for (const { id, start, end } of ink.attached()) if ((start && held.has(start)) || (end && held.has(end))) held.add(id);
    return held;
  }

  /** Clears an element and gives it its size in pixels, or its memory back. */
  function clear(context: CanvasRenderingContext2D, w: number, h: number) {
    const { canvas } = context;
    const [width, height] = [Math.round(w * scale), Math.round(h * scale)];
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (canvas.width === width && canvas.height === height) return;
    Object.assign(canvas, { width, height });
    Object.assign(canvas.style, { width: `${w}px`, height: `${h}px` });
  }

  function paintLower() {
    const start = performance.now();
    const { records, draft } = ink.state();
    const { w, h } = camera.size();
    const view = camera.view();
    stale.lower = false;
    painted = view;
    ends = new Map(ink.attached().map((line) => [line.id, ink.rested(line)]));
    const [wide, high] = records.size === 0 ? [0, 0] : [w + 2 * MARGIN, h + 2 * MARGIN];
    scale = Math.min(devicePixelRatio, Math.sqrt(MOST_PIXELS / (wide * high + w * h || 1)));
    clear(below, wide, high);
    const brush = ink.brush(view.z);
    const corner = camera.toBoard({ x: -MARGIN, y: -MARGIN });
    for (const record of ink.near({ ...corner, w: wide / view.z, h: high / view.z })) {
      if (lifted.has(record.id)) continue;
      below.globalAlpha = draft.erased.has(record.id) ? ERASED : 1;
      draw(below, record, brush, view.x + MARGIN, view.y + MARGIN);
    }
    below.globalAlpha = 1;
    cost = performance.now() - start;
  }

  function paintUpper() {
    stale.upper = false;
    const { draft, records, selected } = ink.state();
    const { w, h } = camera.size();
    const isNeeded = store.get().ui.drawing || lifted.size > 0 || selected.size > 0;
    clear(above, isNeeded ? w : 0, isNeeded ? h : 0);
    if (!isNeeded) return;
    const { x, y, z } = camera.view();
    const brush = ink.brush(z);
    const held = [...lifted].flatMap((id) => draft.records.get(id) ?? records.get(id) ?? []).sort(byOrder);
    for (const record of held) {
      // The finished outline is shown further along, so that nothing is worked out again.
      const by = draft.moved.has(record.id) && !isLine(record) ? draft.by : { x: 0, y: 0 };
      draw(above, record, brush, x + by.x * z, y + by.y * z);
    }
    above.setTransform(scale, 0, 0, scale, 0, 0);
    paintMarks(above, ink, brush.palette);
  }

  /** Moves the painted picture to where the view is now. Whole pixels keep its lines crisp. */
  function place() {
    if (!painted) return;
    const view = camera.view();
    const by = view.z / painted.z;
    const whole = (value: number) => (by === 1 ? Math.round(value * scale) / scale : value);
    const [x, y] = [whole(view.x - (painted.x + MARGIN) * by), whole(view.y - (painted.y + MARGIN) * by)];
    lower.style.transform = `translate(${x}px, ${y}px) scale(${by})`;
    const { w, h } = camera.size();
    const isShort = x > 0 || y > 0 || x + (w + 2 * MARGIN) * by < w || y + (h + 2 * MARGIN) * by < h;
    if (isShort || (by !== 1 && cost < SLOW)) stale.lower = true;
    else if (by !== 1) {
      clearTimeout(zooming);
      zooming = setTimeout(all, AFTER_ZOOM);
    }
  }

  function flush() {
    cancelAnimationFrame(frame);
    frame = 0;
    const held = inHand();
    const changed = [...held, ...lifted].filter((id) => held.has(id) !== lifted.has(id));
    if (changed.length > 0) stale.upper = true;
    // A new drawing is on neither canvas yet, so the lower one can stay.
    if (changed.some((id) => ink.state().records.has(id))) stale.lower = true;
    lifted = held;
    place();
    if (stale.lower) {
      paintLower();
      place();
    }
    if (stale.upper) paintUpper();
  }

  /** Paints in the next frame, the upper canvas always. */
  function schedule(lowerToo: boolean) {
    stale.upper = true;
    stale.lower ||= lowerToo;
    frame ||= requestAnimationFrame(flush);
  }
  const all = () => schedule(true);

  /** Arrows follow a card in the frame in which it moves. Once all is still they go back to the lower canvas. */
  function follow() {
    const moved = ink.attached().filter((line) => {
      const [old, now] = [ends.get(line.id), ink.rested(line)];
      return !old || distance(old.a, now.a) + distance(old.b, now.b) > 0.1;
    });
    if (moved.length === 0 && following.size === 0) return;
    following = new Set([...following, ...moved.map(({ id }) => id)]);
    stale.upper = true;
    flush();
    clearTimeout(settling);
    settling = setTimeout(() => {
      following = new Set();
      schedule(false);
    }, 150);
  }

  const stops = [
    camera.onMove(() => {
      stale.upper = true;
      flush();
    }),
    stage.onShow(follow),
    ink.subscribe((next, previous) => {
      const isRest = next.records !== previous.records || next.editing !== previous.editing || next.pictures !== previous.pictures || next.draft.erased !== previous.draft.erased;
      if (isRest || next.draft !== previous.draft || next.selected !== previous.selected) schedule(isRest);
    }),
    store.subscribe((next, previous) => {
      const isNewLook = next.look !== previous.look;
      if (isNewLook || next.ui.drawing !== previous.ui.drawing || next.ui.selected !== previous.ui.selected) schedule(isNewLook);
    }),
  ];
  const sized = new ResizeObserver(all);
  sized.observe(lower.parentElement!);
  lower.addEventListener("contextrestored", all);
  all();

  return () => {
    for (const stop of stops) stop();
    sized.disconnect();
    cancelAnimationFrame(frame);
    clearTimeout(zooming);
    clearTimeout(settling);
  };
}
