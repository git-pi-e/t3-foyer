// Sizes that saved boards count on, and plain maths for boxes and the camera.
import type { Box, Point, ScreenBox, Size, View } from "./types";

/** Saved places are absolute, so these stay as they are or old boards overlap. */
export const CARD: Size = { w: 304, h: 184 };
export const HUB: Size = { w: 294, h: 108 };
/** The smallest card with a chat that can be read. */
export const CHAT: Size = { w: 480, h: 440 };
export const LEAST_CARD: Size = { w: 266, h: 184 };
export const LEAST_TILE: Size = { w: 266, h: 160 };
/** How far a frame reaches around its cards, and how much more on top for its title. */
export const FRAME = { side: 22, top: 64, folded: 54, least: 348 } as const;

export const ZOOM = { least: 0.05, most: 2.4, step: 1.2, readable: 0.6, fit: 1.05 } as const;

/** Up to this many cards all exist as elements. near.ts chooses among more. */
export const MOST_ELEMENTS = 150;

export const clamp = (value: number, least: number, most: number) => Math.min(Math.max(value, least), most);

export const boxAt = ({ x, y }: Point, { w, h }: Size): Box => ({ x, y, w, h });
export const middleOf = ({ x, y, w, h }: Box): Point => ({ x: x + w / 2, y: y + h / 2 });
export const moved = <T extends Point>(place: T, dx: number, dy: number): T => ({ ...place, x: place.x + dx, y: place.y + dy });
export const grown = ({ x, y, w, h }: Box, by: number): Box => ({ x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by });

/** Whether two boxes come closer than `gap`. */
export const near = (a: Box, b: Box, gap = 0) =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

export const holds = ({ x, y, w, h }: Box, point: Point, reach = 0) =>
  point.x >= x - reach && point.x <= x + w + reach && point.y >= y - reach && point.y <= y + h + reach;

/** Where all of them start along one axis, and how far they reach from there. */
function reachOf(boxes: ReadonlyArray<Box>, start: "x" | "y", length: "w" | "h"): readonly [number, number] {
  const first = boxes.reduce((least, box) => Math.min(least, box[start]), Infinity);
  return [first, boxes.reduce((most, box) => Math.max(most, box[start] + box[length] - first), 0)];
}

/** The box around all of them, or null for none. */
export function around(boxes: Iterable<Box>): Box | null {
  const all = [...boxes];
  if (all.length === 0) return null;
  const [x, w] = reachOf(all, "x", "w");
  const [y, h] = reachOf(all, "y", "h");
  return { x, y, w, h };
}

export const boxOf = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  w: Math.abs(a.x - b.x),
  h: Math.abs(a.y - b.y),
});

export const toBoard = ({ x, y, z }: View, screen: Point): Point => ({ x: (screen.x - x) / z, y: (screen.y - y) / z });

export const toScreen = ({ x, y, z }: View, box: Box): ScreenBox => ({
  left: x + box.x * z,
  top: y + box.y * z,
  width: box.w * z,
  height: box.h * z,
});

/** The view after a zoom that keeps one screen point where it is. */
export function zoomed(view: View, factor: number, at: Point): View {
  const z = clamp(view.z * factor, ZOOM.least, ZOOM.most);
  const by = z / view.z;
  return { x: at.x - (at.x - view.x) * by, y: at.y - (at.y - view.y) * by, z };
}

/** The side of a square of the grid below, in board units. */
const CELL = 512;

/** Finds what is near a box without looking at everything, so that thousands of cards stay quick. */
export class Grid<T> {
  readonly #cells = new Map<number, Set<T>>();
  readonly #boxes = new Map<T, Box>();

  /** Every square that a box touches, as one number each. */
  #squares({ x, y, w, h }: Box): ReadonlyArray<number> {
    const keys: number[] = [];
    const [right, bottom] = [Math.floor((x + w) / CELL), Math.floor((y + h) / CELL)];
    for (let column = Math.floor(x / CELL); column <= right; column += 1) {
      for (let row = Math.floor(y / CELL); row <= bottom; row += 1) keys.push(column * 1_000_003 + row);
    }
    return keys;
  }

  set(item: T, box: Box) {
    this.delete(item);
    this.#boxes.set(item, box);
    for (const key of this.#squares(box)) {
      const cell = this.#cells.get(key);
      if (cell) cell.add(item);
      else this.#cells.set(key, new Set([item]));
    }
  }

  delete(item: T) {
    const box = this.#boxes.get(item);
    if (!box) return;
    this.#boxes.delete(item);
    for (const key of this.#squares(box)) this.#cells.get(key)?.delete(item);
  }

  /** Everything whose box comes closer than `gap`, in no order. */
  near(box: Box, gap = 0): ReadonlyArray<T> {
    const found = new Set<T>();
    for (const key of this.#squares(grown(box, gap))) {
      for (const item of this.#cells.get(key) ?? []) if (near(this.#boxes.get(item)!, box, gap)) found.add(item);
    }
    return [...found];
  }

  /** The lower edge of everything closer than `gap`, or null when nothing is. */
  lowest(box: Box, gap: number): number | null {
    let bottom: number | null = null;
    for (const item of this.near(box, gap)) {
      const { y, h } = this.#boxes.get(item)!;
      bottom = Math.max(bottom ?? -Infinity, y + h);
    }
    return bottom;
  }
}
