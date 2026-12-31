// Lines a moved box up with what is around it, while the command key is held.
import type { Box, Point } from "../types";
import type { Drawings } from "./drawings";
import type { InkRecord } from "./records";
import type { Pointer } from "./selection";
import { isBoxed } from "./shapes";

interface Snap {
  readonly dx: number;
  readonly dy: number;
  readonly guides: ReadonlyArray<Partial<Point>>;
}

/** In pixels. */
const REACH = 7;

const stops = (start: number, length: number) => [start, start + length / 2, start + length];

/** The shortest way from one of our lines to one of theirs. */
function nearest(ours: ReadonlyArray<number>, theirs: ReadonlyArray<number>, reach: number) {
  let best: { readonly by: number; readonly at: number } | null = null;
  for (const at of theirs) {
    for (const own of ours) if (Math.abs(at - own) <= Math.abs(best?.by ?? reach)) best = { by: at - own, at };
  }
  return best;
}

/** `moving` is what the box belongs to, so it is not lined up with itself. */
export function snapped(ink: Drawings, { command }: Pointer, box: Box, moving: ReadonlyArray<InkRecord> = []): Snap {
  if (!command) return { dx: 0, dy: 0, guides: [] };
  const { camera, stage, store } = ink.canvas;
  const view = camera.seen();
  const own = new Set(moving.map(({ id }) => id));
  const { selected } = store.get().ui;
  const boxes = [
    ...ink.near(view).filter((record) => isBoxed(record) && !own.has(record.id)).map(ink.boxOfRecord),
    ...stage.within(view).flatMap((id) => (selected.has(id) ? [] : (stage.boxOf(id) ?? []))),
  ];
  const reach = REACH / camera.view().z;
  const across = nearest(stops(box.x, box.w), boxes.flatMap((other) => stops(other.x, other.w)), reach);
  const down = nearest(stops(box.y, box.h), boxes.flatMap((other) => stops(other.y, other.h)), reach);
  return { dx: across?.by ?? 0, dy: down?.by ?? 0, guides: [...(across ? [{ x: across.at }] : []), ...(down ? [{ y: down.at }] : [])] };
}
