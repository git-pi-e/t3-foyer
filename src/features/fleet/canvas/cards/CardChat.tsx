// T3's own chat inside a card.
import { useLayoutEffect, useRef } from "react";

import { useCanvas } from "../context";
import type { Card } from "../types";

/** How long a chat counts as in use after the last thing someone did in it. */
const IN_USE = 5_000;
/** Focus is not among them, because T3 focuses the composer by itself when a chat appears. */
const SIGNS = ["pointerdown", "wheel", "keydown", "keyup"] as const;

export function CardChat({ card }: { readonly card: Card }) {
  const canvas = useCanvas();
  const room = useRef<HTMLDivElement>(null);
  const { id, ref } = card;
  const { environmentId, threadId } = ref;

  useLayoutEffect(() => {
    const element = room.current;
    if (!element) return;
    const { api, store, actions } = canvas;
    const ending = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const remove = api.mountChat?.(element, { environmentId, threadId });
    const rest = () => {
      if (element.contains(document.activeElement)) timer = setTimeout(rest, IN_USE);
      else api.engageChat(element, false);
    };
    const use = () => {
      clearTimeout(timer);
      timer = setTimeout(rest, IN_USE);
      api.engageChat(element, true);
      if (store.get().model.cards.get(id)?.news) actions.markRead(id);
    };
    for (const sign of SIGNS) element.addEventListener(sign, use, { capture: true, passive: true, signal: ending.signal });
    return () => {
      ending.abort();
      clearTimeout(timer);
      remove?.();
    };
  }, [canvas, id, environmentId, threadId]);

  return <div ref={room} className="fleet-chat" data-own />;
}
