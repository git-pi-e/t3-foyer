// The frame around what is selected, its handles, and sizing and turning with them.
import { around, grown, holds, middleOf, moved } from "../geometry";
import type { Box, Point } from "../types";
import type { Drawings, Marks } from "./drawings";
import { chosen, unlocked } from "./edits";
import { fitted } from "./letters";
import type { InkRecord, LineRecord } from "./records";
import { knotsOf, middlesOf } from "./routes";
import { boxAround, distance, dotAt, isBoxed, isLine, isText, reboxed, shifted, stepped, turn, type BoxedRecord } from "./shapes";
import { snapped } from "./snap";

/** The pointer on the board and on screen, with the keys that change what a drag does. */
export interface Pointer {
  readonly at: Point;
  readonly screen: Point;
  readonly shift: boolean;
  readonly alt: boolean;
  readonly command: boolean;
}

/** One press until it is let go. */
export interface Gesture {
  /** `trail` is everywhere the pointer was since the last call, and ends with `to`. */
  readonly move: (to: Pointer, trail: ReadonlyArray<Pointer>) => void;
  readonly end?: () => void;
  /** For what has to go back. The draft goes by itself. */
  readonly cancel?: () => void;
  /** The view does not follow to the window's edge. */
  readonly still?: true;
}

export interface Frame extends Box {
  readonly angle: number;
}

/** `x` and `y` are -1, 0 or 1 for a side of the frame. `index` counts bends or the pieces between them. */
type Handle = { readonly at: Point } & (
  | { readonly kind: "size"; readonly x: number; readonly y: number }
  | { readonly kind: "turn" }
  | { readonly kind: "start" | "end" }
  | { readonly kind: "bend" | "middle"; readonly index: number }
);

/** In pixels. */
const REACH = 9;
const SIDE_REACH = 5;
const PAD = 5;
const TURN_ABOVE = 22;
const LEAST = 8;

/** Null for a line on its own, which has handles on itself instead. */
export function frameOf(ink: Drawings, records: ReadonlyArray<InkRecord>): Frame | null {
  const [first, second] = records;
  if (!first || (!second && isLine(first))) return null;
  return !second && isBoxed(first) ? first : { ...around(records.map(ink.boxOfRecord))!, angle: 0 };
}

/** The frame is drawn a little away from the lines in it. */
export const paddedBy = (frame: Frame, zoom: number): Frame => ({ ...grown(frame, PAD / zoom), angle: frame.angle });

const onFrame = (frame: Frame, x: number, y: number): Point =>
  turn({ x: frame.x + (frame.w * (x + 1)) / 2, y: frame.y + (frame.h * (y + 1)) / 2 }, middleOf(frame), frame.angle);

function handlesOfLine(ink: Drawings, line: LineRecord): ReadonlyArray<Handle> {
  const knots = knotsOf(line, ink.outlineOf);
  return [
    { kind: "start", at: knots[0]! },
    { kind: "end", at: knots.at(-1)! },
    ...knots.slice(1, -1).map((at, index) => ({ kind: "bend", index, at }) as const),
    ...middlesOf(line, knots).map((at, index) => ({ kind: "middle", index, at }) as const),
  ];
}

/** The handles that are drawn. The sides are found by `handleAt` alone. Outside of the drawing mode a selection can only be moved. */
export function handlesOf(ink: Drawings): ReadonlyArray<Handle> {
  const records = chosen(ink.state());
  const { drawing, selected } = ink.canvas.store.get().ui;
  const { z } = ink.canvas.camera.view();
  if (!drawing || selected.size > 0 || ink.state().editing || records.some(({ locked }) => locked)) return [];
  const [first] = records;
  const inner = frameOf(ink, records);
  if (!inner) return first && isLine(first) ? handlesOfLine(ink, first) : [];
  const frame = paddedBy(inner, z);
  const corner = (x: number, y: number): Handle => ({ kind: "size", x, y, at: onFrame(frame, x, y) });
  if (Math.max(frame.w, frame.h) * z < 18) return [corner(1, 1)];
  const above = turn({ x: frame.x + frame.w / 2, y: frame.y - TURN_ABOVE / z }, middleOf(frame), frame.angle);
  return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1), { kind: "turn", at: above }];
}

