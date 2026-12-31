import type { FoyerThreadRef, FoyerToolCalls } from "../types";

const NONE: FoyerToolCalls = { calls: [], running: [], folded: [], more: false };

export const knowsActivity = () => false;
export const useToolCalls = (_thread: FoyerThreadRef) => NONE;
export const useSettled = (_thread: FoyerThreadRef, _endedAt = 0) => false;
export const useLoadEarlier = () => async () => false;
export const useHelper = (_thread: FoyerThreadRef) => false;
export const useWorktree = (_thread: FoyerThreadRef): string | null => null;
export const useOpenFile = () => () => {};
