import type { FoyerEntry, FoyerFile, Loaded } from "../types";

const nothing: Loaded<never> = {
  data: null,
  error: "This T3 Code version changed how files are read.",
  loading: false,
  refresh: () => {},
};

export const useLocalEnvironment = (): string | null => null;
export const useFolder = (): Loaded<ReadonlyArray<FoyerEntry>> => nothing;
export const useFile = (): Loaded<FoyerFile> => nothing;
export const useWriteFile = () => async () => false;
