// What can be done to drawings without dragging them: making, removing, copying, grouping, ordering, styling and writing.
import { around, middleOf } from "../geometry";
import type { Point } from "../types";
import { byOrder, idsOf, NO_DRAFT, type Drawings, type InkState, type Tool } from "./drawings";
import { fitted, LINE_HEIGHT, LONGEST, sizeNear } from "./letters";
import { STYLE_KEY, type InkRecord, type LineRecord, type Look, type Style, type TextRecord } from "./records";
import { isLine, isText, shifted } from "./shapes";

type Records = ReadonlyArray<InkRecord>;

/** The selected drawings from the back to the front. */
export const chosen = ({ records, selected }: InkState): Records => [...selected].flatMap((id) => records.get(id) ?? []).sort(byOrder);
export const unlocked = (records: Records) => records.filter(({ locked }) => !locked);
const freeOf = (ink: Drawings) => unlocked(chosen(ink.state()));

/** Pens and the eraser are used many times in a row. */
const STAYS: ReadonlySet<Tool> = new Set(["pen", "highlight", "erase", "hand", "select"]);
/** The tool after one use. */
const nextTool = ({ tool, keeps }: InkState): Tool => (keeps || STAYS.has(tool) ? tool : "select");

type New<T extends InkRecord> = Omit<T, "id" | "order" | "seed" | keyof Look>;

/** A new drawing in the chosen style, in front of everything. */
export function created<T extends InkRecord>(ink: Drawings, fields: New<T>): T {
  const { family, align, textFamily, textAlign, font, ...look } = ink.state().style;
  const seed = Math.ceil(Math.random() * 2 ** 31);
  return { ...look, ...fields, id: crypto.randomUUID(), order: ink.top(), seed } as unknown as T;
}

/** Text on its own, with the middle of its first line beside a point. With a width its lines break there. */
export function newText(ink: Drawings, at: Point, width: number | null, text = ""): TextRecord {
  const { font, textFamily: family, textAlign: align } = ink.state().style;
  const box = { x: at.x, y: at.y - (font * LINE_HEIGHT) / 2, w: width ?? 0, h: 0 };
  return fitted(created<TextRecord>(ink, { kind: "text", ...box, angle: 0, text, font, family, align, wrap: width !== null }));
}

/** Stores a new drawing, and selects it unless the tool stays. */
export function placed(ink: Drawings, record: InkRecord) {
  const tool = nextTool(ink.state());
  ink.commit([record], tool === "select" ? { tool, selected: new Set([record.id]) } : {});
}

/** Without what is going away, its arrows stay where they ended. */
export function released<T extends InkRecord>(ink: Drawings, record: T, isGone: (id: string) => boolean): T {
  if (!isLine(record)) return record;
  const [start, end] = [record.start, record.end].map((id) => (id !== null && isGone(id) ? null : id)) as [string | null, string | null];
  return start === record.start && end === record.end ? record : { ...ink.rested(record), start, end };
}

export function remove(ink: Drawings, wanted: Records) {
  const gone = idsOf(unlocked(wanted));
  const lines = ink.attached().filter(({ id }) => !gone.has(id));
  const loose = lines.map((line) => released(ink, line, (id) => gone.has(id))).filter((line, index) => line !== lines[index]);
  ink.commit(loose, {}, { gone });
}

/** Copies in front of everything. They stay attached to cards and to what is copied with them. */
export function copied(ink: Drawings, records: Records): Records {
  const stored = ink.state().records;
  const ids = new Map(records.map(({ id }) => [id, crypto.randomUUID() as string]));
  const groups = new Map(records.flatMap(({ group }) => (group ? [[group, crypto.randomUUID() as string]] : [])));
  const targetOf = (id: string | null) => (id === null ? null : (ids.get(id) ?? (stored.has(id) ? null : id)));
  const top = ink.top();
  return records.map((record, index) => {
    const own = { id: ids.get(record.id)!, order: top + index, locked: false, group: record.group ? groups.get(record.group)! : null };
    return isLine(record) ? { ...ink.rested(record), ...own, start: targetOf(record.start), end: targetOf(record.end) } : { ...record, ...own };
  });
}

