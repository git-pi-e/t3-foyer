// Two fingers sideways on the sidebar go to the next category, the way browsers move between workspaces.
import { useEffect, useRef, type RefObject } from "react";

/** How far the fingers go before the next category comes, in pixels of scrolling. */
const FAR = 90;
/** A trackpad goes on sending for a while after the fingers have left it. This much silence ends the gesture. */
const QUIET = 140;
/** The first events are often diagonal, so the direction is only decided after this much. T3 uses the same number. */
const DECIDE = 8;
const EASE = "cubic-bezier(0.22, 0.8, 0.2, 1)";
/** What belongs to one category. A copy that is on its way out no longer counts. */
const PARTS = ':is([data-slot="sidebar-content"], .fy-category, .fy-routed):not([data-foyer-copy])';

const isCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const partsOf = (sidebar: HTMLElement) => [...sidebar.querySelectorAll<HTMLElement>(PARTS)];
/** How far a part is from its place, under the fingers or on its way in. */
const shiftOf = (part: HTMLElement | undefined) => (part ? Number.parseFloat(getComputedStyle(part).translate) || 0 : 0);
const stopFollowing = (sidebar: HTMLElement) => {
  sidebar.style.removeProperty("--fy-swipe");
  delete sidebar.dataset.foyerSwiping;
};

/** In a narrow window T3 draws its sidebar in a sheet, under another name. */
const sidebarOf = (inside: HTMLElement | null) => inside?.closest<HTMLElement>('[data-slot="sidebar-inner"], [data-slot="sidebar"]') ?? null;

/** A picture of one part that slides out while the next list comes in. `place` puts it where the part was. */
function copyOf(part: HTMLElement): { readonly copy: HTMLElement; readonly place: () => void } {
  const box = part.getBoundingClientRect();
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
    visibility: getComputedStyle(part).visibility,
    pointerEvents: "none",
  });
  part.parentElement?.append(copy);
  const scrollers = ".fy-category-projects, .fy-disclosure";
  const copied = copy.querySelectorAll(scrollers);
  part.querySelectorAll(scrollers).forEach((element, index) => {
    copied[index]!.scrollTop = element.scrollTop;
  });
  const place = () => {
    const now = copy.getBoundingClientRect();
    copy.style.left = `${Number.parseFloat(copy.style.left) + box.left - now.left}px`;
    copy.style.top = `${Number.parseFloat(copy.style.top) + box.top - now.top}px`;
  };
  place();
  return { copy, place };
}

let finish: (() => void) | null = null;

