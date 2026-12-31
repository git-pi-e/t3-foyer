// How a component reads the canvas and T3's live values.
import { createContext, useCallback, useContext, useMemo, useRef, useSyncExternalStore } from "react";

import type { FleetAtom, FleetResult } from "../../../host/fleetTypes";
import type { BoardState, Canvas, Card, ItemId } from "./types";

export const CanvasContext = createContext<Canvas | null>(null);

export function useCanvas(): Canvas {
  const canvas = useContext(CanvasContext);
  if (!canvas) throw new Error("This part is outside the canvas.");
  return canvas;
}

/** Draws again only when the selected part changed. Give `same` for a list or an object that is made anew each time. */
export function useBoard<T>(select: (state: BoardState) => T, same: (a: T, b: T) => boolean = Object.is): T {
  const { store } = useCanvas();
  const last = useRef<{ readonly value: T } | null>(null);
  return useSyncExternalStore(store.subscribe, () => {
    const value = select(store.get());
    if (last.current === null || !same(last.current.value, value)) last.current = { value };
    return last.current.value;
  });
}

export const sameList = <T>(a: ReadonlyArray<T>, b: ReadonlyArray<T>) => a.length === b.length && a.every((entry, index) => entry === b[index]);

export const useCard = (id: ItemId | null | undefined): Card | null => useBoard(({ model }) => (id ? (model.cards.get(id) ?? null) : null));

/**
 * A live value of T3's, for as long as the component is on screen. Undefined without one.
 * `key` says which value it is. `make` runs again only when the key changes.
 */
export function useLive<A>(key: string, make: () => FleetAtom<A> | null | undefined): A | undefined {
  const { api } = useCanvas();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const atom = useMemo(make, [key]);
  const subscribe = useCallback((listener: () => void) => (atom ? api.store.subscribe(atom, listener) : () => {}), [api, atom]);
  return useSyncExternalStore(subscribe, () => (atom ? api.store.get(atom) : undefined));
}

/** The answer inside a result, or null before it came and after a failure. */
export const answerOf = <A>(result: FleetResult<A> | undefined): A | null => (result?._tag === "Success" ? result.value : null);
