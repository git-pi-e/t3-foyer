// What a press and a drag do with each tool.
import { boxOf, moved } from "../geometry";
import type { Box, Point } from "../types";
import { idsOf, type Drawings, type Tool } from "./drawings";
import { chosen, copied, created, edit, endText, newText, placed, released, remove, unlocked } from "./edits";
import type { InkRecord, LineRecord, PenRecord, ShapeRecord } from "./records";
import { attachedEnd, cursorOf, grab, handleAt, targetAt, type Gesture, type Pointer } from "./selection";
import { between, boxAround, distance, dotAt, isHollow, isInside, isText, shifted, stepped, touches } from "./shapes";
import { snapped } from "./snap";

/** A stroke goes on as a second one of the same group after this many points. */
const MOST_POINTS = 6_000;
/** Pixels before a press counts as a drag. */
const DRAG = 3;

const zoomOf = (ink: Drawings) => ink.canvas.camera.view().z;
const isDrag = (from: Pointer, to: Pointer) => distance(from.screen, to.screen) >= DRAG;

function drawing(ink: Drawings, from: Pointer, highlight: boolean): Gesture {
  const make = (points: ReadonlyArray<Point>): PenRecord => created<PenRecord>(ink, { kind: "pen", points, ...boxAround(points), ...(highlight ? { highlight } : {}) });
  /** Earlier parts of a very long stroke. */
  const parts: PenRecord[] = [];
  let points: Point[] = [from.at];
  /** The end of a straight stretch while Shift is held. */
  let straight: Point | null = null;
  let record = make(points);
  const update = () => {
    const all = straight ? [...points, straight] : [...points];
    record = { ...record, points: all, ...boxAround(all) };
    ink.show([...parts, record]);
  };
  const goOn = () => {
    const group = record.group ?? crypto.randomUUID();
    parts.push({ ...record, group });
    points = points.slice(-1);
    record = { ...make(points), order: record.order + 1, group };
  };
  update();
  return {
    still: true,
    move: (_, trail) => {
      for (const { at, shift } of trail) {
        if (shift) {
          straight = stepped(points.at(-1)!, at);
          continue;
        }
        if (straight) points.push(straight);
        straight = null;
        if (distance(points.at(-1)!, at) * zoomOf(ink) >= 0.75) points.push(at);
      }
      update();
      if (points.length >= MOST_POINTS) goOn();
    },
    end: () => ink.commit([...parts, record]),
  };
}

function erasing(ink: Drawings, from: Pointer): Gesture {
  const erased = new Set<string>();
  let last = from.at;
  const rub = (at: Point) => {
    const before = erased.size;
    // Every few pixels along the way, so that a quick move misses nothing.
    const steps = Math.max(1, Math.ceil((distance(last, at) * zoomOf(ink)) / 4));
    for (let step = 1; step <= steps; step += 1) {
      const record = ink.hit(between(last, at, step / steps));
      if (record) for (const id of ink.withGroups([record.id])) if (!ink.state().records.get(id)?.locked) erased.add(id);
    }
    last = at;
    if (erased.size > before) ink.show([], { erased: new Set(erased) });
  };
  rub(from.at);
  return {
    still: true,
    move: (_, trail) => trail.forEach(({ at }) => rub(at)),
    end: () => remove(ink, [...erased].map((id) => ink.state().records.get(id)!)),
  };
}

function shaping(ink: Drawings, from: Pointer, kind: Extract<Tool, ShapeRecord["kind"]>): Gesture {
  const { family, align } = ink.state().style;
  const blank = created<ShapeRecord>(ink, { kind, ...from.at, w: 0, h: 0, angle: 0, text: "", family, align });
  let record = blank;
  return {
    move: (to) => {
      const snap = snapped(ink, to, dotAt(to.at));
      let [dx, dy] = [to.at.x + snap.dx - from.at.x, to.at.y + snap.dy - from.at.y];
      if (to.shift) {
        const side = Math.max(Math.abs(dx), Math.abs(dy));
        [dx, dy] = [side * (Math.sign(dx) || 1), side * (Math.sign(dy) || 1)];
      }
      const start = to.alt ? moved(from.at, -dx, -dy) : from.at;
      record = { ...blank, ...boxOf(start, moved(from.at, dx, dy)) };
      ink.show([record], { guides: snap.guides });
    },
    end: () => {
      const side = kind === "note" ? 200 : 120;
      const isClick = Math.max(record.w, record.h) * zoomOf(ink) < 6;
      const done = isClick ? { ...blank, ...moved(from.at, -side / 2, -side / 2), w: side, h: side } : record;
      const { keeps } = ink.state();
      placed(ink, done);
      if (kind === "note" && !keeps) edit(ink, done);
    },
  };
}

