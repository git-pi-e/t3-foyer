// Two fingers sideways on the sidebar go to the next category, the way browsers move between workspaces.
// What the fingers mean is worked out in core/swipe.ts. This file moves the lists.
import { useEffect, useRef, type RefObject } from "react";

import { IDLE, QUIET, swipe, type Swipe } from "../../core/swipe";

/** Starts fast and settles, as something that was pushed does. */
const EASE = "cubic-bezier(0.2, 0.85, 0.25, 1)";
/** After a step nothing new starts for this long, however the page is doing. */
const REST = 250;
/** What belongs to one category. A copy that is on its way out no longer counts. */
const PARTS = ':is([data-slot="sidebar-content"], .fy-category-head, .fy-category, .fy-routed):not([data-foyer-copy])';
const SCROLLERS = ".fy-category-projects, .fy-disclosure";

const isCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const partsOf = (sidebar: HTMLElement) => [...sidebar.querySelectorAll<HTMLElement>(PARTS)];
/** How far a part is from its place, under the fingers or on its way in. */
const shiftOf = (part: HTMLElement | undefined) => (part ? Number.parseFloat(getComputedStyle(part).translate) || 0 : 0);
const afterDrawing = (work: () => void) => requestAnimationFrame(() => requestAnimationFrame(work));
const now = () => Number(document.timeline.currentTime ?? performance.now());

// The offset goes on the three parts themselves. As a variable on the sidebar, every row in it would be styled again for each event.
function shift(parts: ReadonlyArray<HTMLElement>, by: number) {
  for (const part of parts) part.style.translate = `${by}px`;
}

function stopFollowing(sidebar: HTMLElement) {
  if (sidebar.dataset.foyerSwiping === undefined) return;
  for (const part of partsOf(sidebar)) part.style.removeProperty("translate");
  delete sidebar.dataset.foyerSwiping;
}

/** In a narrow window T3 draws its sidebar in a sheet, under another name. */
const sidebarOf = (inside: HTMLElement | null) => inside?.closest<HTMLElement>('[data-slot="sidebar-inner"], [data-slot="sidebar"]') ?? null;

/**
 * Pictures of the parts, which slide out while the next list comes in. `hold` puts them where the parts were.
 * All reading comes before all writing, so the browser lays the sidebar out once and not once for each part.
 */
function copiesOf(parts: ReadonlyArray<HTMLElement>) {
  const seen = parts.map((part) => ({
    box: part.getBoundingClientRect(),
    visibility: getComputedStyle(part).visibility,
    scrolled: [...part.querySelectorAll(SCROLLERS)].map((element) => element.scrollTop),
  }));
  const copies = parts.map((part, index) => {
    const { box, visibility } = seen[index]!;
    const copy = part.cloneNode(true) as HTMLElement;
    copy.dataset.foyerCopy = "";
    copy.inert = true;
    // It tells the stylesheet about the category that is on, and the copy shows the one before.
    copy.removeAttribute("data-exact");
    // Rows that T3 is fading out would come back at full strength, because a copy has no animations.
    for (const leaving of copy.querySelectorAll('li[aria-hidden="true"][inert]')) leaving.remove();
    for (const named of [copy, ...copy.querySelectorAll("[id]")]) named.removeAttribute("id");
    Object.assign(copy.style, {
      position: "absolute",
      inset: "0 auto auto 0",
      margin: "0",
      width: `${box.width}px`,
      height: `${box.height}px`,
      translate: "none",
      visibility,
      pointerEvents: "none",
    });
    part.parentElement?.append(copy);
    return copy;
  });
  const hold = () => {
    // Where it would stand without its own movement, which the browser adds by itself.
    const placed = copies.map((copy) => copy.getBoundingClientRect().left - shiftOf(copy));
    const tops = copies.map((copy) => copy.getBoundingClientRect().top);
    copies.forEach((copy, index) => {
      const { box } = seen[index]!;
      copy.style.left = `${Number.parseFloat(copy.style.left) + box.left - placed[index]!}px`;
      copy.style.top = `${Number.parseFloat(copy.style.top) + box.top - tops[index]!}px`;
    });
  };
  hold();
  copies.forEach((copy, index) => {
    copy.querySelectorAll(SCROLLERS).forEach((element, at) => {
      element.scrollTop = seen[index]!.scrolled[at] ?? 0;
    });
  });
  return { copies, hold };
}

