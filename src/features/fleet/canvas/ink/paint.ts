// Paints one drawing. The board, the exported picture and the small samples in the style panel all use it.
import { middleOf } from "../geometry";
import type { Palette } from "../palette";
import type { Point } from "../types";
import { fontOf, LEFT_SHARE, LINE_HEIGHT, measure, wordingOf, type Measured, type Wording } from "./letters";
import type { Head, ImageRecord, InkRecord, LineRecord, PenRecord, ShapeRecord } from "./records";
import { labelPlace, lengthOf, trimmed } from "./routes";
import { boxAround, isLine, type Points } from "./shapes";
import { hatching, isDot, outlinePath, penPath } from "./sketch";

type Context = CanvasRenderingContext2D;

export interface Brush {
  readonly palette: Palette;
  readonly dark: boolean;
  /** Pixels for one unit. Far out, thin things get simpler. */
  readonly zoom: number;
  readonly routeOf: (line: LineRecord) => Points;
  /** It can still be loading. */
  readonly pictureOf: (src: string) => HTMLImageElement;
  /** Its text is in the editor now. */
  readonly editing: string | null;
}

/** The saved palette, with a name for each. The third is what a dark board shows instead. */
export const COLOURS: ReadonlyArray<readonly [color: string, name: string, onDark?: string]> = [
  ["#1d1d1d", "Black"],
  ["#9fa8b2", "Grey"],
  ["#e085f4", "Light violet"],
  ["#ae3ec9", "Violet", "#c768de"],
  ["#4263eb", "Blue", "#7089f5"],
  ["#4dabf7", "Light blue"],
  ["#f5aa46", "Yellow"],
  ["#e86815", "Orange", "#f38440"],
  ["#099268", "Green", "#2bb38a"],
  ["#4cb05e", "Light green"],
  ["#ff7373", "Light red"],
  ["#e03131", "Red", "#f05a5a"],
];
const NOTE_YELLOW = "#ffeda0";
const NOTE_TEXT = "#1d1d1d";

const channels = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? [1, 3, 5].map((from) => parseInt(color.slice(from, from + 2), 16)) : null);
const css = (parts: ReadonlyArray<number>) => `rgb(${parts.map(Math.round).join(" ")})`;
const isGrey = (parts: ReadonlyArray<number>) => Math.max(...parts) - Math.min(...parts) < 28;

/** The saved colour as this board shows it, so that black ink does not vanish on a dark one. */
export function shownColor(color: string, dark: boolean): string {
  const parts = channels(color);
  if (parts && isGrey(parts)) {
    const lightness = (Math.max(...parts) + Math.min(...parts)) / 510;
    if (dark ? lightness < 0.42 : lightness > 0.72) return css(parts.map((part) => 255 - part));
  }
  return (dark && COLOURS.find(([known]) => known === color)?.[2]) || color;
}

/** What the text of a drawing is written in. */
export const textColor = ({ kind, color }: InkRecord, dark: boolean) => (kind === "note" ? NOTE_TEXT : shownColor(color, dark));

function noteColor(color: string): string {
  const parts = channels(color);
  return !parts || isGrey(parts) ? NOTE_YELLOW : css(parts.map((part) => part * 0.4 + 255 * 0.6));
}

/** Records are never changed in place, so what was made for one stays right for as long as it lives. */
function kept<R extends InkRecord, T>(make: (record: R) => T): (record: R) => T {
  const made = new WeakMap<R, T>();
  return (record) => {
    const known = made.get(record) ?? make(record);
    made.set(record, known);
    return known;
  };
}

const penArt = kept((record: PenRecord) => penPath(record, record.stroke !== "rough" || record.highlight === true));
const middleArt = kept((record: PenRecord) => penPath(record, true));
const boxArt = kept((record: ShapeRecord | ImageRecord) => {
  const isRough = record.kind !== "image" && record.kind !== "note" && record.stroke === "rough";
  return { outline: outlinePath(record, isRough), second: isRough ? outlinePath(record, true, 1) : null };
});
const hatchArt = kept(hatching);
const wordArt = kept((record: InkRecord): { readonly wording: Wording; readonly measured: Measured } | null => {
  const wording = wordingOf(record);
  return wording?.text ? { wording, measured: measure(wording) } : null;
});

