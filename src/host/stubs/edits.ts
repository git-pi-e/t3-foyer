import type { FoyerEdit, FoyerSaved, FoyerThreadRef } from "../types";

const NONE: ReadonlyArray<FoyerEdit> = [];

export const useEdits = (_thread: FoyerThreadRef) => NONE;
export const useEditDiff = (_environmentId: string, _edit: FoyerEdit): string | null => null;
export const useReplaceText =
  () => async (_environmentId: string, _root: string, _path: string, _before: string, _after: string): Promise<FoyerSaved> =>
    "refused";