export function handleAt(ink: Drawings, { at }: Pointer): Handle | null {
  const { z } = ink.canvas.camera.view();
  const handles = handlesOf(ink);
  const hit = handles.find((handle) => distance(handle.at, at) * z <= REACH);
  // Only a frame can be turned, and only a frame has sides.
  if (hit || !handles.some(({ kind }) => kind === "turn")) return hit ?? null;
  const frame = paddedBy(frameOf(ink, chosen(ink.state()))!, z);
  const inner = turn(at, middleOf(frame), -frame.angle);
  if (!holds(frame, inner) || Math.min(frame.w, frame.h) * z < 24) return null;
  const reach = SIDE_REACH / z;
  const sideOf = (from: number, length: number) => (from <= reach ? -1 : length - from <= reach ? 1 : 0);
  const [x, y] = [sideOf(inner.x - frame.x, frame.w), sideOf(inner.y - frame.y, frame.h)];
  return x === 0 && y === 0 ? null : { kind: "size", x, y, at };
}

const SIZE_CURSORS = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"] as const;

export function cursorOf(ink: Drawings, handle: Handle): string {
  if (handle.kind !== "size") return handle.kind === "turn" ? "grab" : "move";
  const eighths = Math.round((Math.atan2(handle.y, handle.x) + frameOf(ink, chosen(ink.state()))!.angle) / (Math.PI / 4));
  return SIZE_CURSORS[((eighths % 4) + 4) % 4]!;
}

/** Shows changed drawings while a handle is dragged, and stores them at the end. */
function changing(ink: Drawings, by: (to: Pointer) => { readonly records: ReadonlyArray<InkRecord>; readonly marks?: Marks }): Gesture {
  let records: ReadonlyArray<InkRecord> = [];
  return {
    move: (to) => {
      const next = by(to);
      ({ records } = next);
      ink.show(records, next.marks);
    },
    end: () => ink.commit(records.map(ink.rested)),
  };
}

function scaled(record: InkRecord, by: number, across: (point: Point) => Point): InkRecord {
  if (isLine(record)) return { ...record, a: across(record.a), b: across(record.b), bends: record.bends.map(across) };
  if (record.kind === "pen") {
    const points = record.points.map(across);
    return { ...record, points, ...boxAround(points) };
  }
  // Something turned only grows evenly, about where its middle goes.
  if (record.angle !== 0) {
    const [middle, w, h] = [across(middleOf(record)), record.w * by, record.h * by];
    return { ...record, x: middle.x - w / 2, y: middle.y - h / 2, w, h };
  }
  const [from, to] = [across(record), across({ x: record.x + record.w, y: record.y + record.h })];
  const box = { ...from, w: to.x - from.x, h: to.y - from.y };
  return isText(record) ? { ...record, ...box, font: record.font * by } : { ...record, ...box };
}

interface Pull {
  /** The side that is pulled: -1, 0 or 1 for each direction. */
  readonly side: Point;
  /** Where to, in the directions of the frame. */
  readonly at: Point;
  readonly fromMiddle: boolean;
  readonly keepsShape: boolean;
  readonly least: number;
}

/** The frame after one of its sides or corners was pulled. The opposite side stays, or the middle. */
export function pulled(frame: Box, { side, at, fromMiddle, keepsShape, least }: Pull): Box {
  const lengthOf = (way: number, point: number, start: number, length: number) => {
    if (way === 0) return length;
    const from = fromMiddle ? start + length / 2 : way > 0 ? start : start + length;
    return Math.max(least, way * (point - from) * (fromMiddle ? 2 : 1));
  };
  const startOf = (way: number, start: number, old: number, next: number) => start + (fromMiddle || way === 0 ? (old - next) / 2 : way > 0 ? 0 : old - next);
  let [w, h] = [lengthOf(side.x, at.x, frame.x, frame.w), lengthOf(side.y, at.y, frame.y, frame.h)];
  if (keepsShape) {
    // A line that is quite level or upright has no size in one direction, and nothing to count from there.
    const shares = [side.x !== 0 && frame.w > 0 ? w / frame.w : 0, side.y !== 0 && frame.h > 0 ? h / frame.h : 0];
    const by = Math.max(...shares) || 1;
    [w, h] = [frame.w * by, frame.h * by];
  }
  return { x: startOf(side.x, frame.x, frame.w, w), y: startOf(side.y, frame.y, frame.h, h), w, h };
}