/** Sets the pen for a line, never thinner than a screen can show. */
function pen(context: Context, { size, stroke = "clean" }: { readonly size: number; readonly stroke?: InkRecord["stroke"] }, color: string, zoom: number) {
  context.strokeStyle = color;
  context.lineWidth = Math.max(size, 0.8 / zoom);
  context.lineCap = stroke === "dash" ? "butt" : "round";
  context.lineJoin = "round";
  context.setLineDash(stroke === "dash" ? [size * 2.6, size * 2.6] : stroke === "dot" ? [0, size * 2.5] : []);
}

function paintPen(context: Context, record: PenRecord, { dark, zoom }: Brush) {
  const color = shownColor(record.color, dark);
  context.fillStyle = color;
  if (isDot(record)) return context.fill(penArt(record));
  if (record.highlight) {
    context.globalAlpha *= 0.32;
    pen(context, { size: record.size * 6 }, color, zoom);
    return context.stroke(penArt(record));
  }
  if (record.stroke === "rough" && record.size * zoom >= 1) return context.fill(penArt(record));
  pen(context, record, color, zoom);
  context.stroke(middleArt(record));
}

function paintWords(context: Context, record: InkRecord, middle: Point, { dark, editing, zoom }: Brush) {
  const words = wordArt(record);
  if (!words || editing === record.id) return;
  const { wording, measured } = words;
  const room = record.kind === "text" ? record.w : (wording.width ?? measured.w);
  const share = LEFT_SHARE[wording.align];
  const step = wording.font * LINE_HEIGHT;
  const top = middle.y - measured.h / 2;
  context.fillStyle = textColor(record, dark);
  if (wording.font * zoom < 3) {
    context.globalAlpha *= 0.35;
    measured.lines.forEach((line, index) => {
      const w = Math.min(measured.w, line.length * wording.font * 0.5);
      context.fillRect(middle.x + (room - w) * share - room / 2, top + (index + 0.3) * step, w, step * 0.4);
    });
    return;
  }
  context.font = fontOf(wording);
  context.textAlign = wording.align;
  measured.lines.forEach((line, index) => context.fillText(line, middle.x + (share - 0.5) * room, top + index * step + measured.foot));
}

function paintNote(context: Context, record: ShapeRecord, zoom: number) {
  context.save();
  const scale = Math.abs(context.getTransform().a);
  context.shadowColor = "rgb(0 0 0 / 0.22)";
  context.shadowBlur = zoom < 0.3 ? 0 : 10 * scale;
  context.shadowOffsetY = 3 * scale;
  context.fillStyle = noteColor(record.color);
  context.fill(boxArt(record).outline);
  context.restore();
}

function paintShape(context: Context, record: ShapeRecord, { palette, dark, zoom }: Brush) {
  const { outline, second } = boxArt(record);
  const color = shownColor(record.color, dark);
  const alpha = context.globalAlpha;
  if (record.fill === "paper" || record.fill === "solid") {
    context.globalAlpha = record.fill === "solid" ? alpha * 0.25 : alpha;
    context.fillStyle = record.fill === "solid" ? color : palette.card;
    context.fill(outline);
  } else if (record.fill !== "none") {
    context.save();
    context.clip(outline);
    context.globalAlpha = alpha * 0.4;
    pen(context, { size: 1.2 }, color, zoom);
    context.stroke(hatchArt(record));
    context.restore();
  }
  context.globalAlpha = alpha;
  pen(context, record, color, zoom);
  context.stroke(outline);
  if (second && zoom >= 0.15) {
    context.globalAlpha = alpha * 0.45;
    pen(context, { size: record.size * 0.6 }, color, zoom);
    context.stroke(second);
    context.globalAlpha = alpha;
  }
}

function paintImage(context: Context, { src, w, h, flipX, flipY }: ImageRecord, { palette, pictureOf }: Brush) {
  const picture = pictureOf(src);
  if (picture.naturalWidth === 0) {
    context.globalAlpha *= 0.12;
    context.fillStyle = palette.fg;
    return context.fillRect(0, 0, w, h);
  }
  context.translate(flipX ? w : 0, flipY ? h : 0);
  context.scale(flipX ? -1 : 1, flipY ? -1 : 1);
  context.drawImage(picture, 0, 0, w, h);
}