/** Stores new drawings and selects them. */
export const add = (ink: Drawings, records: Records) => ink.commit(records, { selected: idsOf(records), tool: "select" });

export const duplicate = (ink: Drawings) => add(ink, copied(ink, chosen(ink.state())).map((record) => shifted(record, 22, 22)));

/** What was copied last, and what the system's clipboard got for it. */
let clipboard: { readonly records: Records; readonly text: string } | null = null;
export const hasCopy = () => clipboard !== null;

/** Returns the text for the system's clipboard, or null when nothing is selected. */
export function copy(ink: Drawings): string | null {
  const records = chosen(ink.state()).map(ink.rested);
  if (records.length === 0) return null;
  const words = records.flatMap((record) => ("text" in record && record.text ? [record.text] : [])).join("\n");
  clipboard = { records, text: words || (records.length === 1 ? "A drawing" : `${records.length} drawings`) };
  return clipboard.text;
}

/** Puts the copies around a point. Another text in the system's clipboard is newer and becomes a drawing of its own. */
export function paste(ink: Drawings, at: Point, text: string | null) {
  if (text !== null && text !== clipboard?.text) {
    const words = text.replaceAll("\r\n", "\n").slice(0, LONGEST);
    const free = newText(ink, at, null, words);
    const record = free.w > 640 ? newText(ink, at, 640, words) : free;
    if (words.trim()) add(ink, [{ ...record, x: at.x - record.w / 2, y: at.y - record.h / 2 }]);
    return;
  }
  if (!clipboard) return;
  const middle = middleOf(around(clipboard.records.map(ink.boxOfRecord))!);
  add(ink, copied(ink, clipboard.records).map((record) => shifted(record, at.x - middle.x, at.y - middle.y)));
}

export const selectAll = (ink: Drawings) => ink.set({ tool: "select", selected: idsOf(unlocked([...ink.state().records.values()])) });

const isGroup = (records: Records) => records.length > 1 && Boolean(records[0]!.group) && records.every(({ group }) => group === records[0]!.group);
export const isGrouped = (ink: Drawings) => isGroup(chosen(ink.state()));

export function group(ink: Drawings, together: boolean) {
  const id = together ? crypto.randomUUID() : null;
  ink.commit(freeOf(ink).map((record) => ({ ...record, group: id })));
}

export const lock = (ink: Drawings, locked: boolean) => ink.commit(chosen(ink.state()).map((record) => ({ ...record, locked })));

export function reorder(ink: Drawings, front: boolean) {
  const records = freeOf(ink);
  const lowest = [...ink.state().records.values()].reduce((least, { order }) => Math.min(least, order), 0);
  const first = front ? ink.top() : Math.floor(lowest) - records.length;
  ink.commit(records.map((record, index) => ({ ...record, order: first + index })));
}

/** Several presses in a row are one step to undo. */
export function nudge(ink: Drawings, dx: number, dy: number) {
  const records = freeOf(ink);
  const ids = idsOf(records);
  const next = records.map((record) => shifted(released(ink, record, (id) => !ids.has(id)), dx, dy));
  ink.commit(next, {}, { series: `nudge ${[...ids].join()}` });
}

/** What the panel can change. Text on its own has a size, a font and a side of its own in the saved style. */
export type Choices = Omit<Style, "font" | "textFamily" | "textAlign">;

const LINE_STYLE = ["color", "opacity", "size", "stroke"] as const;
/** What each kind can take from the panel. The rest leaves it alone. */
const TAKES: Readonly<Record<string, ReadonlyArray<keyof Choices>>> = {
  pen: LINE_STYLE,
  line: [...LINE_STYLE, "route"],
  arrow: [...LINE_STYLE, "route", "startHead", "endHead"],
  rect: [...LINE_STYLE, "fill", "corners", "family", "align"],
  note: ["color", "opacity", "size", "family", "align"],
  text: ["color", "opacity", "size", "family", "align"],
  image: ["opacity"],
};
export const takes = (kind: string) => TAKES[kind] ?? [...LINE_STYLE, "fill", "family", "align"];

