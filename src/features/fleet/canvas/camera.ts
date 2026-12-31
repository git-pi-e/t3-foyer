// The view over the board. It writes one transform for each frame and draws no component.
import { around, clamp, middleOf, near, toBoard, toScreen, ZOOM, zoomed } from "./geometry";
import { createEvent } from "./store";
import type { Box, Camera, Canvas, Point, Size, View } from "./types";

/** Below this zoom the dialog has `data-far`. While the view moves it has `data-moving`, which says whether a hand does it. The stylesheets read both. */
const FAR = 0.52;

const REST = 150;
/** The room that the header and the bars at the bottom need when everything is fitted. */
const MARGIN = { side: 44, end: 94 } as const;
/** The room around something that is brought into view. */
const AROUND = { side: 24, top: 80, bottom: 84 } as const;
const DOTS = 24;

/** Slow at the end. */
const ease = (share: number) => 1 - (1 - share) ** 4;

const same = (a: View, b: View) => Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.z - b.z) < 1e-3;

/** Between two views. The way of x and y follows the zoom, so the eye sees one straight move. */
function between(a: View, b: View, share: number): View {
  const z = a.z * (b.z / a.z) ** share;
  const way = Math.abs(b.z - a.z) < 1e-4 ? share : (z - a.z) / (b.z - a.z);
  return { x: a.x + (b.x - a.x) * way, y: a.y + (b.y - a.y) * way, z };
}

