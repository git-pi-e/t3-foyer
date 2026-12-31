// How a drawing is stored in IndexedDB, and how an old one is read. Pure, so test/canvas.test.mjs runs it.
// Fleet's own frontend opens the same database, so its name, its version and these fields stay as they are.
import type { ItemId, Point } from "../types";
import { boxAround } from "./shapes";

export const DATABASE = { name: "fleet.drawing", version: 1, store: "objects" } as const;
/** Changes that the last visit could not finish: a list of `[id, record]`, or `[id, null]` for one that was deleted. */
export const UNSAVED_KEY = "fleet.drawing.unsaved";
export const STYLE_KEY = "fleet.ink.style";

const STROKES = ["rough", "dash", "dot", "clean"] as const;
const FILLS = ["none", "paper", "solid", "hachure", "cross-hatch"] as const;
const HEADS = ["none", "arrow", "triangle", "dot", "diamond", "bar", "square", "inverted"] as const;
const ROUTES = ["round", "sharp", "elbow"] as const;
const CORNERS = ["round", "sharp"] as const;
const FAMILIES = ["draw", "sans", "serif", "mono"] as const;
const ALIGNS = ["left", "center", "right"] as const;
const SHAPES = ["rect", "ellipse", "triangle", "diamond", "hexagon", "star", "note"] as const;

export type Head = (typeof HEADS)[number];
export type Family = (typeof FAMILIES)[number];
export type Align = (typeof ALIGNS)[number];

/** Every record has all of these, also where they mean nothing. */
export interface Look {
  readonly color: string;
  readonly size: number;
  readonly stroke: (typeof STROKES)[number];
  readonly fill: (typeof FILLS)[number];
  readonly opacity: number;
  readonly corners: (typeof CORNERS)[number];
  readonly route: (typeof ROUTES)[number];
  readonly startHead: Head;
  readonly endHead: Head;
}

interface RecordBase extends Look {
  readonly id: string;
  /** Low is at the back. It can be a fraction. */
  readonly order: number;
  /** The only source of chance in the hand-drawn look, so the same record always gives the same picture. */
  readonly seed: number;
  readonly group?: string | null;
  readonly locked?: boolean;
}

interface Boxed extends RecordBase {
  /** The box before it is turned. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** In radians, clockwise about the middle. */
  readonly angle: number;
}

export interface PenRecord extends Omit<Boxed, "angle"> {
  readonly kind: "pen";
  readonly points: ReadonlyArray<Point>;
  readonly highlight?: boolean;
}

export interface ShapeRecord extends Boxed {
  readonly kind: (typeof SHAPES)[number];
  /** Its label. Empty for none, as on a line. */
  readonly text: string;
  readonly family: Family;
  readonly align: Align;
}

export interface TextRecord extends Boxed {
  readonly kind: "text";
  readonly text: string;
  readonly font: number;
  readonly family: Family;
  readonly align: Align;
  /** The width is fixed and lines break. */
  readonly wrap: boolean;
}

export interface ImageRecord extends Boxed {
  readonly kind: "image";
  readonly src: string;
  readonly flipX?: boolean;
  readonly flipY?: boolean;
}

export interface LineRecord extends RecordBase {
  readonly kind: "arrow" | "line";
  readonly a: Point;
  readonly b: Point;
  readonly bends: ReadonlyArray<Point>;
  /** A drawing, card or tile that this end is attached to. Compared as text and never taken apart. */
  readonly start: string | ItemId | null;
  readonly end: string | ItemId | null;
  readonly text: string;
  readonly family: Family;
}

export type InkRecord = PenRecord | ShapeRecord | TextRecord | ImageRecord | LineRecord;

type Raw = Readonly<Record<string, unknown>>;

const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isPoint = (value: unknown): value is Point => isRaw(value) && isNumber(value.x) && isNumber(value.y);
const oneOf = <T extends string>(names: ReadonlyArray<T>, value: unknown, otherwise: T): T => (names.includes(value as T) ? (value as T) : otherwise);
const targetOf = (value: unknown) => (typeof value === "string" ? value : null);

