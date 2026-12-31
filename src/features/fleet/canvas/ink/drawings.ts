// The drawings and what is being done to them, with undo and with finding what is where.
import { Grid, grown, near as isNear } from "../geometry";
import { createEvent } from "../store";
import type { Box, Canvas, ItemId, Point } from "../types";
import { fitted, measure, wordingOf } from "./letters";
import { marginOf } from "./paint";
import { DEFAULT_STYLE, type InkRecord, type LineRecord, type Style } from "./records";
import { labelPlace, routeOf } from "./routes";
import type { Changes } from "./saving";
import { boxAround, boxCorners, dotAt, isBoxed, isHollow, isInside, isLine, isOn, isText, outlineOf as cornersOn, shifted, type BoxedRecord, type Points } from "./shapes";

export type Tool = "select" | "hand" | "pen" | "highlight" | "erase" | "arrow" | "line" | "text" | "note" | "rect" | "ellipse" | "diamond";

/** What a drag shows before it is let go. Nothing of it is stored. */
interface Draft {
  /** New drawings, and changed ones in place of the stored ones. */
  readonly records: ReadonlyMap<string, InkRecord>;
  /** Shown `by` further. */
  readonly moved: ReadonlySet<string>;
  readonly by: Point;
  readonly erased: ReadonlySet<string>;
  readonly box: Box | null;
  /** Lines that a snap found, each at one x or one y. */
  readonly guides: ReadonlyArray<Partial<Point>>;
  /** What the arrow would be attached to. */
  readonly target: ItemId | null;
}

export type Marks = Partial<Omit<Draft, "records">>;

export const NO_DRAFT: Draft = { records: new Map(), moved: new Set(), by: { x: 0, y: 0 }, erased: new Set(), box: null, guides: [], target: null };

