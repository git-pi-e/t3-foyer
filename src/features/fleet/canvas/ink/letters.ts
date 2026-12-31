// How large text is and where its lines break.
import type { Align, Family, InkRecord } from "./records";
import { isLine, isText, reboxed } from "./shapes";

const FONTS: Readonly<Record<Family, string>> = {
  draw: '"Bradley Hand", "Segoe Print", "Chalkboard SE", "Comic Sans MS", cursive',
  sans: "ui-sans-serif, system-ui, sans-serif",
  serif: "ui-serif, Georgia, serif",
  mono: "ui-monospace, Menlo, Consolas, monospace",
};
export const LINE_HEIGHT = 1.3;
export const LONGEST = 8_000;
/** The four sizes of a line, each with its size of text. */
const SIZES: ReadonlyArray<readonly [size: number, font: number]> = [
  [2, 18],
  [3.5, 24],
  [5, 32],
  [7, 44],
];
/** The room around the text of a sticky note, above and below. */
const NOTE_ROOM = 28;
/** How much of the free width lies left of the text. */
export const LEFT_SHARE = { left: 0, center: 0.5, right: 1 } as const;

export const fontOf = ({ family, font }: Pick<Wording, "family" | "font">) => `500 ${font}px ${FONTS[family]}`;
/** The closest of the four, because old records have sizes between them. `by` is 0 for the size of a line and 1 for one of text. */
export const sizeNear = (wanted: number, by: 0 | 1 = 0) => SIZES.reduce((best, entry) => (Math.abs(entry[by] - wanted) < Math.abs(best[by] - wanted) ? entry : best));

/** Text on its own or a label, ready to be measured. */
export interface Wording {
  readonly text: string;
  readonly family: Family;
  readonly align: Align;
  readonly font: number;
  /** Lines break here. Null lets them grow. */
  readonly width: number | null;
}

/** Null for a stroke or picture, which has no text. */
export function wordingOf(record: InkRecord): Wording | null {
  if (record.kind === "pen" || record.kind === "image") return null;
  const { text, family } = record;
  if (isText(record)) return { text, family, align: record.align, font: record.font, width: record.wrap ? record.w : null };
  const [, font] = sizeNear(record.size);
  if (isLine(record)) return { text, family, align: "center", font: font * 0.78, width: 260 };
  const share = record.kind === "rect" || record.kind === "note" ? 0.9 : 0.66;
  return { text, family, align: record.align, font, width: Math.max(24, record.w * share) };
}

export interface Measured {
  readonly lines: ReadonlyArray<string>;
  readonly w: number;
  readonly h: number;
  /** From the top of a line down to the foot of its letters, where a text field also puts it. */
  readonly foot: number;
}

/** How many letters fit, and at least one. It halves the rest each time, because one line can have thousands. */
function fitting(letters: ReadonlyArray<string>, fits: (text: string) => boolean): number {
  let [least, most] = [1, letters.length];
  while (least < most) {
    const count = Math.ceil((least + most) / 2);
    if (fits(letters.slice(0, count).join(""))) least = count;
    else most = count - 1;
  }
  return least;
}

/** Breaks between words, and a word that is too long between its letters. */
export function broken(text: string, fits: (text: string) => boolean): ReadonlyArray<string> {
  const lines: string[] = [];
  let line = "";
  for (const word of text.match(/\s*\S+|\s+$/g) ?? []) {
    if (fits(line + word)) {
      line += word;
      continue;
    }
    if (line) lines.push(line);
    let letters = [...word.trimStart()];
    while (letters.length > 1 && !fits(letters.join(""))) {
      const count = fitting(letters, fits);
      lines.push(letters.slice(0, count).join(""));
      letters = letters.slice(count);
    }
    line = letters.join("");
  }
  return [...lines, line];
}

let ruler: CanvasRenderingContext2D | null = null;

export function measure(wording: Wording): Measured {
  const { width, font } = wording;
  ruler ??= document.createElement("canvas").getContext("2d")!;
  ruler.font = fontOf(wording);
  const widthOf = (text: string) => ruler!.measureText(text).width;
  const lines = wording.text.split("\n").flatMap((line) => (width === null ? [line] : broken(line, (text) => widthOf(text) <= width)));
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = ruler.measureText("");
  return {
    lines,
    w: Math.max(font / 2, ...lines.map(widthOf)),
    h: lines.length * font * LINE_HEIGHT,
    foot: (font * LINE_HEIGHT + up - down) / 2,
  };
}

/** Text takes the size of its lines and keeps its left edge, middle or right edge. A sticky note grows with its label. */
export function fitted<T extends InkRecord>(record: T): T;
export function fitted(record: InkRecord): InkRecord {
  if (record.kind === "note" && record.text) {
    const h = measure(wordingOf(record)!).h + 2 * NOTE_ROOM;
    return h > record.h ? reboxed(record, { ...record, h }) : record;
  }
  if (!isText(record)) return record;
  const { w: longest, h } = measure(wordingOf(record)!);
  const w = record.wrap ? record.w : Math.ceil(longest);
  return reboxed(record, { x: record.x + (record.w - w) * LEFT_SHARE[record.align], y: record.y, w, h });
}