/** The kinds of drawing that the panel is about: the edited one, the selected ones, or what the tool makes. */
export function kindsOf({ draft, editing, selected, records, tool }: InkState): ReadonlyArray<string> {
  if (editing) return [draft.records.get(editing)!.kind];
  if (selected.size > 0) return [...new Set([...selected].flatMap((id) => records.get(id)?.kind ?? []))];
  if (tool === "hand" || tool === "erase") return [];
  return [tool === "select" ? "rect" : tool === "highlight" ? "pen" : tool];
}

/** The style that the panel shows: of the text being edited, else of the lowest selected drawing, else of the next one. */
export function choicesOf(state: InkState): Choices {
  const { draft, editing, style: next, tool } = state;
  const record = editing ? draft.records.get(editing) : chosen(state)[0];
  const isWords = record ? isText(record) : tool === "text";
  const forNext = isWords ? { ...next, family: next.textFamily, align: next.textAlign } : next;
  const { color, opacity, size, stroke, fill, corners, route, startHead, endHead, family, align, font } = { ...forNext, ...record };
  // The panel shows the closest of what it offers.
  const [near] = isWords ? sizeNear(font, 1) : sizeNear(size);
  return { color, opacity, size: near, stroke, fill: fill === "cross-hatch" ? "hachure" : fill, corners, route, startHead, endHead, family, align };
}

function restyled(record: InkRecord, change: Partial<Choices>): InkRecord {
  const fits = takes(record.kind).filter((name) => name in change);
  if (fits.length === 0) return record;
  const font = isText(record) && change.size ? { size: record.size, font: sizeNear(change.size)[1] } : {};
  return fitted({ ...record, ...Object.fromEntries(fits.map((name) => [name, change[name]])), ...font });
}

/** The change as the style for the next text on its own. */
const forText = ({ size, family, align, ...rest }: Partial<Choices>): Partial<Style> => ({
  ...rest,
  ...(size ? { font: sizeNear(size)[1] } : {}),
  ...(family ? { textFamily: family } : {}),
  ...(align ? { textAlign: align } : {}),
});

/** Changes the text being edited or every selected drawing, and the next one to be drawn. */
export function restyle(ink: Drawings, change: Partial<Choices>) {
  const { draft, editing, style: old } = ink.state();
  const kinds = kindsOf(ink.state());
  const style = { ...old, ...(kinds.includes("text") ? forText(change) : {}), ...(kinds.some((kind) => kind !== "text") ? change : {}) };
  ink.set({ style });
  try {
    localStorage.setItem(STYLE_KEY, JSON.stringify(style));
  } catch {
    // No room left. The next visit starts with the style before this one.
  }
  if (editing) return ink.show([...draft.records.values()].map((record) => restyled(record, change)));
  const records = freeOf(ink);
  const changed = records.map((record) => restyled(record, change)).filter((record, index) => record !== records[index]);
  // The slider sends many changes, and all of them are one step.
  const series = change.opacity === undefined ? null : `opacity ${[...idsOf(changed)].join()}`;
  if (changed.length > 0) ink.commit(changed, {}, { series });
}

/** Opens the editor over a text or a label. `record` can be one that is not stored yet. */
export function edit(ink: Drawings, record: InkRecord) {
  if (record.kind === "pen" || record.kind === "image" || record.locked) return;
  ink.set({ editing: record.id, selected: new Set(), draft: { ...NO_DRAFT, records: new Map([[record.id, record]]) } });
}

export function write(ink: Drawings, text: string) {
  const { draft, editing } = ink.state();
  const record = draft.records.get(editing!);
  if (record) ink.show([fitted({ ...record, text } as InkRecord)]);
}

/** Keeps the text. A text of its own with nothing in it goes away. */
export function endText(ink: Drawings) {
  const { draft, editing, records } = ink.state();
  const record = editing === null ? undefined : draft.records.get(editing);
  if (!record) return;
  const stored = records.get(record.id);
  const isEmpty = isText(record) && !record.text.trim();
  ink.set({ editing: null, draft: NO_DRAFT });
  if (!isEmpty && record !== stored) return placed(ink, record);
  ink.set({ tool: nextTool(ink.state()) });
  if (isEmpty && stored) remove(ink, [stored]);
}