/** Moves the list out and the next one in, side by side. `drawn` runs when the next one is on screen. */
function slide(sidebar: HTMLElement, direction: 1 | -1, change: () => void, drawn = () => {}) {
  const parts = partsOf(sidebar);
  const from = shiftOf(parts[0]);
  const afterDrawing = (work: () => void) => requestAnimationFrame(() => requestAnimationFrame(work));
  if (isCalm()) {
    stopFollowing(sidebar);
    change();
    afterDrawing(drawn);
    return;
  }
  const copies = parts.map(copyOf);
  // A step that comes during the last slide goes on from where that one is.
  finish?.();
  for (const part of parts) for (const animation of part.getAnimations()) animation.cancel();
  const width = sidebar.clientWidth;
  let isOver = false;
  const end = () => {
    if (isOver) return;
    isOver = true;
    finish = null;
    for (const { copy } of copies) copy.remove();
    delete sidebar.dataset.foyerSliding;
  };
  finish = end;
  stopFollowing(sidebar);
  // The copies stand still, and the real list stays out of sight until it holds the next category.
  sidebar.dataset.foyerSliding = "waiting";
  change();
  // The next list can start at its top and lower down, and the copies must not move with it.
  const hold = () => {
    for (const { place } of copies) place();
  };
  hold();
  requestAnimationFrame(hold);
  afterDrawing(() => {
    drawn();
    if (isOver) return;
    hold();
    sidebar.dataset.foyerSliding = "";
    const timing = { duration: 320, easing: EASE };
    for (const part of partsOf(sidebar)) part.animate([{ translate: `${from + direction * width}px` }, { translate: "0px" }], timing);
    for (const { copy } of copies) copy.animate([{ translate: "0px" }, { translate: `${-direction * width - from}px` }], { ...timing, fill: "forwards" });
    setTimeout(end, timing.duration);
  });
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

type Gesture =
  | { readonly kind: "deciding"; x: number; y: number }
  | { readonly kind: "following"; readonly travel: number; readonly x: number; readonly y: number }
  /** A step was made. What still comes is the run-out, until a push that is clearly stronger. */
  | { readonly kind: "done"; isDrawn: boolean; weakest: number }
  /** An ordinary scroll, or one with a key held down. */
  | { readonly kind: "other" };

/**
 * `step` goes one category on or back, and `has` says whether there is one.
 * Gives back the same step with its slide, for the keyboard.
 */
export function useSwipe(inside: RefObject<HTMLElement | null>, on: boolean, has: (direction: 1 | -1) => boolean, step: (direction: 1 | -1) => void) {
  const latest = useRef({ has, step });
  latest.current = { has, step };
  useEffect(() => {
    const sidebar = sidebarOf(inside.current);
    if (!on || !sidebar) return;
    let gesture: Gesture | null = null;
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const letGo = () => {
      const isFollowing = sidebar.dataset.foyerSwiping !== undefined;
      const back = isFollowing ? shiftOf(partsOf(sidebar)[0]) : 0;
      stopFollowing(sidebar);
      if (back === 0 || isCalm()) return;
      for (const part of partsOf(sidebar)) part.animate([{ translate: `${back}px` }, { translate: "0px" }], { duration: 200, easing: EASE });
    };
    const follow = (push: number, travel: number, x: number, y: number): Gesture => {
      const direction = travel > 0 ? 1 : -1;
      const canGo = latest.current.has(direction);
      if (canGo && Math.abs(travel) >= FAR) {
        const done: Gesture = { kind: "done", isDrawn: false, weakest: push };
        slide(
          sidebar,
          direction,
          () => latest.current.step(direction),
          () => {
            done.isDrawn = true;
          },
        );
        return done;
      }
      // At either end the list gives way a little, so it is clear that there is nothing further.
      const kept = canGo ? travel : Math.max(-FAR, Math.min(FAR, travel));
      if (!isCalm()) {
        sidebar.dataset.foyerSwiping = "";
        sidebar.style.setProperty("--fy-swipe", `${Math.round(-kept * (canGo ? 0.7 : 0.18))}px`);
      }
      return { kind: "following", travel: kept, x, y };
    };
    const onWheel = (event: WheelEvent) => {
      const { deltaX } = event;
      const push = Math.abs(deltaX);
      const drift = Math.abs(event.deltaY);
      const isDrawing = gesture?.kind === "done" && !gesture.isDrawn;
      // A busy page hands events over late, so the silence is measured between the events themselves.
      if (event.timeStamp - last > QUIET && !isDrawing) gesture = null;
      last = event.timeStamp;
      clearTimeout(timer);
      timer = setTimeout(letGo, QUIET);
      gesture ??= event.ctrlKey || event.shiftKey || scrollsSideways(event.target, sidebar) ? { kind: "other" } : { kind: "deciding", x: 0, y: 0 };
      if (gesture.kind === "other") return;
      if (gesture.kind === "done") {
        // Up and down is a scroll again. It must not wait for the end of the run-out.
        if (drift > push) {
          if (!isDrawing) gesture = { kind: "other" };
          return;
        }
        event.preventDefault();
        // While the next list is drawn, events pile up and arrive as one, which looks like a strong push.
        if (isDrawing) return;
        if (push >= 25 && push >= gesture.weakest * 3) gesture = follow(push, deltaX, push, drift);
        else gesture.weakest = Math.min(gesture.weakest, push);
        return;
      }
      if (gesture.kind === "deciding") {
        gesture.x += deltaX;
        gesture.y += event.deltaY;
        // Otherwise the browser starts to scroll, or goes a page back, before the direction is known.
        if (push > drift) event.preventDefault();
        const x = Math.abs(gesture.x);
        const y = Math.abs(gesture.y);
        if (x + y >= DECIDE) gesture = x > y * 2 ? follow(push, gesture.x, x, y) : { kind: "other" };
        return;
      }
      const x = gesture.x + push;
      const y = gesture.y + drift;
      if (x <= y * 2) {
        gesture = { kind: "other" };
        letGo();
        return;
      }
      event.preventDefault();
      gesture = follow(push, gesture.travel + deltaX, x, y);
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
    if (sidebar) slide(sidebar, direction, () => step(direction));
    else step(direction);
  };
}