function sizing(ink: Drawings, side: Point, from: Pointer): Gesture {
  const records = chosen(ink.state());
  const frame = frameOf(ink, records)!;
  const only = records.length === 1 && isBoxed(records[0]!) ? records[0] : null;
  const keepsShape = records.some((record) => isText(record) || record.kind === "image" || (!only && isBoxed(record) && record.angle !== 0));
  // A side of a text sets where its lines break.
  const wraps = only !== null && isText(only) && side.x !== 0 && side.y === 0;
  // The press was next to the corner, and nothing may jump by that much.
  const corner = onFrame(frame, side.x, side.y);

  const resized = (box: Box): ReadonlyArray<InkRecord> => {
    if (wraps) return [fitted({ ...reboxed(only, box), wrap: true })];
    if (only) return [fitted(isText(only) ? { ...reboxed(only, box), font: only.font * (box.w / frame.w) } : reboxed(only, box))];
    const share = (from: number, length: number) => (length === 0 ? 0 : from / length);
    const across = ({ x, y }: Point) => ({ x: box.x + share(x - frame.x, frame.w) * box.w, y: box.y + share(y - frame.y, frame.h) * box.h });
    return records.map((record) => scaled(record, frame.w > 0 ? box.w / frame.w : 1, across));
  };

  return changing(ink, (to) => {
    const place = moved(corner, to.at.x - from.at.x, to.at.y - from.at.y);
    const { dx, dy, guides } = snapped(ink, to, dotAt(place), records);
    const at = turn(moved(place, dx, dy), middleOf(frame), -frame.angle);
    const box = pulled(frame, { side, at, fromMiddle: to.alt, keepsShape: !wraps && (keepsShape || to.shift), least: wraps ? only.font : LEAST });
    return { records: resized(box), marks: { guides } };
  });
}

function turning(ink: Drawings, from: Pointer): Gesture {
  const records = chosen(ink.state());
  const frame = frameOf(ink, records)!;
  const about = middleOf(frame);
  const angleTo = ({ x, y }: Point) => Math.atan2(y - about.y, x - about.x);
  return changing(ink, (to) => {
    const step = Math.PI / 12;
    const free = angleTo(to.at) - angleTo(from.at);
    const by = to.shift ? Math.round((frame.angle + free) / step) * step - frame.angle : free;
    const round = (point: Point) => turn(point, about, by);
    const turned = (record: BoxedRecord) => {
      const [old, middle] = [middleOf(record), round(middleOf(record))];
      return { ...shifted(record, middle.x - old.x, middle.y - old.y), angle: (record.angle + by) % (2 * Math.PI) };
    };
    return { records: records.map((record) => (isBoxed(record) ? turned(record) : scaled(record, 1, round))) };
  });
}

/** An end that is let go over something is attached to it. */
export function attachedEnd(ink: Drawings, line: LineRecord, which: "start" | "end", to: Pointer): LineRecord {
  const target = to.command ? null : targetAt(ink, to.at, line.id);
  const id = target === line[which === "start" ? "end" : "start"] ? null : target;
  const at = to.shift ? stepped(which === "end" ? (line.bends.at(-1) ?? line.a) : (line.bends[0] ?? line.b), to.at) : to.at;
  return which === "start" ? { ...line, a: at, start: id } : { ...line, b: at, end: id };
}

/** The smallest thing under a point that an arrow can be attached to. */
export function targetAt(ink: Drawings, point: Point, self = ""): string | null {
  const { camera, stage } = ink.canvas;
  const reach = 10 / camera.view().z;
  const drawings = ink
    .near(dotAt(point), reach)
    .filter((record) => record.id !== self && isBoxed(record))
    .map((record) => ({ id: record.id, box: ink.boxOfRecord(record) }))
    .filter(({ box }) => holds(box, point, reach));
  const item = stage.at(point, reach);
  const all = item === null ? drawings : [...drawings, { id: item, box: stage.boxOf(item)! }];
  return all.sort((a, b) => a.box.w * a.box.h - b.box.w * b.box.h)[0]?.id ?? null;
}

export function grab(ink: Drawings, handle: Handle, from: Pointer): Gesture {
  if (handle.kind === "size") return sizing(ink, handle, from);
  if (handle.kind === "turn") return turning(ink, from);
  const line = ink.rested(chosen(ink.state())[0] as LineRecord);
  return changing(ink, (to) => {
    if ("index" in handle) return { records: [{ ...line, bends: line.bends.toSpliced(handle.index, handle.kind === "bend" ? 1 : 0, to.at) }] };
    const next = attachedEnd(ink, line, handle.kind, to);
    return { records: [next], marks: { target: next[handle.kind] } };
  });
}
