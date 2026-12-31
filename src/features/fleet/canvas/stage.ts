// Writes the layout into the page. Only what changed is written, and only elements that exist.
import { clamp, holds, near } from "./geometry";
import { createEvent, EMPTY_STATE } from "./store";
import type { Box, Canvas, ItemId, Layout, Link, Size, Stage } from "./types";

/** As long as the glide in board.css. */
const GLIDE = 340;
/** With more elements than this everything jumps to its new place, because starting so many glides takes longer than they do. */
const MOST_GLIDING = 800;
/** With more things in hand than this none is lifted, because every one of them would take a picture of its own on the graphics chip. */
const MOST_LIFTED = 24;
/** How long a hand has to rest before what it pushes aside makes room, on a board with too many elements to glide. A smaller one makes room right away. */
const REST = 180;
/** How close to the window's edges a panel beside its card may come. */
const EDGE = { side: 16, top: 72, bottom: 64, gap: 14 } as const;

const NOTHING: ReadonlySet<ItemId> = new Set();

const isSame = (a: Box | undefined, b: Box) => a !== undefined && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** Gives an element its place, or takes it away again. */
export function layOut({ style }: HTMLElement, box: Box | null) {
  style.translate = box ? `${box.x}px ${box.y}px` : "";
  style.width = box ? `${box.w}px` : "";
  style.height = box ? `${box.h}px` : "";
}

