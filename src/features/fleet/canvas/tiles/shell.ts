// What a terminal needs besides T3's renderer: its output in order, what is typed in order, its own colours and the pointer.
import type { FleetCommand, FleetTerminalState, TerminalColor, TerminalColors } from "../../../../host/fleetTypes";
import type { FleetApi } from "../../api";
import type { BoardState, Theme } from "../types";

/** Has a machine do something, and says whether it did. A command is missing while its switch is off. */
export async function tell<Input>(api: FleetApi, environmentId: string, command: FleetCommand<Input, unknown> | undefined, input: Input): Promise<boolean> {
  if (!command) return false;
  const result = await api.run(api.store, command, { environmentId, input }, { reportFailure: false }).catch(() => null);
  return result?._tag === "Success";
}

type Output = FleetTerminalState["output"];

/** What came after `last`. `again` means that what was read before is gone, so the reader starts over. */
export function outputSince(output: Output, last: Output | null): { readonly text: string; readonly again: boolean } {
  const first = output.chunks[0]?.startOffset ?? output.nextOffset;
  const again = last === null || last.generation !== output.generation || last.resetVersion !== output.resetVersion || last.nextOffset < first;
  const from = again ? first : last.nextOffset;
  const text = output.chunks.map(({ startOffset, data }) => data.slice(Math.max(0, from - startOffset))).join("");
  return { text, again };
}

/** Typed text, raw bytes, or the terminal's own answer to a program. T3 treats each in its own way. */
type Kind = "text" | "binary" | "reply";

/** The most that T3 takes at once, in UTF-16 units. */
const MOST = 65_536;
/** So many lost pieces in a row are no accident. */
const LOST = 3;

/** Where to cut so that no character is split in two. */
function cutAt(text: string): number {
  if (text.length <= MOST) return text.length;
  const last = text.charCodeAt(MOST - 1);
  return last >= 0xd800 && last <= 0xdbff ? MOST - 1 : MOST;
}

/** Sends one piece at a time, because pieces sent side by side arrive in any order. */
export function createSender(send: (data: string, kind: Kind) => Promise<boolean>, onLost: () => void) {
  const waiting: Array<{ readonly kind: Kind; data: string }> = [];
  let sends = false;
  let lost = 0;
  const work = async () => {
    if (sends) return;
    sends = true;
    for (let next = waiting[0]; next; next = waiting[0]) {
      const end = cutAt(next.data);
      const piece = next.data.slice(0, end);
      next.data = next.data.slice(end);
      if (next.data === "") waiting.shift();
      lost = (await send(piece, next.kind)) ? 0 : lost + 1;
      if (lost === LOST) onLost();
    }
    sends = false;
  };
  return (data: string, kind: Kind) => {
    const last = waiting.at(-1);
    if (last?.kind === kind) last.data += data;
    else waiting.push({ kind, data });
    void work();
  };
}

/** The appearance of every terminal: the one that was picked, else that of the app. */
export const shellThemeOf = ({ saved, theme }: BoardState): Theme => saved.shellTheme ?? theme;

const color = (hex: string): TerminalColor => ({
  r: Number.parseInt(hex.slice(1, 3), 16),
  g: Number.parseInt(hex.slice(3, 5), 16),
  b: Number.parseInt(hex.slice(5, 7), 16),
});
const colors = (hexes: string) => hexes.split(" ").map(color);

/** For a terminal in the appearance that the app does not have. terminal.css paints its frame in the same two backgrounds. */
export const OWN_COLORS: Readonly<Record<Theme, TerminalColors>> = {
  dark: {
    background: color("#0f1110"),
    foreground: color("#e4e7e2"),
    cursor: color("#9fe3c0"),
    selectionBackground: "rgba(159, 227, 192, 0.25)",
    palette: colors("#7a837d #f0857d #8fd19e #e0c070 #86b4f2 #d3a0ea #76cfd0 #cfd4ce #929b95 #ff9f97 #a8e5b5 #f0d48c #a3c8ff #e3b8f7 #93e4e5 #f4f6f2"),
  },
  light: {
    background: color("#fbfbf9"),
    foreground: color("#1f2421"),
    cursor: color("#2f6f4e"),
    selectionBackground: "rgba(47, 111, 78, 0.2)",
    palette: colors("#1f2421 #b3261e #2b6e3f #7d5a00 #1f5fb8 #8a3ca8 #0e6b70 #5a615c #4a514c #c4342b #237a3c #856000 #2768c4 #9b45bd #12737a #6a716b"),
  },
};

const EVENTS = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave", "mousedown", "mouseup", "auxclick", "contextmenu", "wheel"];

const COPIED = [
  ...["bubbles", "cancelable", "composed", "view", "detail", "button", "buttons", "ctrlKey", "shiftKey", "altKey", "metaKey"],
  ...["pointerId", "pointerType", "isPrimary", "pressure", "deltaX", "deltaY", "deltaMode"],
];

/**
 * T3's renderer reads the pointer in pixels of the screen, but measures its cells in pixels before the board's zoom.
 * So it gets each event again, as if the terminal were in the window's corner at its full size.
 */
export function readPointerUnscaled(view: HTMLElement, screen: HTMLCanvasElement): () => void {
  screen.getBoundingClientRect = () => new DOMRect(0, 0, screen.offsetWidth, screen.offsetHeight);
  const pass = (event: Event) => {
    if (!(event instanceof MouseEvent) || !event.isTrusted || event.target !== screen) return;
    event.stopPropagation();
    const { left, top, width } = HTMLElement.prototype.getBoundingClientRect.call(screen);
    const scale = width / screen.offsetWidth || 1;
    const Kind = event.constructor as typeof MouseEvent;
    const given = Object.fromEntries(COPIED.map((name) => [name, Reflect.get(event, name)]).filter(([, value]) => value !== undefined));
    const copy = new Kind(event.type, { ...given, clientX: (event.clientX - left) / scale, clientY: (event.clientY - top) / scale });
    if (!screen.dispatchEvent(copy)) event.preventDefault();
  };
  const ending = new AbortController();
  for (const type of EVENTS) view.addEventListener(type, pass, { capture: true, passive: false, signal: ending.signal });
  return () => ending.abort();
}