/** Older records lack the fields that came later. */
function lookOf(raw: Raw): Look {
  return {
    color: typeof raw.color === "string" ? raw.color : "#1d1d1d",
    size: isNumber(raw.size) && raw.size > 0 ? raw.size : 3,
    stroke: oneOf(STROKES, raw.stroke, raw.kind === "pen" ? "rough" : "clean"),
    fill: oneOf(FILLS, raw.fill, "none"),
    opacity: isNumber(raw.opacity) ? Math.min(1, Math.max(0, raw.opacity)) : 1,
    corners: oneOf(CORNERS, raw.corners, "sharp"),
    route: oneOf(ROUTES, raw.route, "sharp"),
    startHead: oneOf(HEADS, raw.startHead, "none"),
    endHead: oneOf(HEADS, raw.endHead, "arrow"),
  };
}

/**
 * Null for one that this version cannot show. It is counted and stays in the database as it is.
 * Fields that nobody here knows stay on the record, so that a change writes them back.
 */
export function readRecord(raw: unknown): InkRecord | null {
  if (!isRaw(raw) || typeof raw.id !== "string" || !isNumber(raw.order)) return null;
  const { kind } = raw;
  const base = { ...raw, ...lookOf(raw), seed: isNumber(raw.seed) ? raw.seed : 1 };
  const finish = (fields: object) => ({ ...base, ...fields }) as unknown as InkRecord;
  const text = typeof raw.text === "string" ? raw.text : "";

  if (kind === "pen") {
    const points = Array.isArray(raw.points) ? raw.points.filter(isPoint) : [];
    return points.length > 0 ? finish({ points, ...boxAround(points) }) : null;
  }
  if (kind === "arrow" || kind === "line") {
    const { bends = [] } = raw;
    if (!isPoint(raw.a) || !isPoint(raw.b) || !Array.isArray(bends) || !bends.every(isPoint)) return null;
    return finish({ bends, text, start: targetOf(raw.start), end: targetOf(raw.end), family: oneOf(FAMILIES, raw.family, "draw") });
  }
  const isBox = isPoint(raw) && isNumber(raw.w) && isNumber(raw.h) && raw.w >= 0 && raw.h >= 0;
  if (!isBox) return null;
  const angle = isNumber(raw.angle) ? raw.angle : 0;
  if (kind === "text") {
    if (typeof raw.text !== "string" || !isNumber(raw.font) || raw.font <= 0) return null;
    return finish({ angle, wrap: raw.wrap === true, family: oneOf(FAMILIES, raw.family, "sans"), align: oneOf(ALIGNS, raw.align, "left") });
  }
  if (kind === "image") return typeof raw.src === "string" ? finish({ angle }) : null;
  if (!SHAPES.includes(kind as ShapeRecord["kind"])) return null;
  return finish({ angle, text, family: oneOf(FAMILIES, raw.family, "draw"), align: oneOf(ALIGNS, raw.align, "center") });
}

/** The last chosen style. `family` and `align` are for labels, and the two with `text` in front are for text on its own. */
export interface Style extends Look {
  readonly family: Family;
  readonly align: Align;
  readonly textFamily: Family;
  readonly textAlign: Align;
  readonly font: number;
}

export const DEFAULT_STYLE: Style = {
  color: "#1d1d1d",
  size: 3.5,
  stroke: "rough",
  fill: "none",
  opacity: 1,
  corners: "round",
  route: "round",
  startHead: "none",
  endHead: "arrow",
  family: "draw",
  align: "center",
  textFamily: "sans",
  textAlign: "left",
  font: 24,
};

/** A value only counts when it has the type of the default. */
export function readStyle(source: string | null): Style {
  try {
    const raw: unknown = JSON.parse(source ?? "{}");
    if (!isRaw(raw)) return DEFAULT_STYLE;
    const known = Object.entries(DEFAULT_STYLE).map(([name, value]) => [name, typeof raw[name] === typeof value ? raw[name] : value]);
    return Object.fromEntries(known) as Style;
  } catch {
    return DEFAULT_STYLE;
  }
}
