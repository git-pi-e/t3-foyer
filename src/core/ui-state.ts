// Small bits of shared interface state that no setting stores.
import { useSyncExternalStore } from "react";

interface UiState {
  /** Hides the cards and extra controls until the user turns it off. */
  readonly focus: boolean;
  readonly settings: string | null;
  readonly category: string;
}

let state: UiState = { focus: false, settings: null, category: "" };
const listeners = new Set<() => void>();

export function setUi(change: Partial<UiState>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
}

export function useUi(): UiState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
  );
}

export const openSettings = (tab = "features") => setUi({ settings: tab });
export const toggleFocus = () => setUi({ focus: !state.focus });
