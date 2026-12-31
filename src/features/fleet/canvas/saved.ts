// Reads and writes the board in localStorage. Pure, so test/canvas.test.mjs runs it in plain Node.
// Older copies of Foyer and Fleet's own frontend use the same entry, so its form never changes and nothing in it is thrown away.
import { DAY } from "../../../core/format";
import { partsOf } from "./ids";
import type { GroupedPlace, Place, Point, SavedBoard, Task, Tile, View } from "./types";

export const KEY = "fleet.canvas.v1";
/** Where a text goes that nobody can read, before the next save takes its place. */
export const UNREADABLE_KEY = "fleet.canvas.v1.unreadable";

/** The arrangement by project began again with this version. */
const LAYOUT = 2;
const DRAFT_LIFE = 7 * DAY;
const MOST_ADDRESSES = 16;

type Raw = Readonly<Record<string, unknown>>;

const isRaw = (value: unknown): value is Raw => typeof value === "object" && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isText = (value: unknown): value is string => typeof value === "string";

// Each reader gives undefined for what it cannot read.

const point = (value: unknown): Point | undefined => (isRaw(value) && isNumber(value.x) && isNumber(value.y) ? { x: value.x, y: value.y } : undefined);

const freed = (value: Raw) => (value.free === true ? { free: true as const } : {});

const place = (value: unknown): Place | undefined => {
  const at = point(value);
  if (!at || !isRaw(value) || !isNumber(value.w) || !isNumber(value.h) || value.w <= 0 || value.h <= 0) return undefined;
  return { ...at, w: value.w, h: value.h, ...freed(value) };
};

const groupedPlace = (value: unknown): GroupedPlace | undefined => {
  const box = place(value);
  const frame = isRaw(value) ? (value.frame ?? null) : undefined;
  return box && (frame === null || isText(frame)) ? { ...box, frame } : undefined;
};

const framePlace = (value: unknown) => {
  const at = point(value);
  return at && isRaw(value) ? { ...at, ...freed(value) } : undefined;
};

/** A folded frame can have a place of its own or an empty object. */
const folded = (value: unknown): Point | null | undefined => (isRaw(value) ? (point(value) ?? (value.x === undefined ? null : undefined)) : undefined);

const view = (value: unknown): View | null => {
  const at = point(value);
  return at && isRaw(value) && isNumber(value.z) && value.z > 0 ? { ...at, z: value.z } : null;
};

const mark = (value: unknown): true | undefined => (value === true ? true : undefined);
const number = (value: unknown) => (isNumber(value) ? value : undefined);
const text = (value: unknown) => (isText(value) ? value : undefined);

const isTask = (value: unknown): value is Task => isRaw(value) && isText(value.text) && typeof value.done === "boolean";

/** The fields that only one kind of tile has, or undefined when one is missing or wrong. */
function contentOf(raw: Raw): Raw | undefined {
  switch (raw.type) {
    case "note": {
      const { text: words = "", tasks = [], photos = [] } = raw;
      return isText(words) && Array.isArray(tasks) && tasks.every(isTask) && Array.isArray(photos) && photos.every(isText)
        ? { text: words, tasks, photos }
        : undefined;
    }
    case "preview":
      return raw.url === undefined || isText(raw.url) ? {} : undefined;
    case "shell": {
      const { env, threadId, terminalId, cwd = "", label = "" } = raw;
      return isText(env) && isText(threadId) && isText(terminalId) && isText(cwd) && isText(label) && (raw.owner === undefined || raw.floating === true)
        ? { cwd, label }
        : undefined;
    }
    case "git":
      return isText(raw.owner) ? {} : undefined;
    default:
      return undefined;
  }
}

/** Unknown fields of a tile stay on it, so that they are written back. */
function tile(given: unknown, key: string): Tile | undefined {
  if (!isRaw(given) || given.id !== key) return undefined;
  const value: Raw = Object.fromEntries(Object.entries(given).filter(([, entry]) => entry !== null));
  const { owner, frame, last } = value;
  if (owner !== undefined && (!isText(owner) || partsOf(owner) === null)) return undefined;
  if ((frame !== undefined && !isText(frame)) || (last !== undefined && !point(last))) return undefined;
  const onlyInPanel = value.type === "note" && owner !== undefined && value.floating !== true;
  const box = place(value) ?? (onlyInPanel ? { x: 0, y: 0, w: 300, h: 232 } : undefined);
  const content = contentOf(value);
  return box && content ? ({ ...value, ...box, ...content } as unknown as Tile) : undefined;
}

