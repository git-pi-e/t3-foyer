// How a chat opens out of the canvas, takes the whole window, and goes back into its card.
// Only an empty window with the chat's title ever moves. T3's own chat fades in once it stands still.
// Moving the live chat would lay its see-through page over the cards, and drop frames while T3 draws it.
import type { FleetRouter, ThreadRef } from "../../host/fleetTypes";

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Card {
  readonly id: string;
  readonly ref: ThreadRef;
  readonly title: string;
  readonly host?: string;
  readonly project?: string;
  readonly state?: string;
}

export interface Peek {
  id: string;
  from: Box | null;
  /** Where T3 was, and how its page was styled, before the quick view. */
  readonly back: string | undefined;
  readonly style: string | null;
  closing: boolean;
  shown: boolean;
}

interface Canvas {
  readonly dialog: HTMLDialogElement;
  readonly router: FleetRouter & { readonly state?: { readonly location?: { readonly href?: string } } };
  readonly set: (peek: Peek | null) => void;
  readonly get: () => Peek | null;
  /** Where a card is on screen, or null when it is off the canvas. */
  readonly boxOf: (id: string) => Box | null;
  readonly markRead: (card: Card) => void;
  readonly closeAll: () => void;
  readonly notify: (text: string) => void;
  /** Whether a chat is open inside a card, which keeps the canvas out of the browser's top layer. */
  readonly hasChats: () => boolean;
  readonly syncChats: () => void;
  readonly focus: () => void;
  readonly redraw: () => void;
}

const BAR = 46;
const MARGIN = 26;
const GROW = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const SHRINK = "cubic-bezier(0.4, 0, 0.2, 1)";

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const time = (ms: number) => (reduced() ? 0 : ms);
const frames = (count: number) =>
  new Promise<void>((resolve) => {
    const step = (left: number) => (left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1)));
    step(count);
  });

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, time(ms)));

/** The transform that makes one box look like another. */
const onto = (box: Box, target: Box) =>
  `translate(${target.left - box.left}px, ${target.top - box.top}px) scale(${target.width / box.width}, ${target.height / box.height})`;