/** T3 moves and fades the rows of its list when it changes. Under a list that slides in as a whole, that only flickers. */
function settleRows(parts: ReadonlyArray<HTMLElement>) {
  for (const part of parts) {
    for (const animation of part.getAnimations({ subtree: true })) {
      if ((animation.effect as KeyframeEffect | null)?.target === part) continue;
      try {
        animation.finish();
      } catch {
        // One that never ends, such as a spinner, goes on.
      }
    }
  }
}

let finish: (() => void) | null = null;

/**
 * Moves the list out and the next one in, side by side.
 * The old list leaves at once, and the browser moves it without this code.
 * So it goes on smoothly while the page works out the next list, which is the slow part and starts one frame later.
 * `drawn` runs when that list is on screen.
 */
function slide(sidebar: HTMLElement, direction: 1 | -1, speed: number, change: () => void, drawn = () => {}) {
  const parts = partsOf(sidebar);
  const from = shiftOf(parts[0]);
  if (isCalm()) {
    stopFollowing(sidebar);
    change();
    afterDrawing(drawn);
    return;
  }
  const { copies, hold } = copiesOf(parts);
  // A step that comes during the last slide goes on from where that one is.
  finish?.();
  for (const part of parts) for (const animation of part.getAnimations()) animation.cancel();
  const width = sidebar.clientWidth;
  // A hard push throws the list further in the same time, so it gets less of it.
  const duration = speed >= 1.5 ? 240 : 300;
  const timing = { duration, easing: EASE };
  let isOver = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = () => {
    if (isOver) return;
    isOver = true;
    finish = null;
    clearTimeout(timer);
    for (const copy of copies) copy.remove();
    delete sidebar.dataset.foyerSliding;
  };
  finish = end;
  stopFollowing(sidebar);
  // The real list stays out of sight until it holds the next category.
  sidebar.dataset.foyerSliding = "waiting";
  const start = now();
  for (const copy of copies) {
    copy.animate([{ translate: "0px" }, { translate: `${-direction * width - from}px` }], { ...timing, fill: "forwards" }).startTime = start;
  }
  // Should the next list never come, the old one must not stay away for ever.
  timer = setTimeout(end, duration + 2_000);
  requestAnimationFrame(() =>
    setTimeout(() => {
      change();
      // The next list can start at its top and lower down, and the copies must not move with it.
      if (!isOver) hold();
      afterDrawing(() => {
        drawn();
        if (isOver) return;
        hold();
        const next = partsOf(sidebar);
        settleRows(next);
        requestAnimationFrame(() => settleRows(next));
        sidebar.dataset.foyerSliding = "";
        const passed = now() - start;
        clearTimeout(timer);
        if (passed < duration * 0.7) {
          // On the same clock as the old list, so the two move as one.
          for (const part of next) part.animate([{ translate: `${from + direction * width}px` }, { translate: "0px" }], timing).startTime = start;
          timer = setTimeout(end, duration - passed + 30);
        } else {
          // The page took longer than the old list needed to leave. The next one comes the last bit of the same way.
          for (const part of next) part.animate([{ translate: `${direction * 32}px`, opacity: 0 }, { translate: "0px", opacity: 1 }], { duration: 180, easing: EASE });
          timer = setTimeout(end, 210);
        }
      });
    }, 0),
  );
}