const circle: Points = Array.from({ length: 24 }, (_, index) => ({ x: 0.36 * Math.cos((index * Math.PI) / 12) - 0.36, y: 0.36 * Math.sin((index * Math.PI) / 12) }));
/** Each head with the length 1, its tip at 0 and pointing right. `cut` is how much of the line it takes the place of. */
const HEAD: Readonly<Record<Exclude<Head, "none">, { readonly points: Points; readonly solid?: true; readonly cut: number }>> = {
  arrow: { points: [{ x: -1, y: -0.5 }, { x: 0, y: 0 }, { x: -1, y: 0.5 }], cut: 0 },
  triangle: { points: [{ x: -1, y: -0.5 }, { x: 0, y: 0 }, { x: -1, y: 0.5 }], solid: true, cut: 0.9 },
  inverted: { points: [{ x: 0, y: -0.5 }, { x: -1, y: 0 }, { x: 0, y: 0.5 }], cut: 1 },
  diamond: { points: [{ x: 0, y: 0 }, { x: -0.5, y: -0.36 }, { x: -1, y: 0 }, { x: -0.5, y: 0.36 }], solid: true, cut: 0.9 },
  square: { points: [{ x: 0, y: -0.36 }, { x: -0.72, y: -0.36 }, { x: -0.72, y: 0.36 }, { x: 0, y: 0.36 }], solid: true, cut: 0.7 },
  dot: { points: circle, solid: true, cut: 0.6 },
  bar: { points: [{ x: 0, y: -0.5 }, { x: 0, y: 0.5 }], cut: 0 },
};

/** A head at the last point of a route. */
function paintHead(context: Context, head: Head, route: Points, length: number) {
  if (head === "none") return;
  const { points, solid } = HEAD[head];
  const tip = route.at(-1)!;
  const back = trimmed(route, 0, length).at(-1)!;
  const angle = Math.atan2(tip.y - back.y, tip.x - back.x);
  const [cos, sin] = [Math.cos(angle) * length, Math.sin(angle) * length];
  context.beginPath();
  for (const { x, y } of points) context.lineTo(tip.x + x * cos - y * sin, tip.y + x * sin + y * cos);
  if (solid) {
    context.closePath();
    context.fill();
  }
  context.stroke();
}

/** Paints only outside of the label of a line. */
function leaveGap(context: Context, route: Points, { w, h }: Measured) {
  const { x, y } = labelPlace(route);
  const reach = boxAround(route);
  const clip = new Path2D();
  clip.rect(reach.x - 99, reach.y - 99, reach.w + 198, reach.h + 198);
  clip.rect(x - w / 2 - 6, y - h / 2, w + 12, h);
  context.clip(clip, "evenodd");
}

function paintLine(context: Context, record: LineRecord, brush: Brush) {
  const { kind, size, startHead, endHead } = record;
  const route = brush.routeOf(record);
  const color = shownColor(record.color, brush.dark);
  const length = Math.min(9 + 1.8 * size, lengthOf(route) * 0.45);
  const [start, end] = kind === "line" ? (["none", "none"] as const) : [startHead, endHead];
  const cutOf = (head: Head) => (head === "none" ? 0 : HEAD[head].cut * length);
  const words = wordArt(record);

  context.save();
  if (words) leaveGap(context, route, words.measured);
  context.beginPath();
  for (const { x, y } of trimmed(route, cutOf(start), cutOf(end))) context.lineTo(x, y);
  pen(context, record, color, brush.zoom);
  context.stroke();
  pen(context, { size }, color, brush.zoom);
  context.fillStyle = color;
  paintHead(context, start, route.toReversed(), length);
  paintHead(context, end, route, length);
  context.restore();
  paintWords(context, record, labelPlace(route), brush);
}

/** `context` counts in board units. What it had as its opacity is multiplied in. */
export function paintRecord(context: Context, record: InkRecord, brush: Brush) {
  context.save();
  context.globalAlpha *= record.opacity;
  if (record.kind === "pen") paintPen(context, record, brush);
  else if (isLine(record)) paintLine(context, record, brush);
  else {
    const middle = middleOf(record);
    context.translate(middle.x, middle.y);
    context.rotate(record.angle);
    context.translate(-record.w / 2, -record.h / 2);
    if (record.kind === "image") paintImage(context, record, brush);
    else if (record.kind === "note") paintNote(context, record, brush.zoom);
    else if (record.kind !== "text") paintShape(context, record, brush);
    paintWords(context, record, { x: record.w / 2, y: record.h / 2 }, brush);
  }
  context.restore();
}

/** How far a drawing reaches beyond its points, for its line, its heads, its shadow or the label of a line. */
export function marginOf(record: InkRecord): number {
  if (record.kind === "pen" && record.highlight) return record.size * 3;
  return 12 + 2 * record.size + (isLine(record) && record.text ? 130 : 0);
}