function connecting(ink: Drawings, from: Pointer, kind: "arrow" | "line"): Gesture {
  const start = from.command ? null : targetAt(ink, from.at);
  const blank = created<LineRecord>(ink, { kind, a: from.at, b: from.at, bends: [], start, end: null, text: "", family: "draw" });
  let line = blank;
  ink.show([], { target: start });
  return {
    move: (to) => {
      line = attachedEnd(ink, blank, "end", to);
      ink.show([line], { target: line.end ?? start });
    },
    end: () => {
      if (distance(line.a, line.b) * zoomOf(ink) < DRAG) return ink.drop();
      placed(ink, ink.rested(line));
    },
  };
}

function writing(ink: Drawings, from: Pointer): Gesture {
  const old = ink.hit(from.at);
  let box = dotAt(from.at);
  return {
    move: (to) => {
      box = boxOf(from.at, to.at);
      ink.show([], { box });
    },
    end: () => {
      const isWide = box.w > 2 * ink.state().style.font;
      if (old && isText(old)) edit(ink, old);
      else edit(ink, isWide ? newText(ink, { x: box.x, y: from.at.y }, box.w) : newText(ink, from.at, null));
    },
  };
}

/** Moves drawings on their own, or together with selected cards. */
function moving(ink: Drawings, from: Pointer, onClick: () => void): Gesture {
  const { actions, store } = ink.canvas;
  const records = unlocked(chosen(ink.state()));
  const ids = idsOf(records);
  const cards = store.get().ui.selected;
  const mixed = cards.size > 0 ? actions.move(cards, ids) : null;
  // An arrow lets go of what stays behind.
  const loose = records.map((record) => released(ink, record, (id) => !ids.has(id)));
  const box = records.length > 0 ? boxAround(records.flatMap(ink.pathOf)) : dotAt(from.at);
  let copies: ReadonlyArray<InkRecord> | null = null;
  let shown: ReadonlyArray<InkRecord> = [];
  let by: Point = { x: 0, y: 0 };
  let started = false;
  return {
    move: (to) => {
      started ||= isDrag(from, to);
      if (!started) return;
      by = { x: to.at.x - from.at.x, y: to.at.y - from.at.y };
      if (to.shift) by = Math.abs(by.x) > Math.abs(by.y) ? { ...by, y: 0 } : { ...by, x: 0 };
      const snap = snapped(ink, to, moved(box, by.x, by.y), records);
      by = moved(by, snap.dx, snap.dy);
      if (mixed) return mixed.by(by.x, by.y);
      if (to.alt) copies ??= copied(ink, records);
      shown = to.alt ? copies! : loose;
      ink.show(shown, { moved: idsOf(shown), by, guides: snap.guides });
    },
    end: () => {
      if (started && mixed) mixed.drop();
      else if (started) ink.commit(shown.map((record) => shifted(record, by.x, by.y)), { selected: idsOf(shown) });
      else onClick();
    },
    ...(mixed ? { cancel: mixed.cancel } : {}),
  };
}

/** The unlocked drawings that a box touches, with their groups. */
export const inBox = (ink: Drawings, box: Box): ReadonlySet<string> =>
  ink.withGroups(ink.near(box).filter((record) => !record.locked && touches(record, ink.pathOf(record), box)).map(({ id }) => id));

