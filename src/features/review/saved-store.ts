// Where saved decisions live on this device. They are the only copy, so a write never starts from memory alone.
import { useSyncExternalStore } from "react";

import { readSaved, withSaved, type SavedDecision, type SavedList } from "../../core/saved";
import { toast } from "../../ui/kit";

const KEY = "foyer:decisions:saved:v1";
const NONE: SavedList = { entries: [], others: [] };

function load(): SavedList {
  try {
    return readSaved(window.localStorage.getItem(KEY) ?? "[]") ?? NONE;
  } catch {
    return NONE;
  }
}

let saved = load().entries;
// Every message on screen asks whether it is among them.
let keys: ReadonlySet<string> = new Set(saved.map(({ key }) => key));
const listeners = new Set<() => void>();

function publish(next: ReadonlyArray<SavedDecision>) {
  saved = next;
  keys = new Set(next.map(({ key }) => key));
  for (const listener of listeners) listener();
}

export const savedHas = (key: string) => keys.has(key);

export const onSaved = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

window.addEventListener("storage", (event) => {
  if (event.key === KEY || event.key === null) publish(load().entries);
});

/** Starts from the storage, because another window may have saved something since. */
function change(work: (known: ReadonlyArray<SavedDecision>) => ReadonlyArray<SavedDecision>): boolean {
  try {
    const source = window.localStorage.getItem(KEY);
    const list = source === null ? NONE : readSaved(source);
    // Text that is no list was damaged by something else. A copy stays behind for whoever wants to repair it.
    if (list === null) window.localStorage.setItem(`${KEY}:damaged`, source ?? "");
    const next = work(list?.entries ?? []);
    window.localStorage.setItem(KEY, JSON.stringify([...next, ...(list?.others ?? [])]));
    publish(next);
    return true;
  } catch {
    toast("This device could not store that, so nothing changed.");
    return false;
  }
}

export const addSaved = (added: ReadonlyArray<SavedDecision>) => change((known) => withSaved(known, added));
export const removeSaved = (key: string) => change((known) => known.filter((entry) => entry.key !== key));

export const useSaved = () => useSyncExternalStore(onSaved, () => saved);