/** Boards from before panels could float kept them as tiles that sat on their card. Only their web address is worth keeping. */
function withoutOldPanels(tiles: Raw, previews: Raw): { readonly tiles: Raw; readonly previews: Raw } {
  const found: Record<string, unknown> = {};
  const addresses: Record<string, unknown> = { ...previews };
  for (const [id, entry] of Object.entries(tiles)) {
    if (!isRaw(entry) || !isText(entry.owner) || entry.floating === true || entry.type === "note") {
      found[id] = entry;
    } else if (entry.type === "preview" && isText(entry.url)) {
      addresses[entry.owner] ??= entry.url;
    }
  }
  return { tiles: found, previews: addresses };
}

/** Null when this is not a board at all. */
export function readBoard(source: string | null, now: number): SavedBoard | null {
  let raw: unknown;
  try {
    raw = JSON.parse(source ?? "{}");
  } catch {
    return null;
  }
  if (!isRaw(raw)) return null;
  const old = raw.layout !== LAYOUT;
  const panels = withoutOldPanels(isRaw(raw.tiles) ? raw.tiles : {}, isRaw(raw.previews) ? raw.previews : {});
  const fields: Raw = { ...raw, ...panels, ...(old ? { grouped: {}, frames: {}, projectView: null } : {}) };
  const entries: Record<string, Raw> = {};

  /** Reads every entry of one field. What cannot be read is set aside for the next save. */
  const table = <T>(name: string, read: (value: unknown, key: string) => T | undefined): Record<string, T> => {
    const known: Record<string, T> = {};
    const kept: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(isRaw(fields[name]) ? fields[name] : {})) {
      const result = read(value, key);
      if (result === undefined) kept[key] = value;
      else known[key] = result;
    }
    if (Object.keys(kept).length > 0) entries[name] = kept;
    return known;
  };

  const pending = table("pending", (value) => {
    if (!isRaw(value) || !isNumber(value.t)) return undefined;
    return { at: point(value.at) ?? null, t: value.t };
  });
  const { shellTheme } = fields;
  const known: Omit<SavedBoard, "kept"> = {
    projects: fields.projects === true,
    pins: table("pins", mark),
    positions: table("positions", place),
    grouped: table("grouped", groupedPlace),
    frames: table("frames", framePlace),
    collapsed: table("collapsed", folded),
    hubs: table("hubs", point),
    groupedHubs: table("groupedHubs", point),
    tiles: table("tiles", tile),
    previews: table("previews", text),
    pending: Object.fromEntries(Object.entries(pending).filter(([, { t }]) => now - t < DRAFT_LIFE)),
    seen: table("seen", number),
    hidden: table("hidden", mark),
    view: view(fields.view),
    projectView: view(fields.projectView),
    shelfHidden: fields.shelfHidden === true,
    shellTheme: shellTheme === "light" || shellTheme === "dark" ? shellTheme : null,
    recentPreviews: (Array.isArray(fields.recentPreviews) ? fields.recentPreviews : [])
      .filter((entry): entry is SavedBoard["recentPreviews"][number] => isRaw(entry) && isText(entry.url) && isText(entry.env) && isNumber(entry.at))
      .slice(0, MOST_ADDRESSES),
  };
  const others = Object.entries(raw).filter(([name]) => name !== "layout" && !Object.hasOwn(known, name));
  return { ...known, kept: { fields: Object.fromEntries(others), entries } };
}

export const EMPTY_BOARD = readBoard(null, 0)!;

export const isEmptyNote = (entry: Tile) => entry.type === "note" && entry.text.trim() === "" && entry.tasks.length === 0 && entry.photos.length === 0;

/** A panel that is only open now is not part of the board. A card's own note is, once something is in it. */
function isSaved(entry: Tile): boolean {
  if (entry.type === "browser" || entry.type === "device") return false;
  return entry.owner === undefined || entry.floating === true || (entry.type === "note" && !isEmptyNote(entry));
}

export function writeBoard({ kept, shellTheme, ...board }: SavedBoard): string {
  const fields: Record<string, unknown> = {
    ...kept.fields,
    ...board,
    ...(shellTheme === null ? {} : { shellTheme }),
    layout: LAYOUT,
    collapsed: Object.fromEntries(Object.entries(board.collapsed).map(([id, at]) => [id, at ?? {}])),
    tiles: Object.fromEntries(Object.entries(board.tiles).filter(([, entry]) => isSaved(entry))),
  };
  for (const [name, entries] of Object.entries(kept.entries)) fields[name] = { ...entries, ...(fields[name] as Raw) };
  return JSON.stringify(fields);
}