export interface InkState {
  readonly records: ReadonlyMap<string, InkRecord>;
  readonly draft: Draft;
  readonly selected: ReadonlySet<string>;
  /** Its text is in the editor, and the draft has it as it is now. */
  readonly editing: string | null;
  readonly tool: Tool;
  /** The tool stays after one use. */
  readonly keeps: boolean;
  /** The one last picked under "more tools". */
  readonly shape: Tool;
  readonly style: Style;
  readonly panel: "more" | "style" | null;
  readonly unreadable: number;
  /** How many picture files have arrived, because the board has to be painted again after each. */
  readonly pictures: number;
  readonly trouble: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export const byOrder = (a: InkRecord, b: InkRecord) => a.order - b.order;
export const idsOf = (records: ReadonlyArray<InkRecord>): ReadonlySet<string> => new Set(records.map(({ id }) => id));
const byId = (records: Iterable<InkRecord>) => new Map([...records].map((record) => [record.id, record]));

const STEPS = 200;
type Step = ReadonlyMap<string, { readonly before: InkRecord | null; readonly after: InkRecord | null }>;

export function createDrawings(canvas: Canvas, onSave: (changes: Changes) => void) {
  let state: InkState = {
    records: new Map(),
    draft: NO_DRAFT,
    selected: new Set(),
    editing: null,
    tool: "pen",
    keeps: false,
    shape: "rect",
    style: DEFAULT_STYLE,
    panel: null,
    unreadable: 0,
    pictures: 0,
    trouble: false,
    canUndo: false,
    canRedo: false,
  };
  const changed = createEvent<[next: InkState, previous: InkState]>();
  const grid = new Grid<string>();
  /** Lines with an attached end go where their target goes, so the grid cannot hold them. */
  const attached = new Set<string>();
  let past: ReadonlyArray<Step> = [];
  let future: ReadonlyArray<Step> = [];
  let running: string | null = null;

  function set(change: Partial<InkState>) {
    const previous = state;
    state = { ...previous, ...change };
    changed.call(state, previous);
  }

  /** The record as a drag shows it. A line stays as it is, because `pathOf` moves it. */
  function shownOf(stored: InkRecord): InkRecord {
    const { records, moved, by } = state.draft;
    const record = records.get(stored.id) ?? stored;
    return moved.has(record.id) && !isLine(record) ? shifted(record, by.x, by.y) : record;
  }

  /** The outline of anything an arrow can point at, where it is now. */
  function outlineOf(id: string): Points | null {
    const record = state.draft.records.get(id) ?? state.records.get(id);
    if (record && isBoxed(record)) return cornersOn(shownOf(record) as BoxedRecord);
    const box = canvas.stage.boxOf(id);
    return box && boxCorners(box);
  }

  /** The line, or the closed outline of a shape. */
  function pathOf(record: InkRecord): Points {
    if (isLine(record)) return routeOf(state.draft.moved.has(record.id) ? shifted(record, state.draft.by.x, state.draft.by.y) : record, outlineOf);
    return isBoxed(record) ? cornersOn(record) : record.points;
  }

  const boxOfRecord = (record: InkRecord): Box => boxAround(pathOf(record));

  /** A line with both ends where they are shown, so that it stays there when a target goes away. */
  function rested<T extends InkRecord>(record: T): T {
    if (!isLine(record)) return record;
    const route = pathOf(record);
    return { ...record, a: route[0]!, b: route.at(-1)! };
  }

  function index(id: string, record: InkRecord | null) {
    grid.delete(id);
    attached.delete(id);
    if (!record) return;
    if (isLine(record) && (record.start ?? record.end) !== null) attached.add(id);
    else grid.set(id, grown(boxOfRecord(record), marginOf(record)));
  }

  /** Stores without a step to undo. */
  function amend(changes: Changes, also: Partial<InkState> = {}) {
    const records = new Map(state.records);
    for (const [id, record] of changes) {
      if (record) records.set(id, record);
      else records.delete(id);
      index(id, record);
    }
    onSave(changes);
    const selected = new Set([...state.selected].filter((id) => records.has(id)));
    set({ records, ...(selected.size < state.selected.size ? { selected } : {}), canUndo: past.length > 0, canRedo: future.length > 0, ...also });
  }

  /** One step that can be undone: what is new or changed, and what is `gone`. Steps with the same `series` one after the other become one. */
  function commit(records: Iterable<InkRecord>, also: Partial<InkState> = {}, { gone = [], series = null }: { readonly gone?: Iterable<string>; readonly series?: string | null } = {}) {
    const changes: Changes = new Map([...byId(records), ...[...gone].map((id) => [id, null] as const)]);
    if (changes.size > 0) {
      const last = series !== null && series === running ? past.at(-1) : undefined;
      const step: Step = new Map([...changes].map(([id, after]) => [id, { before: last?.get(id)?.before ?? state.records.get(id) ?? null, after }]));
      past = [...(last ? past.slice(0, -1) : past), step].slice(-STEPS);
      future = [];
      running = series;
    }
    amend(changes, { draft: NO_DRAFT, ...also });
  }

  function walk(back: boolean) {
    running = null;
    const step = (back ? past : future).at(-1);
    if (!step) return;
    if (back) [past, future] = [past.slice(0, -1), [...future, step]];
    else [past, future] = [[...past, step], future.slice(0, -1)];
    amend(new Map([...step].map(([id, { before, after }]) => [id, back ? before : after])));
  }

  /** Moves drawings together with cards. That is no step, so the earlier steps move along and never make a drawing jump back. */
  function carry(ids: ReadonlySet<string>, dx: number, dy: number) {
    const by = (record: InkRecord | null) => record && shifted(record, dx, dy);
    const along = (step: Step): Step => new Map([...step].map(([id, { before, after }]) => [id, ids.has(id) ? { before: by(before), after: by(after) } : { before, after }]));
    [past, future] = [past.map(along), future.map(along)];
    amend(new Map([...ids].flatMap((id) => (state.records.has(id) ? [[id, by(state.records.get(id)!)]] : []))), { draft: NO_DRAFT });
  }

  function load(stored: ReadonlyArray<InkRecord>, unreadable: number) {
    // What was drawn before the old ones arrived is newer.
    const records = new Map([...byId(stored.map((record) => (isText(record) ? fitted(record) : record))), ...state.records]);
    for (const [id, record] of records) index(id, record);
    set({ records, unreadable });
  }

  /** Everything whose box comes closer than `gap`, from the back to the front. */
  function near(box: Box, gap = 0): ReadonlyArray<InkRecord> {
    const { records } = state;
    const lines = [...attached].filter((id) => isNear(boxOfRecord(records.get(id)!), box, gap + marginOf(records.get(id)!)));
    return [...grid.near(box, gap), ...lines].map((id) => records.get(id)!).sort(byOrder);
  }

  function isHit(record: InkRecord, point: Point, reach: number): boolean {
    const path = pathOf(record);
    if (isOn(record, path, point, reach)) return true;
    if (!isLine(record) || !record.text) return false;
    const { w, h } = measure(wordingOf(record)!);
    const { x, y } = labelPlace(path);
    return Math.abs(point.x - x) <= w / 2 && Math.abs(point.y - y) <= h / 2;
  }

  /** The front drawing under a point. With `inside`, also an empty shape around the point when nothing else is there. */
  function hit(point: Point, { locked = false, inside = false } = {}): InkRecord | null {
    const reach = 6 / canvas.camera.view().z;
    const found = near(dotAt(point), reach).filter((record) => locked || !record.locked);
    const isAround = (record: InkRecord) => isHollow(record) && isInside(point, pathOf(record));
    return found.findLast((record) => isHit(record, point, reach)) ?? (inside ? found.findLast(isAround) : undefined) ?? null;
  }

  /** With a drawing comes the rest of its group. */
  function withGroups(ids: Iterable<string>): ReadonlySet<string> {
    const all = new Set(ids);
    const groups = new Set([...all].map((id) => state.records.get(id)?.group).filter(Boolean));
    if (groups.size > 0) for (const { id, group } of state.records.values()) if (groups.has(group)) all.add(id);
    return all;
  }

  return {
    canvas,
    state: () => state,
    set,
    subscribe: changed.on,
    /** What the hand holds now. */
    show: (records: Iterable<InkRecord>, marks: Marks = {}) => set({ draft: { ...NO_DRAFT, ...marks, records: byId(records) } }),
    drop: () => set({ draft: NO_DRAFT }),
    commit,
    amend,
    carry,
    load,
    undo: () => walk(true),
    redo: () => walk(false),
    attached: () => [...attached].map((id) => state.records.get(id) as LineRecord),
    shownOf,
    outlineOf,
    pathOf,
    boxOfRecord,
    rested,
    near,
    hit,
    withGroups,
    /** The place above everything else. */
    top: () => [...state.records.values()].reduce((most, { order }) => Math.max(most, Math.floor(order)), 0) + 1,
  };
}

export type Drawings = ReturnType<typeof createDrawings>;
