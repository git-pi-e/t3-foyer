// Decides which cards exist as elements, so that a board with thousands of them stays quick.
import { flushSync } from "react-dom";

import { grown, MOST_ELEMENTS, near } from "./geometry";
import type { BoardState, Canvas, ItemId } from "./types";

/** With more than this many in view a card is only its state and title, until fewer than the second number are. */
const TINY = { from: 160, until: 110 } as const;
/** How long one frame may make cards, in milliseconds, and how many at a time. */
const BUDGET = 6;
const STEP = 12;

const boxesOf = ({ model, layout }: BoardState) => model.shown.flatMap((id) => (layout.boxes.has(id) ? [[id, layout.boxes.get(id)!] as const] : []));

/** Cards that somebody uses right now exist wherever they are. */
function used({ ui, saved }: BoardState): ReadonlyArray<ItemId> {
  const focused = document.activeElement?.closest<HTMLElement>('[data-kind="card"]')?.dataset.item;
  return [...ui.leaving.keys(), ...ui.flash, ui.peek, saved.tiles[ui.pop ?? ""]?.owner, focused].filter((id) => id !== null && id !== undefined);
}

/** Returns what ends it. */
export function followNear({ camera, store }: Canvas): () => void {
  let frame = 0;

  function look() {
    cancelAnimationFrame(frame);
    const state = store.get();
    const cards = boxesOf(state);
    if (!state.open || cards.length <= MOST_ELEMENTS) {
      if (state.near !== null || state.tiny) store.set({ near: null, tiny: false });
      return;
    }
    const view = camera.seen();
    const around = grown(view, Math.max(view.w, view.h) / 3);
    const inView = cards.filter(([, box]) => near(box, view)).length;
    const tiny = inView > (state.tiny ? TINY.until : TINY.from);
    const wanted = new Set([...cards.filter(([, box]) => near(box, around)).map(([id]) => id), ...used(state)]);
    const have = new Set([...(state.near ?? [])].filter((id) => wanted.has(id)));
    fill(have, [...wanted].filter((id) => !have.has(id)), tiny, have.size !== state.near?.size || tiny !== state.tiny);
  }

  /** Adds what is missing in pieces, so that no frame takes long. */
  function fill(have: ReadonlySet<ItemId>, missing: ReadonlyArray<ItemId>, tiny: boolean, changed: boolean) {
    const began = performance.now();
    let [shown, done] = [have, 0];
    if (changed && missing.length === 0) store.set({ near: shown, tiny });
    while (done < missing.length && performance.now() - began < BUDGET) {
      shown = new Set([...shown, ...missing.slice(done, done + STEP)]);
      done += STEP;
      flushSync(() => store.set({ near: shown, tiny }));
    }
    if (done < missing.length) frame = requestAnimationFrame(() => (camera.moving() && shown.size > MOST_ELEMENTS ? undefined : fill(shown, missing.slice(done), tiny, false)));
  }

  const stopResting = camera.onRest(look);
  const stopFollowing = store.subscribe((next, previous) => {
    if (next.layout === previous.layout && next.open === previous.open) return;
    // Another listener may have more to say about this change, and React is not done with it.
    cancelAnimationFrame(frame);
    // A move ends with a look of its own, but an empty board does not wait for that.
    frame = requestAnimationFrame(() => (camera.moving() && store.get().near?.size !== 0 ? undefined : look()));
  });
  return () => {
    cancelAnimationFrame(frame);
    stopResting();
    stopFollowing();
  };
}