export function quickView(canvas: Canvas) {
  const { dialog, router } = canvas;
  const part = (name: string) => dialog.querySelector<HTMLElement>(name)!;
  const root = () => document.getElementById("root");
  const window_ = (): Box => ({ left: 0, top: 0, width: dialog.clientWidth, height: dialog.clientHeight });

  /** Where the quick view goes: T3's conversation column, at most 1000px of it, in the middle of the window. */
  function place() {
    const app = root();
    const main = document.querySelector('[data-slot="sidebar-inset"]')?.getBoundingClientRect();
    const all = window_();
    const box = app?.getBoundingClientRect() ?? new DOMRect(0, 0, all.width, all.height);
    // One of Foyer's pages hides T3's main area, which then has no size until the chat is back.
    const area = main && main.width > 0 ? main : new DOMRect(0, 0, all.width, all.height);
    const width = Math.min(area.width, 1_000);
    const start = area.left + (area.width - width) / 2;
    const scale = Math.min(1, (all.height - 2 * MARGIN - BAR) / area.height, (all.width * 0.94) / width);
    const left = (all.width - width * scale) / 2;
    const top = (all.height - area.height * scale - BAR) / 2;
    return {
      frame: { left, top, width: width * scale, height: area.height * scale + BAR },
      app: {
        position: "relative",
        zIndex: "2",
        transformOrigin: "0 0",
        transform: `translate(${left - (start - box.left) * scale - box.left}px, ${top + BAR - (area.top - box.top) * scale - box.top}px) scale(${scale})`,
        clipPath: `inset(${area.top - box.top}px ${box.right - start - width}px ${box.bottom - area.bottom}px ${start - box.left}px round 0px 0px ${14 / scale}px ${14 / scale}px)`,
      },
    };
  }

  function setFrame(box: Box) {
    const { style } = part(".peek-frame");
    for (const [name, value] of Object.entries(box)) style.setProperty(name, `${value}px`);
  }

  function layout() {
    const app = root();
    const peek = canvas.get();
    if (!peek || peek.closing || !app) return;
    app.style.transform = app.style.clipPath = "";
    const next = place();
    setFrame(next.frame);
    if (peek.shown) Object.assign(app.style, next.app);
  }

  /** Gives T3's page back the way it was. */
  function restore(peek: Peek) {
    const app = root();
    if (!app) return;
    for (const animation of app.getAnimations()) animation.cancel();
    if (peek.style === null) app.removeAttribute("style");
    else app.setAttribute("style", peek.style);
  }

  /** Ends the quick view at once, and returns the page T3 was on. */
  function end(): string | undefined {
    const peek = canvas.get();
    if (!peek) return undefined;
    canvas.set(null);
    restore(peek);
    dialog.classList.remove("peeking", "dissolving");
    delete document.documentElement.dataset.foyerPeek;
    for (const name of [".peek-frame", ".peek-bar", ".peek-scrim"]) {
      for (const animation of part(name).getAnimations()) animation.cancel();
    }
    part(".peek-scrim").hidden = part(".peek-frame").hidden = true;
    return peek.back;
  }

  let leaving: Animation | null = null;
  /** Closes the canvas with a fade to the page behind it. */
  function leave() {
    if (!dialog.open || leaving) return;
    leaving = dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: time(170), easing: "ease-out", fill: "forwards" });
    leaving.finished
      .then(() => dialog.close())
      .catch(() => {})
      .finally(() => {
        leaving?.cancel();
        leaving = null;
      });
  }
  function arrive() {
    leaving?.cancel();
    dialog.animate([{ opacity: 0 }, { opacity: 1 }], { duration: time(170), easing: "ease-out" });
  }

  /** Shows the empty window with its title, growing from `from` to `to`. */
  function grow(card: Card, from: Box | null, to: Box): Promise<unknown> {
    const app = root();
    const frame = part(".peek-frame");
    const bar = part(".peek-bar");
    canvas.closeAll();
    canvas.markRead(card);
    const first = canvas.get() === null;
    if (first) {
      canvas.set({
        id: card.id,
        from,
        back: router.state?.location?.href,
        style: app?.getAttribute("style") ?? null,
        closing: false,
        shown: false,
      });
      // T3's menus and dialogs open in the page, so the canvas has to leave the browser's top layer.
      dialog.close();
      dialog.show();
      canvas.syncChats();
      dialog.classList.add("peeking");
      // The stylesheet reads this mark. Asking the root whether it holds a peeking canvas would be asked again for every new element in the window.
      document.documentElement.dataset.foyerPeek = "";
      part(".peek-scrim").hidden = frame.hidden = false;
    } else {
      Object.assign(canvas.get()!, { id: card.id, from, shown: false });
    }
    if (app) app.style.opacity = "0";
    bar.querySelector("strong")!.textContent = card.title;
    bar.querySelector("small")!.textContent = [card.host, card.project].filter(Boolean).join(" · ");
    bar.dataset.state = card.state ?? "";
    setFrame(to);
    if (!first) return Promise.resolve();
    bar.animate([{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { duration: time(280), easing: "ease-out" });
    const start = from && from.width > 0 ? onto(to, from) : "translateY(14px) scale(0.97)";
    return frame.animate(
      [
        { transform: start, transformOrigin: "0 0", opacity: 0 },
        { opacity: 1, offset: 0.22 },
        { transform: "none", transformOrigin: "0 0", opacity: 1 },
      ],
      { duration: time(280), easing: GROW },
    ).finished;
  }

  /** Waits until T3 has drawn the thread. Messages that take longer come in by themselves. */
  async function drawn(go: () => unknown) {
    // The window starts to grow first. From then on the browser moves it by itself while T3 is busy.
    await frames(1);
    await go();
    const start = performance.now();
    do await frames(1);
    while (
      performance.now() - start < 180 &&
      !document.querySelector('[data-slot="sidebar-inset"] [data-timeline-row-kind]')
    );
  }

  const visit = (card: Card) => () =>
    router.navigate({ to: "/$environmentId/$threadId", params: card.ref, replace: true } as never);

  function open(card: Card, from: Box | null, go: () => unknown = visit(card)) {
    const grown = grow(card, from, place().frame);
    const mine = canvas.get()!;
    const current = () => canvas.get() === mine && mine.id === card.id && !mine.closing;
    // Near its end the window hardly moves, so the chat can come in over the last of it.
    Promise.all([Promise.race([grown, wait(190)]), drawn(go)])
      .then(() => {
        const app = root();
        if (!current() || !app) return;
        mine.shown = true;
        layout();
        app.style.removeProperty("opacity");
        app.animate([{ opacity: 0 }, { opacity: 1 }], { duration: time(150), easing: "ease-out" });
      })
      .catch((error: unknown) => {
        // Closing during the way in cancels the animation, which is no fault.
        if (!current()) return;
        console.error("Fleet quick view", error);
        canvas.notify(`T3 Code couldn’t open this. ${error instanceof Error ? error.message : ""}`);
        close();
      });
  }

  /** T3's page takes its place behind the canvas, and the canvas fades away over it. */
  function dissolve() {
    const peek = canvas.get();
    if (!peek) return;
    restore(peek);
    // From here on the chat has the whole window, so what the quick view hides in it comes back.
    dialog.classList.add("dissolving");
    delete document.documentElement.dataset.foyerPeek;
    dialog.animate([{ opacity: 1 }, { opacity: 0 }], { duration: time(210), easing: "ease-in-out", fill: "forwards" })
      .finished.then((animation) => {
        end();
        dialog.close();
        animation.cancel();
      })
      .catch(() => {});
  }

  /** Opens a thread as the main view, straight from its card. */
  function openFull(card: Card) {
    if (canvas.get()) end();
    const grown = grow(card, canvas.boxOf(card.id), window_());
    const mine = canvas.get()!;
    mine.closing = true;
    Promise.all([
      grown,
      drawn(() => router.navigate({ to: "/$environmentId/$threadId", params: card.ref } as never)),
    ])
      .then(() => canvas.get() === mine && dissolve())
      .catch(() => canvas.get() === mine && dissolve());
  }

  /** Puts the chat back into its card, or lets it take the whole window. */
  function close(whole = false) {
    const peek = canvas.get();
    if (!peek || peek.closing) return;
    peek.closing = true;
    const app = root();
    const frame = part(".peek-frame");
    const { left, top, width, height } = frame.getBoundingClientRect();
    const box = { left, top, width, height };
    // Growing windows are stopped where they are.
    for (const animation of frame.getAnimations()) animation.cancel();
    setFrame(box);
    const faded = app?.animate([{ opacity: peek.shown ? 1 : 0 }, { opacity: 0 }], { duration: time(90), fill: "forwards" });
    const options = { duration: time(whole ? 300 : 220), delay: time(whole ? 0 : 50), fill: "both" as const };
    part(".peek-bar").animate([{ opacity: 1 }, { opacity: 0 }], { duration: time(90), fill: "forwards" });
    if (whole) {
      frame.animate(
        [
          { transform: "none", transformOrigin: "0 0" },
          { transform: onto(box, window_()), transformOrigin: "0 0" },
        ],
        { ...options, easing: GROW },
      );
      // The chat is back in its new place while the window still grows, so it is never gone for long.
      (faded?.finished ?? Promise.resolve()).then(dissolve).catch(() => {});
      return;
    }
    part(".peek-scrim").animate([{ opacity: 1 }, { opacity: 0 }], options);
    const card = canvas.boxOf(peek.id) ?? peek.from;
    const target = card && card.width > 0 ? onto(box, card) : "translateY(14px) scale(0.97)";
    const moved = frame.animate(
      [
        { transform: "none", transformOrigin: "0 0", opacity: 1 },
        { opacity: 1, offset: 0.7 },
        { transform: target, transformOrigin: "0 0", opacity: 0 },
      ],
      { ...options, easing: SHRINK },
    );
    moved.finished
      .then(() => {
        const back = end();
        if (back) void Promise.resolve(router.navigate({ href: back, replace: true } as never)).catch(() => {});
        dialog.close();
        if (canvas.hasChats()) dialog.show();
        else dialog.showModal();
        canvas.syncChats();
        canvas.focus();
        canvas.redraw();
      })
      .catch(() => {});
  }

  window.addEventListener("resize", layout);
  // Escape outside a text field closes the quick view, after everything inside T3 had its turn.
  document.addEventListener("keydown", (event) => {
    const { target } = event;
    if (!canvas.get() || event.key !== "Escape" || event.defaultPrevented) return;
    if (target instanceof Element && target.closest("input,textarea,select,[contenteditable],[role=dialog],[role=menu],[role=listbox]")) {
      return;
    }
    // The next one to hear this key would be T3, which stops the agent with it.
    event.preventDefault();
    event.stopPropagation();
    close();
  });
  part(".peek-scrim").addEventListener("click", () => close());

  return { openPeek: open, openFull, closePeek: close, endPeek: end, leave, arrive, reduced };
}
