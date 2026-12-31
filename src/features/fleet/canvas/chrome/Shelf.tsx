// The open threads that are not on the canvas, along the bottom. One can be dragged onto it.
import { useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";

import { peekOf } from "../cards/text";
import { sameList, useBoard, useCanvas, useCard } from "../context";
import { CARD } from "../geometry";
import { isLive } from "../model";
import { Act } from "../parts";
import type { ItemId, Point } from "../types";

/** How far the pointer goes before a press becomes a drag. */
const DRAG = 6;
/** Where the pointer holds a card that it drops. */
const HOLD: Point = { x: CARD.w / 2, y: 24 };

interface Ghost extends Point {
  /** Whether the board is below the pointer. */
  readonly fits: boolean;
}

/** A drag from the shelf. The entry has the pointer from the press on, so a quick pull counts, and the board takes no part in it. */
function useDrag(drop: (at: Point) => void) {
  const [ghost, setGhost] = useState<Ghost | null>(null);
  /** The click that ends a drag opens nothing. */
  const dragged = useRef(false);

  const onPointerDown = ({ button, pointerId, clientX, clientY, currentTarget: entry }: PointerEvent<HTMLElement>) => {
    dragged.current = false;
    if (button !== 0) return;
    let last: Ghost | null = null;
    const ending = new AbortController();
    const { signal } = ending;
    const end = () => {
      ending.abort();
      setGhost(null);
    };
    const move = ({ clientX: x, clientY: y }: globalThis.PointerEvent) => {
      if (!last && Math.hypot(x - clientX, y - clientY) < DRAG) return;
      dragged.current = true;
      last = { x, y, fits: document.elementFromPoint(x, y)?.closest(".fc-board") != null };
      setGhost(last);
    };
    const release = () => {
      if (last?.fits) drop(last);
      end();
    };
    entry.setPointerCapture(pointerId);
    entry.addEventListener("pointermove", move, { signal });
    entry.addEventListener("pointerup", release, { signal });
    entry.addEventListener("pointercancel", end, { signal });
    // Before the canvas hears it, because there Escape would close something else.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !last) return;
      event.preventDefault();
      event.stopPropagation();
      end();
    };
    window.addEventListener("keydown", onKey, { capture: true, signal });
  };
  return { ghost, dragged, onPointerDown };
}

function Entry({ id }: { readonly id: ItemId }) {
  const { actions, camera, dialog, menus, peek, store } = useCanvas();
  const card = useCard(id);
  const several = useBoard(({ model }) => model.machines.size > 1);
  const keep = (at: Point | null) => {
    actions.place(id, at);
    // Live shows only what runs, also when it is pinned. Home has everything else at the same places.
    if (card && !isLive(card) && store.get().scope === "live") actions.setScope("home");
  };
  const { ghost, dragged, onPointerDown } = useDrag((point) => {
    const { x, y } = camera.toBoard(point);
    keep({ x: x - HOLD.x, y: y - HOLD.y });
  });
  if (!card) return null;
  const { title, state, machineName } = card;
  const open = (from: Element) => peek.openPeek(peekOf(card), from.getBoundingClientRect());
  const onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    const from = event.currentTarget;
    menus.open({ x: event.clientX, y: event.clientY }, [
      { label: "Quick view", icon: "chat", run: () => open(from) },
      { label: "Open in the whole window", icon: "bigger", run: () => peek.openFull(peekOf(card)) },
      "line",
      { label: "Bring back to the canvas", icon: "up", run: () => keep(null) },
    ]);
  };
  const name = (
    <>
      <i className="fc-dot" />
      <span className="fc-cut">{title}</span>
    </>
  );
  return (
    <button
      type="button"
      className="fc-entry fc-focus"
      data-state={state}
      title={`${title}\nClick to open, drag onto the canvas to keep it there.`}
      onPointerDown={onPointerDown}
      onContextMenu={onContextMenu}
      onClick={({ currentTarget }) => {
        if (!dragged.current) open(currentTarget);
        dragged.current = false;
      }}
    >
      {name}
      {several ? <small className="fc-cut">{machineName}</small> : null}
      {ghost
        ? createPortal(
            <div className="fc-entry fc-ghost" data-state={state} data-fits={ghost.fits || undefined} style={{ translate: `calc(${ghost.x}px - 50%) ${ghost.y - 18}px` }}>
              {name}
            </div>,
            dialog,
          )
        : null}
    </button>
  );
}

export function Shelf() {
  const { store } = useCanvas();
  const ids = useBoard(({ model }) => model.shelf, sameList);
  const hidden = useBoard(({ saved }) => saved.shelfHidden);
  if (ids.length === 0) return null;
  return (
    <div
      className="shelf"
      role="group"
      aria-label="Threads that are not on the canvas"
      data-own
      onWheel={({ currentTarget, deltaX, deltaY }) => {
        const list = currentTarget.querySelector(".fc-entries");
        if (list && Math.abs(deltaY) > Math.abs(deltaX)) list.scrollLeft += deltaY;
      }}
    >
      <Act
        icon="shelf"
        label={hidden ? "Show the threads that are not on the canvas" : "Hide these threads"}
        aria-expanded={!hidden}
        onClick={() => store.save({ shelfHidden: !hidden })}
      >
        {ids.length}
      </Act>
      {hidden ? null : (
        <div className="fc-entries">
          {ids.map((id) => (
            <Entry key={id} id={id} />
          ))}
        </div>
      )}
    </div>
  );
}