export function createStage(canvas: Canvas): Stage {
  let shown: Layout = EMPTY_STATE.layout;
  let links = new Map<string, Link>();
  let gliding: ReturnType<typeof setTimeout> | undefined;
  const elements = new Map<ItemId, HTMLElement | SVGPathElement>();
  const written = new Map<ItemId, Box | string>();
  const binds = new Map<ItemId, (element: Element | null) => void>();
  const anchors = new Set<() => void>();
  let lifted = NOTHING;
  /** Where everything was when the drag began. */
  let before: Layout = EMPTY_STATE.layout;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let over: SVGSVGElement | null = null;
  /** The links that move with a drag. */
  const moving = new Map<ItemId, SVGPathElement>();
  const placed = createEvent();

  /** All links are one picture, so a change to one paints them all again. Those that move get a picture of their own until the drag ends. */
  function lift(id: ItemId, element: SVGPathElement) {
    const made = element.cloneNode() as SVGPathElement;
    element.style.visibility = "hidden";
    moving.set(id, made);
    over!.append(made);
    return made;
  }

  /** Marks what is in hand, or puts everything back onto the board. */
  function hold(ids: ReadonlySet<ItemId>) {
    if (ids === lifted) return;
    before = shown;
    for (const id of lifted) (elements.get(id) as HTMLElement | undefined)?.removeAttribute("data-lifted");
    lifted = ids;
    if (ids.size <= MOST_LIFTED) for (const id of ids) (elements.get(id) as HTMLElement | undefined)?.setAttribute("data-lifted", "");
    if (ids.size > 0) return;
    for (const [id, made] of moving) {
      made.remove();
      elements.get(id)?.style.removeProperty("visibility");
    }
    moving.clear();
  }

  /** Whether something goes where the hand goes: what it holds, and what belongs to that, such as subagents and tiles. */
  function goesAlong() {
    const [first] = lifted;
    const [from, to] = [before.boxes.get(first ?? ""), shown.boxes.get(first ?? "")];
    if (!from || !to) return (id: ItemId) => lifted.has(id);
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    return (id: ItemId) => {
      const [was, is] = [before.boxes.get(id), shown.boxes.get(id)];
      return lifted.has(id) || (was !== undefined && is !== undefined && (dx !== 0 || dy !== 0) && Math.abs(is.x - was.x - dx) < 0.01 && Math.abs(is.y - was.y - dy) < 0.01);
    };
  }

  /** One frame of a drag. */
  function preview() {
    const along = goesAlong();
    const pushed: Array<readonly [ItemId, HTMLElement | SVGPathElement]> = [];
    for (const [id, element] of elements) {
      const link = links.get(id);
      if (link ? along(link.from) || along(link.to) : along(id)) write(id, element);
      else pushed.push([id, element]);
    }
    if (elements.size <= MOST_GLIDING) return pushed.forEach(([id, element]) => write(id, element));
    // After a slow frame a movement can still be waiting, and it comes before the second frame from here.
    const settle = () => pushed.forEach(([id, element]) => write(id, element, false));
    resting = setTimeout(() => (frame = requestAnimationFrame(() => (frame = requestAnimationFrame(settle)))), REST);
  }

  function write(id: ItemId, element: HTMLElement | SVGPathElement, lifts = lifted.size > 0) {
    const last = written.get(id);
    if (element instanceof SVGPathElement) {
      const path = links.get(id)?.path;
      if (path === undefined || (path === last && !moving.has(id))) return;
      if (over && (lifts || moving.has(id))) return (moving.get(id) ?? lift(id, element)).setAttribute("d", path);
      element.setAttribute("d", path);
      written.set(id, path);
      return;
    }
    const box = shown.boxes.get(id);
    if (!box || isSame(last as Box | undefined, box)) return;
    layOut(element, box);
    written.set(id, box);
  }

  function bind(id: ItemId, element: HTMLElement | SVGPathElement | null) {
    const before = elements.get(id);
    written.delete(id);
    moving.get(id)?.remove();
    moving.delete(id);
    if (element) {
      elements.set(id, element);
      return write(id, element, false);
    }
    elements.delete(id);
    // A tile leaves the board and stays in the page, beside its card or large in front.
    if (before instanceof HTMLElement) layOut(before, null);
  }

  const screenOf = (id: ItemId) => {
    const box = shown.boxes.get(id);
    return box ? canvas.camera.toScreen(box) : null;
  };

  /** Right of the item, else left, else below or above it, and always inside the window. */
  function beside(element: HTMLElement, id: ItemId, size: Size) {
    const item = screenOf(id);
    if (!item) return;
    const { w: across, h: down } = canvas.camera.size();
    const w = Math.min(size.w, across - 2 * EDGE.side);
    const h = Math.min(size.h, down - 150);
    const right = item.left + item.width + EDGE.gap;
    const left = item.left - EDGE.gap - w;
    const below = item.top + item.height + EDGE.gap;
    const fitsRight = right + w <= across - EDGE.side;
    const isBeside = fitsRight || left >= EDGE.side;
    const x = !isBeside ? item.left + (item.width - w) / 2 : fitsRight ? right : left;
    const y = isBeside ? item.top : below + h <= down - EDGE.bottom ? below : item.top - EDGE.gap - h;
    layOut(element, {
      x: clamp(x, EDGE.side, Math.max(EDGE.side, across - EDGE.side - w)),
      y: clamp(y, EDGE.top, Math.max(EDGE.top, down - EDGE.bottom - h)),
      w,
      h,
    });
  }

  return {
    bind: (id) => {
      const made = binds.get(id) ?? ((element: Element | null) => bind(id, element as HTMLElement | SVGPathElement | null));
      binds.set(id, made);
      return made;
    },
    anchor: (element, id, size) => {
      const place = () => beside(element, id, size);
      place();
      anchors.add(place);
      const stop = canvas.camera.onMove(place);
      return () => {
        anchors.delete(place);
        stop();
        layOut(element, null);
      };
    },
    over: (element) => {
      over = element;
    },
    show: (layout, how = "still", held = NOTHING) => {
      clearTimeout(resting);
      cancelAnimationFrame(frame);
      hold(held);
      shown = layout;
      links = new Map(layout.links.map((link) => [link.id, link]));
      clearTimeout(gliding);
      const glides = how === "glide" && elements.size <= MOST_GLIDING;
      canvas.dialog.toggleAttribute("data-gliding", glides);
      canvas.dialog.toggleAttribute("data-dragging", how === "preview");
      if (glides) gliding = setTimeout(() => canvas.dialog.removeAttribute("data-gliding"), GLIDE);
      if (how === "preview") preview();
      else for (const [id, element] of elements) write(id, element);
      for (const place of anchors) place();
      placed.call();
    },
    boxOf: (id) => shown.boxes.get(id) ?? null,
    screenOf,
    at: (point, reach = 0) => {
      let found: ItemId | null = null;
      let least = Infinity;
      for (const [id, box] of shown.boxes) {
        const area = box.w * box.h;
        if (area < least && holds(box, point, reach)) [found, least] = [id, area];
      }
      return found;
    },
    within: (box) => {
      const { machines } = canvas.store.get().model;
      return [...shown.boxes].filter(([id, other]) => near(other, box) && !machines.has(id) && !shown.frames.has(id)).map(([id]) => id);
    },
    onShow: placed.on,
  };
}
