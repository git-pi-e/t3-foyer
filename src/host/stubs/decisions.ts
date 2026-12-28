import type { FoyerAnswers, FoyerThreadRef } from "../types";

export const knowsDecisions = () => false;
export const useAnswers = (_thread: FoyerThreadRef, _completedAt: number | null): FoyerAnswers | null => null;