/** Whether the pointer is over something that scrolls sideways by itself. */
function scrollsSideways(target: EventTarget | null, end: HTMLElement): boolean {
  for (let node = target instanceof Element ? target : null; node && node !== end; node = node.parentElement) {
    // What holds the list only looks wider while the list is on its way back.
    if (node.querySelector('[data-slot="sidebar-content"]')) return false;
    if (node.scrollWidth > node.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true;
  }
  return false;
}

/**
 * `step` goes one category on or back, and `has` says whether there is one.
 * Gives back the same step with its slide, for the keyboard.
 */
export function useSwipe(inside: RefObject<HTMLElement | null>, on: boolean, has: (direction: 1 | -1) => boolean, step: (direction: 1 | -1) => void) {
  const latest = useRef({ has, step });
  useEffect(() => {
    latest.current = { has, step };
  });
  useEffect(() => {
    const sidebar = sidebarOf(inside.current);
    if (!on || !sidebar) return;
    let state: Swipe = IDLE;
    let isDrawing = false;
    let steppedAt = Number.NEGATIVE_INFINITY;
    let heldUntil = 0;
    let madeAt = 0;
    let clock = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The parts under the fingers. They are looked up once for each gesture, and a step draws new ones.
    let moving: ReadonlyArray<HTMLElement> | null = null;
    const isBusy = () => isDrawing || performance.now() - steppedAt < REST;
    const goBack = () => {
      const back = Number.parseFloat(moving?.[0]?.style.translate ?? "") || 0;
      moving = null;
      stopFollowing(sidebar);
      if (back === 0 || isCalm()) return;
      for (const part of partsOf(sidebar)) part.animate([{ translate: `${back}px` }, { translate: "0px" }], { duration: 220, easing: EASE });
    };
    let dueAt = 0;
    const listen = () => {
      clearTimeout(timer);
      dueAt = performance.now() + QUIET;
      timer = setTimeout(onSilence, QUIET);
    };
    // Silence ends a gesture. A timer that fires late was held up by a busy page, and then events were held up with it.
    // Those belong to the push before, so that is no silence, and the wait starts again.
    const onSilence = () => {
      if (isBusy() || performance.now() - dueAt > 40) {
        listen();
        return;
      }
      state = IDLE;
      goBack();
    };
    const onWheel = (event: WheelEvent) => {
      listen();
      // The trackpad sends an event for each frame, whatever the page is doing, so the time an event was made gives its speed.
      clock += Math.max(event.timeStamp - madeAt, 1);
      madeAt = event.timeStamp;
      // An event that waited was held up by a busy page. What follows comes in lumps for a while, and no lump is a new push.
      if (performance.now() - event.timeStamp > 30) heldUntil = performance.now() + 200;
      const { state: next, move } = swipe(
        state,
        { dx: event.deltaX, dy: event.deltaY, at: clock, held: event.ctrlKey || event.shiftKey, busy: isBusy(), lumpy: performance.now() < heldUntil },
        { canGo: (direction) => latest.current.has(direction), scrollsItself: () => scrollsSideways(event.target, sidebar) },
      );
      state = next;
      if (move.kind === "none") return;
      event.preventDefault();
      if (move.kind === "release") goBack();
      else if (move.kind === "follow" && !isCalm()) {
        sidebar.dataset.foyerSwiping = "";
        shift((moving ??= partsOf(sidebar)), -Math.round(move.shown));
      } else if (move.kind === "step") {
        const { direction } = move;
        moving = null;
        isDrawing = true;
        steppedAt = performance.now();
        slide(
          sidebar,
          direction,
          move.speed,
          () => latest.current.step(direction),
          () => {
            isDrawing = false;
          },
        );
      }
    };
    // T3's desktop app goes back and forward on the same two fingers, except over an element with this attribute.
    sidebar.setAttribute("data-server-browser-surface", "foyer");
    sidebar.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearTimeout(timer);
      finish?.();
      stopFollowing(sidebar);
      sidebar.removeAttribute("data-server-browser-surface");
      sidebar.removeEventListener("wheel", onWheel);
    };
  }, [inside, on]);
  return (direction: 1 | -1) => {
    if (!has(direction)) return;
    const sidebar = on ? sidebarOf(inside.current) : null;
    if (sidebar) slide(sidebar, direction, 0, () => step(direction));
    else step(direction);
  };
}
