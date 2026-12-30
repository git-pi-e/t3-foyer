// Reads two fingers on a trackpad: when a list follows them, when they go to the next category, and when a new push begins.
// It knows nothing of the page, so real traces can be played through it in a test.

/**
 * A trackpad goes on sending for a second or more after the fingers have left it. This much silence ends the gesture.
 * The caller measures it with a timer and then starts from IDLE again. The gap between two events says nothing:
 * while the page is busy drawing the next list, events wait and arrive late, and that is no silence.
 */
export const QUIET = 140;
/** The first events are often diagonal, so the direction is only decided after this much. T3 uses the same number. */
const DECIDE = 8;
/** How far the fingers go before the next category comes, in pixels of scrolling. */
export const FAR = 56;
/** No second step this soon after one, whatever arrives. */
const REST = 160;
/** A run-out only gets slower. Once it has fallen to this share of its fastest, a new push can be told from it. */
const FELL = 0.6;
/** A new push is this many times faster than the slowest the run-out got, and at least half a pixel a millisecond. */
const RISE = 2.2;
const PUSH = 0.5;

export interface Wheel {
  readonly dx: number;
  readonly dy: number;
  /** When the trackpad sent the event, in milliseconds. It sends one for each frame, whatever the page is doing. */
  readonly at: number;
  /** With Control or Shift, which mean zooming and scrolling sideways. */
  readonly held: boolean;
  /** The last step is still being drawn or was a moment ago, so nothing new starts. */
  readonly busy: boolean;
  /** The page held events up a moment ago. They come in lumps then, and a lump is no new push. */
  readonly lumpy?: boolean;
}

export type Swipe =
  | { readonly kind: "idle" }
  | { readonly kind: "deciding"; readonly at: number; readonly x: number; readonly y: number }
  | { readonly kind: "following"; readonly at: number; readonly travel: number; readonly x: number; readonly y: number }
  /** A step was made. What still comes is the rest of the push and its run-out. */
  | { readonly kind: "coasting"; readonly at: number; readonly since: number; readonly sign: 1 | -1; readonly fastest: number; readonly slowest: number; readonly rises: number; readonly recent: ReadonlyArray<readonly [at: number, push: number]> }
  /** An ordinary scroll. */
  | { readonly kind: "other"; readonly at: number };

export type Move =
  /** Not a swipe, so the browser scrolls as usual. */
  | { readonly kind: "none" }
  /** Part of a swipe with nothing to show. */
  | { readonly kind: "wait" }
  /** The list goes this far with the fingers. At either end it only gives way a little. */
  | { readonly kind: "follow"; readonly shown: number }
  /** `speed` is in pixels a millisecond. */
  | { readonly kind: "step"; readonly direction: 1 | -1; readonly speed: number }
  /** It turned into a scroll, so the list goes back. */
  | { readonly kind: "release" };

export const IDLE: Swipe = { kind: "idle" };

interface Ask {
  /** Whether there is a category on that side. */
  readonly canGo: (direction: 1 | -1) => boolean;
  /** Whether something under the pointer scrolls sideways by itself. Asked once for a gesture, because the answer costs a layout. */
  readonly scrollsItself: () => boolean;
}

interface Result {
  readonly state: Swipe;
  readonly move: Move;
}

export function swipe(state: Swipe, wheel: Wheel, ask: Ask): Result {
  const { dx, dy, at } = wheel;
  const push = Math.abs(dx);
  const drift = Math.abs(dy);
  // Per millisecond, because events that waited for a busy page arrive as one large one.
  const speed = push / Math.max(state.kind === "idle" ? 16 : at - state.at, 8);

  const track = (travel: number, x: number, y: number): Result => {
    const direction = travel > 0 ? 1 : -1;
    const canGo = ask.canGo(direction);
    if (canGo && Math.abs(travel) >= FAR) {
      return {
        state: { kind: "coasting", at, since: at, sign: direction, fastest: speed, slowest: Number.POSITIVE_INFINITY, rises: 0, recent: [[at, push]] },
        move: { kind: "step", direction, speed },
      };
    }
    const kept = canGo ? travel : Math.max(-FAR, Math.min(FAR, travel));
    return { state: { kind: "following", at, travel: kept, x, y }, move: { kind: "follow", shown: canGo ? kept : kept * 0.18 } };
  };

  switch (state.kind) {
    case "other":
      return { state: { kind: "other", at }, move: { kind: "none" } };
    case "idle":
    case "deciding": {
      if (state.kind === "idle" && wheel.held) return { state: { kind: "other", at }, move: { kind: "none" } };
      // What still arrives of the last push, while its step is drawn, belongs to that push.
      if (wheel.busy) return { state, move: { kind: push > drift ? "wait" : "none" } };
      const x = (state.kind === "deciding" ? state.x : 0) + dx;
      const y = (state.kind === "deciding" ? state.y : 0) + dy;
      // Sideways events are taken at once. Otherwise the browser starts to scroll, or goes a page back, before the direction is known.
      if (Math.abs(x) + Math.abs(y) < DECIDE) return { state: { kind: "deciding", at, x, y }, move: { kind: push > drift ? "wait" : "none" } };
      if (Math.abs(x) <= Math.abs(y) * 2 || ask.scrollsItself()) return { state: { kind: "other", at }, move: { kind: "none" } };
      return track(x, Math.abs(x), Math.abs(y));
    }
    case "following": {
      const x = state.x + push;
      const y = state.y + drift;
      if (x <= y * 2) return { state: { kind: "other", at }, move: { kind: "release" } };
      return track(state.travel + dx, x, y);
    }
    case "coasting": {
      // Up and down is a scroll again. It must not wait for the end of the run-out.
      if (drift > push) return wheel.busy ? { state: { ...state, at }, move: { kind: "none" } } : { state: { kind: "other", at }, move: { kind: "none" } };
      // The speed over the last five events. One event alone says little: it can come late with the next ones close behind it.
      const recent = [...state.recent, [at, push] as const].slice(-6);
      const pace = recent.length < 3 ? speed : recent.slice(1).reduce((sum, [, moved]) => sum + moved, 0) / Math.max(at - recent[0]![0], 48);
      // A busy page gets its events in lumps, one too small and the next too large. Neither says anything about the fingers.
      if (wheel.lumpy) return { state: { ...state, at, recent, rises: 0 }, move: { kind: "wait" } };
      // While the step is drawn the speed is still read, so a push that begins in that time is known when it is over.
      const rested = !wheel.busy && at - state.since >= REST;
      // A run-out never turns round, so the other way is a new push.
      if (rested && push >= 2 && Math.sign(dx) === -state.sign) return track(dx, push, drift);
      const fastest = Math.max(state.fastest, pace);
      const slowest = pace < fastest * FELL ? Math.min(state.slowest, pace) : state.slowest;
      const rises = pace >= Math.max(slowest * RISE, PUSH) ? state.rises + 1 : 0;
      // Twice in a row, to be sure.
      if (rested && rises >= 2) return track(dx, push, drift);
      return { state: { ...state, at, recent, fastest, slowest, rises }, move: { kind: "wait" } };
    }
  }
}