/** A box takes every drawing, card and tile that it touches. A press without a drag takes the empty shape around it, or nothing. */
function boxing(ink: Drawings, from: Pointer): Gesture {
  const { stage, store } = ink.canvas;
  const [oldInk, oldCards] = from.shift ? [ink.state().selected, store.get().ui.selected] : [new Set<string>(), new Set<string>()];
  let started = false;
  choose(ink, oldInk, oldCards);
  return {
    move: (to) => {
      started ||= isDrag(from, to);
      if (!started) return;
      const box = boxOf(from.at, to.at);
      ink.show([], { box });
      choose(ink, new Set([...oldInk, ...inBox(ink, box)]), new Set([...oldCards, ...stage.within(box)]));
    },
    end: () => {
      ink.drop();
      const around = started ? null : ink.hit(from.at, { inside: true });
      if (around) choose(ink, ink.withGroups([...oldInk, around.id]), oldCards);
    },
    cancel: () => choose(ink, oldInk, oldCards),
  };
}

/** Selects these drawings and cards, and nothing else. */
function choose(ink: Drawings, drawings: ReadonlySet<string>, cards: ReadonlySet<string> = new Set()) {
  ink.set({ selected: drawings });
  const { selected } = ink.canvas.store.get().ui;
  if (cards.size !== selected.size || [...cards].some((id) => !selected.has(id))) ink.canvas.actions.select(cards);
}

/** What a drag with the select tool would take along: a drawing, or true for a selected card. */
function under(ink: Drawings, { at }: Pointer): InkRecord | boolean {
  const inside = chosen(ink.state()).find((record) => isHollow(record) && isInside(at, ink.pathOf(record)));
  const record = ink.hit(at) ?? inside;
  if (record) return record;
  const card = ink.canvas.stage.at(at);
  return card !== null && ink.canvas.store.get().ui.selected.has(card);
}

function selecting(ink: Drawings, from: Pointer): Gesture | null {
  const handle = handleAt(ink, from);
  if (handle) return grab(ink, handle, from);
  const found = under(ink, from);
  if (found === false) return boxing(ink, from);
  if (found === true) return moving(ink, from, () => {});

  const { selected } = ink.state();
  const own = ink.withGroups([found.id]);
  if (from.shift) {
    ink.set({ selected: new Set(selected.has(found.id) ? [...selected].filter((id) => !own.has(id)) : [...selected, ...own]) });
    return null;
  }
  if (!selected.has(found.id)) choose(ink, own);
  return moving(ink, from, () => choose(ink, own));
}

function dragging(ink: Drawings, from: Pointer): Gesture {
  let last = from.screen;
  return {
    still: true,
    move: ({ screen }) => {
      ink.canvas.camera.pan(screen.x - last.x, screen.y - last.y);
      last = screen;
    },
  };
}

/** Null for a press that is over at once. */
export function press(ink: Drawings, from: Pointer): Gesture | null {
  const { editing, tool } = ink.state();
  if (editing) {
    endText(ink);
    // With the text tool this press only ends the text.
    if (tool === "text") return null;
  }
  switch (tool) {
    case "select":
      return selecting(ink, from);
    case "hand":
      return dragging(ink, from);
    case "pen":
    case "highlight":
      return drawing(ink, from, tool === "highlight");
    case "erase":
      return erasing(ink, from);
    case "arrow":
    case "line":
      return connecting(ink, from, tool);
    case "text":
      return writing(ink, from);
    default:
      return shaping(ink, from, tool);
  }
}

/** Two quick presses with the select tool: a bend goes, a label or text opens, and an empty place starts a text. */
export function pressTwice(ink: Drawings, from: Pointer) {
  if (ink.state().tool !== "select" || ink.state().editing) return;
  const handle = handleAt(ink, from);
  if (handle?.kind !== "bend") return edit(ink, ink.hit(from.at, { inside: true }) ?? newText(ink, from.at, null));
  const line = chosen(ink.state())[0] as LineRecord;
  ink.commit([{ ...line, bends: line.bends.toSpliced(handle.index, 1) }]);
}

/** The pointer's shape over a place, before anything is pressed. */
export function cursorAt(ink: Drawings, at: Pointer): string {
  const { tool } = ink.state();
  if (tool === "hand") return "grab";
  if (tool === "text") return "text";
  if (tool !== "select") return "crosshair";
  const handle = handleAt(ink, at);
  if (handle) return cursorOf(ink, handle);
  return under(ink, at) ? "move" : "default";
}
