import type { FoyerEntry, FoyerFile, Loaded } from "../types";

const nothing: Loaded<never> = {
  data: null,
  error: "This T3 Code version changed how files are read.",
  loading: false,
  refresh: () => {},
};
const noSearch = { ...nothing, cut: false };

export const useLocalEnvironment = (): string | null => null;
export const useFolder = (): Loaded<ReadonlyArray<FoyerEntry>> => nothing;
export const useFileSearch = (): Loaded<ReadonlyArray<string>> & { readonly cut: boolean } => noSearch;
export const useFile = (): Loaded<FoyerFile> => nothing;
export const useWriteFile = () => async () => false;
