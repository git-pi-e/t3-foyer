import type { FoyerThreadRef, FoyerUsage } from "../types";

export const knowsUsage = () => false;
export const useUsage = (_thread: FoyerThreadRef): FoyerUsage | null => null;
