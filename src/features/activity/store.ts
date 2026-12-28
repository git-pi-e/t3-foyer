// How the activity panel was left. It stays on this device and is no part of the exported settings.
import { useSyncExternalStore } from "react";

export type ActivityTab = "tree" | "touched" | "log" | "git" | "turns";

interface PanelState {
  readonly open: boolean;
  readonly tab: ActivityTab;
  readonly follow: boolean;
}

const KEY = "foyer:activity:v1";
const NONE: ReadonlySet<string> = new Set();
const TABS: ReadonlyArray<ActivityTab> = ["tree", "touched", "log", "git", "turns"];

function load(): PanelState {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<PanelState>;
    return {
      open: saved.open === true,
      tab: TABS.includes(saved.tab as ActivityTab) ? (saved.tab as ActivityTab) : "tree",
      follow: saved.follow !== false,
    };
  } catch {
    return { open: false, tab: "tree", follow: true };
  }
}

let state = load();
const listeners = new Set<() => void>();

export function setPanel(change: Partial<PanelState>) {
  state = { ...state, ...change };
  for (const listener of listeners) listener();
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // A full or blocked storage only means the panel forgets this after a reload.
  }
}

export const usePanel = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => state,
  );

const opened = new Map<string, ReadonlySet<string>>();

/** The folders opened by hand in each thread, kept until the app restarts. */
export const openedFolders = (thread: string) => opened.get(thread) ?? NONE;
export function keepFolders(thread: string, folders: ReadonlySet<string>) {
  opened.delete(thread);
  opened.set(thread, folders);
  if (opened.size > 50) opened.delete(opened.keys().next().value!);
}

let toggle: (() => void) | null = null;

/** The shortcut works on the chat that is on screen, and does nothing without one. */
export const toggleActivity = () => toggle?.();

export function answerShortcut(next: () => void) {
  toggle = next;
  return () => {
    if (toggle === next) toggle = null;
  };
}
