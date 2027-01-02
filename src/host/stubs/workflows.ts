import type { FoyerRun, FoyerRuns } from "../types";

const none: FoyerRuns = { waiting: [], running: [] };

export const useWorkflowRuns = () => none;
export const useOpenRun = () => (_run: FoyerRun) => {};
