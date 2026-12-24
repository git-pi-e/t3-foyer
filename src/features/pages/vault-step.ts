import { useConfig } from "../../core/config";
import { nextStepFrom, statusNotePath } from "../../core/model";
import { useFile, useLocalEnvironment } from "../../host/files";
import type { FoyerProject } from "../../host/types";

/** The next step written in the project's status note, or an empty string. */
export function useVaultStep(project: FoyerProject): string {
  const config = useConfig();
  const local = useLocalEnvironment();
  const path = config.vault.path === "" ? null : statusNotePath(config, project);
  const note = useFile(local, config.vault.path, path);
  return note.data?.exists ? nextStepFrom(note.data.text) : "";
}
