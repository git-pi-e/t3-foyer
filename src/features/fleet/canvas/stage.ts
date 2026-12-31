// Writes the layout into the page. Only what changed is written, and only elements that exist.
import { clamp, holds, near } from "./geometry";
import { createEvent, EMPTY_STATE } from "./store";
import type { Box, Canvas, ItemId, Layout, Link, Size, Stage } from "./types";

/** As long as the glide in board.css. */
const GLIDE = 340;
/** With more elements than this everything jumps to its new place, because starting so many glides takes longer than they do. */
const MOST_GLIDING = 800;
/** How close to the window's edges a panel beside its card may come. */
const EDGE = { side: 16, top: 72, bottom: 64, gap: 14 } as const;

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
  const placed = createEvent();

  function write(id: ItemId, element: HTMLElement | SVGPathElement) {
    const last = written.get(id);
    if (element instanceof SVGPathElement) {
      const path = links.get(id)?.path;
      if (path === undefined || path === last) return;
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
    if (element) {
      elements.set(id, element);
      return write(id, element);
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
    show: (layout, how = "still") => {
      shown = layout;
      links = new Map(layout.links.map((link) => [link.id, link]));
      clearTimeout(gliding);
      const glides = how === "glide" && elements.size <= MOST_GLIDING;
      canvas.dialog.toggleAttribute("data-gliding", glides);
      canvas.dialog.toggleAttribute("data-dragging", how === "preview");
      if (glides) gliding = setTimeout(() => canvas.dialog.removeAttribute("data-gliding"), GLIDE);
      for (const [id, element] of elements) write(id, element);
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