export function createCamera(canvas: Canvas): Camera {
  const { dialog, store } = canvas;
  let view: View = { x: 0, y: 0, z: 1 };
  let size: Size = { w: 0, h: 0 };
  /** What it keeps in view by itself, or null once the person moved. */
  let keeps: "open" | "all" | null = "open";
  /** Whether this visit has shown anything yet. The first time there is nothing to glide from. */
  let hasShown = false;
  /** A saved view was just opened, and nobody knows yet whether anything is in it. */
  let isFresh = false;
  let frame = 0;
  let glide = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  let world: HTMLElement | null = null;
  let dots: HTMLElement | null = null;
  const [moved, rested] = [createEvent(), createEvent()];

  const measure = () => (size = { w: dialog.clientWidth, h: dialog.clientHeight });
  const middle = (): Point => ({ x: size.w / 2, y: size.h / 2 });
  const seen = (): Box => ({ ...toBoard(view, { x: 0, y: 0 }), w: size.w / view.z, h: size.h / view.z });
  const everything = () => around([store.get().layout.bounds, canvas.ink.bounds()].filter((box) => box !== null));

  /** Where the present view is saved. One scope or one machine on its own has no place for it. */
  const slot = () => {
    const { open, scope, machine, saved } = store.get();
    return !open || scope !== "home" || machine !== null ? null : saved.projects ? "projectView" : "view";
  };

  function write() {
    frame = 0;
    if (!world?.isConnected) {
      world = dialog.querySelector(".fc-world");
      dots = dialog.querySelector(".fc-dots");
    }
    if (!world || !dots) return;
    const { x, y, z } = view;
    world.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
    // Far away every dot would melt into grey, so they keep a distance.
    let step = DOTS * z;
    while (step < 16) step *= 2;
    dots.style.backgroundSize = `${step}px ${step}px`;
    dots.style.transform = `translate(${(x % step) - step}px, ${(y % step) - step}px)`;
    dialog.toggleAttribute("data-far", z < FAR);
    moved.call();
  }

  function save() {
    const name = slot();
    if (name === null) return;
    const last = store.get().saved[name];
    const next = keeps === null ? view : null;
    if (next === last || (next && last && next.x === last.x && next.y === last.y && next.z === last.z)) return;
    store.save({ [name]: next }, "later");
  }

  function rest() {
    resting = undefined;
    dialog.removeAttribute("data-moving");
    save();
    if (isFresh) refit();
    rested.call();
  }

  function go(next: View, by: "hand" | "itself" = "itself") {
    view = next;
    if (dialog.dataset.moving !== by) dialog.dataset.moving = by;
    clearTimeout(resting);
    resting = setTimeout(rest, REST);
    frame ||= requestAnimationFrame(write);
  }

  function stop() {
    cancelAnimationFrame(glide);
    glide = 0;
  }

  function glideTo(target: View) {
    stop();
    if (same(view, target)) return;
    if (canvas.peek.reduced()) return go(target);
    const start = view;
    const time = Math.abs(target.z - start.z) < 1e-4 ? 420 : 640;
    let began = 0;
    const step = (now: number) => {
      began ||= now;
      const share = clamp((now - began) / time, 0, 1);
      go(share === 1 ? target : between(start, target, ease(share)));
      glide = share === 1 ? 0 : requestAnimationFrame(step);
    };
    glide = requestAnimationFrame(step);
  }

  function jumpTo(target: View) {
    stop();
    go(target);
    cancelAnimationFrame(frame);
    write();
  }

  function show(target: View) {
    if (hasShown) glideTo(target);
    else jumpTo(target);
    hasShown = true;
  }

  /** What a person does ends a glide and every automatic fit. */
  function take() {
    stop();
    isFresh = false;
    keeps = null;
  }

  function fit(how: "open" | "all") {
    measure();
    isFresh = false;
    keeps = how;
    const bounds = everything();
    if (!bounds) {
      hasShown = false;
      return jumpTo({ ...middle(), z: 1 });
    }
    const across = (size.w - 2 * MARGIN.side) / Math.max(1, bounds.w);
    const down = (size.h - 2 * MARGIN.end) / Math.max(1, bounds.h);
    const z = clamp(Math.min(across, down), how === "open" ? ZOOM.readable : ZOOM.least, ZOOM.fit);
    const { x, y } = middleOf(bounds);
    // What does not fit begins at the first machine, and not somewhere in the middle.
    show({
      x: across < z ? MARGIN.side - bounds.x * z : size.w / 2 - x * z,
      y: down < z ? MARGIN.end - bounds.y * z : size.h / 2 - y * z,
      z,
    });
  }

  function look() {
    const name = slot();
    const saved = name && store.get().saved[name];
    if (!saved) return fit("open");
    measure();
    take();
    show(saved);
  }

  function refit() {
    const { open, scope } = store.get();
    // The drawings take a moment longer than the cards. A saved view that still has nothing in it after that is given up.
    const all = isFresh && resting === undefined ? everything() : null;
    if (all) {
      isFresh = false;
      if (!near(all, seen())) keeps = "open";
    }
    // Live only takes cards away, and neither the rest nor the view moves.
    if (open && keeps !== null && scope !== "live") fit(keeps);
  }

  function reveal(box: Box) {
    const { left, top, width, height } = toScreen(view, box);
    const [right, bottom] = [size.w - AROUND.side - width, size.h - AROUND.bottom - height];
    // Something larger than the window shows its upper left.
    const x = Math.max(AROUND.side, Math.min(left, right));
    const y = Math.max(AROUND.top, Math.min(top, bottom));
    if (Math.abs(x - left) < 1 && Math.abs(y - top) < 1) return;
    take();
    glideTo({ ...view, x: view.x + x - left, y: view.y + y - top });
  }

  // The canvas fills the window, so this also runs when it opens.
  new ResizeObserver(() => {
    if (!store.get().open) return;
    measure();
    if (keeps === null) go(view);
    else refit();
  }).observe(dialog);

  return {
    view: () => view,
    size: () => size,
    moving: () => resting !== undefined,
    hold: take,
    save,
    toBoard: (screen) => toBoard(view, screen),
    toScreen: (box) => toScreen(view, box),
    seen,
    pan: (dx, dy) => {
      take();
      go({ ...view, x: view.x + dx, y: view.y + dy }, "hand");
    },
    zoom: (factor, at = middle()) => {
      take();
      go(zoomed(view, factor, at), "hand");
    },
    glide: (next) => {
      take();
      glideTo(next);
    },
    begin: () => {
      hasShown = false;
      look();
      isFresh = keeps === null;
    },
    look,
    fit,
    refit,
    actual: () => {
      take();
      glideTo(zoomed(view, 1 / view.z, middle()));
    },
    reveal,
    onMove: moved.on,
    onRest: rested.on,
  };
}
