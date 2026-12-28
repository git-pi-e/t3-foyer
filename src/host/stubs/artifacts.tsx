import type { FoyerArtifact, FoyerThreadRef } from "../types";

const NONE: ReadonlyArray<FoyerArtifact> = [];
export const useArtifacts = (_thread: FoyerThreadRef | null) => NONE;
export const useOpenArtifactFile = () => () => {};
export const ArtifactPage = () => null;
