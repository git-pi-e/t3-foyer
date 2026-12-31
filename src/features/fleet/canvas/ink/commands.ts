// The keys of the drawing mode and the right-click menu of a drawing.
import type { MenuEntry, Point } from "../types";
import type { Tool } from "./drawings";
import { chosen, copy, duplicate, edit, group, hasCopy, isGrouped, lock, nudge, paste, remove, reorder, selectAll, unlocked } from "./edits";
import type { InkInside } from "./ink";

interface ToolEntry {
  readonly tool: Tool;
  readonly label: string;
  readonly icon: string;
  readonly keys: string;
  /** The key in the tooltip. */
  readonly shown?: string;
  readonly more?: true;
}

export const TOOLS: ReadonlyArray<ToolEntry> = [
  { tool: "select", label: "Select", icon: "select", keys: "v1", shown: "V" },
  { tool: "hand", label: "Hand", icon: "hand", keys: "h2", shown: "H" },
  { tool: "pen", label: "Pen", icon: "pen", keys: "dpbx3", shown: "D" },
  { tool: "erase", label: "Eraser", icon: "eraser", keys: "e4", shown: "E" },
  { tool: "arrow", label: "Arrow", icon: "out", keys: "a5", shown: "A" },
  { tool: "text", label: "Text", icon: "text", keys: "t6", shown: "T" },
  { tool: "note", label: "Sticky note", icon: "sticky", keys: "n7", shown: "N" },
  { tool: "rect", label: "Rectangle", icon: "rect", keys: "r", shown: "R", more: true },
  { tool: "ellipse", label: "Ellipse", icon: "circle", keys: "o", shown: "O", more: true },
  { tool: "diamond", label: "Diamond", icon: "diamond", keys: "", more: true },
  { tool: "line", label: "Line", icon: "line", keys: "l", shown: "L", more: true },
  { tool: "highlight", label: "Highlighter", icon: "highlighter", keys: "", shown: "⇧D", more: true },
];

const isMac = /Mac|iP/.test(navigator.platform);
/** `⌘Z` on a Mac and `Ctrl Z` elsewhere. */
export const withCommand = (key: string) => (isMac ? `⌘${key}` : `Ctrl ${key}`);

const ARROWS: Readonly<Record<string, readonly [number, number]>> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };

function commandKey(ink: InkInside, key: string, shift: boolean): boolean {
  if (key === "z") (shift ? ink.redo : ink.undo)();
  else if (key === "y") ink.redo();
  else if (key === "a") selectAll(ink);
  else if (key === "d") duplicate(ink);
  else if (key === "g") group(ink, !shift && !isGrouped(ink));
  // Copy, cut and paste come as events of their own, which bring the system's clipboard along.
  else return false;
  return true;
}

function shiftKey(ink: InkInside, key: string): boolean {
  if (key === "d") ink.pick("highlight");
  else if (key === "l") lock(ink, unlocked(chosen(ink.state())).length > 0);
  else return false;
  return true;
}

function plainKey(ink: InkInside, key: string): boolean {
  const { keeps, shape } = ink.state();
  const records = chosen(ink.state());
  const tool = key === "g" || key === "9" ? shape : TOOLS.find(({ keys }) => key.length === 1 && keys.includes(key))?.tool;
  if (tool) ink.pick(tool);
  else if (key === "q") ink.set({ keeps: !keeps });
  else if (key === "i" || key === "8") ink.choosePictures();
  else if (key === "backspace" || key === "delete") remove(ink, records);
  else if (key === "]" || key === "[") reorder(ink, key === "]");
  else if (key === "enter" && records.length === 1) edit(ink, records[0]!);
  else return false;
  return true;
}

/** True when it did something with the key. */
export function takeKey(ink: InkInside, event: KeyboardEvent): boolean {
  const { shiftKey: shift, altKey: alt, metaKey, ctrlKey } = event;
  const key = event.key.toLowerCase();
  if ((event.target as Element).closest("button") && (key === "enter" || key === " ")) return false;
  const arrow = ARROWS[key];
  if (arrow && ink.state().selected.size > 0) {
    nudge(ink, arrow[0] * (shift ? 10 : 1), arrow[1] * (shift ? 10 : 1));
    return true;
  }
  if (alt) return false;
  if (metaKey || ctrlKey) return commandKey(ink, key, shift);
  return shift ? shiftKey(ink, key) : plainKey(ink, key);
}

function toClipboard(ink: InkInside) {
  const text = copy(ink);
  // Without the system's clipboard the copy inside the canvas still works.
  if (text !== null) navigator.clipboard?.writeText(text).catch(() => {});
}

/** The menu for the selected drawings, or for an empty place while drawing. */
export function entriesFor(ink: InkInside, at: Point): ReadonlyArray<MenuEntry> {
  const records = chosen(ink.state());
  const free = unlocked(records);
  const [first] = records;
  const pasteHere: MenuEntry = { label: "Paste here", hint: withCommand("V"), disabled: !hasCopy(), run: () => paste(ink, at, null) };
  const all: MenuEntry = { label: "Select all drawings", hint: withCommand("A"), run: () => selectAll(ink) };
  const copyThem: MenuEntry = { label: "Copy", icon: "copy", hint: withCommand("C"), run: () => toClipboard(ink) };
  // The key locks as long as one of them is free.
  const lockThem: MenuEntry = { label: "Lock", icon: "lock", hint: "⇧L", run: () => lock(ink, true) };
  const unlockThem: MenuEntry = { label: "Unlock", icon: "unlock", ...(free.length === 0 ? { hint: "⇧L" } : {}), run: () => lock(ink, false) };
  if (!first) return [pasteHere, all, "line", { label: "Done drawing", icon: "check", run: ink.stop }];
  if (free.length === 0) return [unlockThem, copyThem, "line", pasteHere, all];

  const canWrite = records.length === 1 && first.kind !== "pen" && first.kind !== "image";
  const write = () => {
    ink.start();
    edit(ink, first);
  };
  const cut = () => {
    toClipboard(ink);
    remove(ink, records);
  };
  return [
    ...(canWrite ? [{ label: first.text ? "Edit text" : "Add text", icon: "text", hint: "↵", run: write }, "line" as const] : []),
    { label: "Send to an agent", icon: "bot", items: ink.recipients },
    "line",
    copyThem,
    { label: "Cut", hint: withCommand("X"), run: cut },
    pasteHere,
    { label: "Duplicate", hint: withCommand("D"), run: () => duplicate(ink) },
    "line",
    ...(records.length > 1 ? [{ label: isGrouped(ink) ? "Ungroup" : "Group", icon: "group", hint: withCommand("G"), run: () => group(ink, !isGrouped(ink)) }] : []),
    { label: "Bring to front", hint: "]", run: () => reorder(ink, true) },
    { label: "Send to back", hint: "[", run: () => reorder(ink, false) },
    lockThem,
    ...(free.length < records.length ? [unlockThem] : []),
    "line",
    { label: "Delete", icon: "trash", hint: "⌫", run: () => remove(ink, records) },
  ];
}
