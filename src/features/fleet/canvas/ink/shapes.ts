// The outlines of drawings as plain points, and what touches them. Pure, so test/ink.test.mjs runs it.
import { around, clamp, holds, middleOf } from "../geometry";
import type { Box, Point, Size } from "../types";
import type { ImageRecord, InkRecord, LineRecord, ShapeRecord, TextRecord } from "./records";

export type BoxedRecord = ShapeRecord | TextRecord | ImageRecord;
export type Points = ReadonlyArray<Point>;

export const isLine = (record: InkRecord): record is LineRecord => record.kind === "arrow" || record.kind === "line";
export const isText = (record: InkRecord): record is TextRecord => record.kind === "text";
export const isBoxed = (record: InkRecord): record is BoxedRecord => record.kind !== "pen" && !isLine(record);
/** Only its line can be hit, so what lies inside stays in reach. */
export const isHollow = (record: InkRecord) => isBoxed(record) && record.fill === "none" && !["text", "image", "note"].includes(record.kind);

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
export const between = (a: Point, b: Point, share = 0.5): Point => ({ x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share });

export function turn({ x, y }: Point, about: Point, angle: number): Point {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return { x: about.x + (x - about.x) * cos - (y - about.y) * sin, y: about.y + (x - about.x) * sin + (y - about.y) * cos };
}

/** The end of a line from `from`, held to steps of 15 degrees. */
export function stepped(from: Point, to: Point): Point {
  const step = Math.PI / 12;
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
  return turn({ x: from.x + distance(from, to), y: from.y }, from, angle);
}

const onCircle = (count: number, radius: (index: number) => number = () => 0.5): Points =>
  Array.from({ length: count }, (_, index) => turn({ x: 0.5, y: 0.5 - radius(index) }, { x: 0.5, y: 0.5 }, (index / count) * 2 * Math.PI));

/** Each shape in a square with the side 1. */
const UNIT: Readonly<Record<string, Points>> = {
  ellipse: onCircle(48),
  triangle: [{ x: 0.5, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }],
  diamond: [{ x: 0.5, y: 0 }, { x: 1, y: 0.5 }, { x: 0.5, y: 1 }, { x: 0, y: 0.5 }],
  hexagon: [{ x: 0.25, y: 0 }, { x: 0.75, y: 0 }, { x: 1, y: 0.5 }, { x: 0.75, y: 1 }, { x: 0.25, y: 1 }, { x: 0, y: 0.5 }],
  star: onCircle(10, (index) => (index % 2 === 0 ? 0.5 : 0.21)),
};
const RECT: Points = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

/** The corners of a shape, counted from the corner of its box and before it is turned. */
export const cornersOf = (kind: InkRecord["kind"], { w, h }: Size): Points => (UNIT[kind] ?? RECT).map(({ x, y }) => ({ x: x * w, y: y * h }));

/** The closed outline on the board. */
export function outlineOf(record: BoxedRecord): Points {
  const about = middleOf(record);
  return cornersOf(record.kind, record).map(({ x, y }) => turn({ x: x + record.x, y: y + record.y }, about, record.angle));
}

export const boxCorners = ({ x, y, w, h }: Box): Points => RECT.map((corner) => ({ x: x + corner.x * w, y: y + corner.y * h }));
/** A point as a box, for what looks for boxes. */
export const dotAt = ({ x, y }: Point): Box => ({ x, y, w: 0, h: 0 });
export const boxAround = (points: Points): Box => around(points.map(dotAt))!;

function toStretch(point: Point, a: Point, b: Point): number {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
  const share = length === 0 ? 0 : ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / length;
  return distance(point, between(a, b, clamp(share, 0, 1)));
}

/** Each point with the one before it. A closed line also has a stretch from its end to its start, and a dot only that. */
function stretches(points: Points, closed: boolean): ReadonlyArray<readonly [Point, Point]> {
  const all = points.map((point, index) => [points.at(index - 1)!, point] as const);
  return closed || points.length === 1 ? all : all.slice(1);
}

export const isInside = (point: Point, outline: Points) =>
  stretches(outline, true).filter(([a, b]) => a.y > point.y !== b.y > point.y && point.x < a.x + ((point.y - a.y) / (b.y - a.y)) * (b.x - a.x)).length % 2 === 1;

/** Half the width of the line that is painted. */
const halfOf = (record: InkRecord) => (record.kind === "pen" && record.highlight ? record.size * 3 : record.size / 2);

/** `path` is the outline of a shape, or the line of anything else. */
export function isOn(record: InkRecord, path: Points, point: Point, reach: number): boolean {
  if (isBoxed(record) && !isHollow(record) && isInside(point, path)) return true;
  return stretches(path, isBoxed(record)).some(([a, b]) => toStretch(point, a, b) <= reach + halfOf(record));
}

/** Where two stretches cross, as a share of the first one, or null. */
export function crossing(a: Point, b: Point, c: Point, d: Point): number | null {
  const across = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (across === 0) return null;
  const share = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / across;
  const other = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / across;
  return share >= 0 && share <= 1 && other >= 0 && other <= 1 ? share : null;
}

/** Whether a selection box touches the drawing itself and not only the box around it. */
export function touches(record: InkRecord, path: Points, box: Box): boolean {
  if (path.some((point) => holds(box, point))) return true;
  const sides = stretches(boxCorners(box), true);
  if (stretches(path, isBoxed(record)).some(([a, b]) => sides.some(([c, d]) => crossing(a, b, c, d) !== null))) return true;
  return isBoxed(record) && !isHollow(record) && isInside(box, path);
}

/** A turned drawing with a new box. The box counts in the old, unturned directions, and what did not change stays in place. */
export function reboxed<T extends BoxedRecord>(record: T, box: Box): T {
  const middle = turn(middleOf(box), middleOf(record), record.angle);
  return { ...record, x: middle.x - box.w / 2, y: middle.y - box.h / 2, w: box.w, h: box.h };
}

export function shifted<T extends InkRecord>(record: T, dx: number, dy: number): T;
export function shifted(record: InkRecord, dx: number, dy: number): InkRecord {
  const by = ({ x, y }: Point) => ({ x: x + dx, y: y + dy });
  if (isBoxed(record)) return { ...record, ...by(record) };
  if (record.kind === "pen") return { ...record, ...by(record), points: record.points.map(by) };
  return { ...record, a: by(record.a), b: by(record.b), bends: record.bends.map(by) };
}
