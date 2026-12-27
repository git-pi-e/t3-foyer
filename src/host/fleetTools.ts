// Shell sessions, Git status and opening a folder, for Fleet.
import { shellEnvironment } from "~/state/shell";
import { terminalEnvironment } from "~/state/terminal";
import { vcsEnvironment } from "~/state/vcs";

import type { FleetTools } from "./fleetTypes";

export function fleetTools(): FleetTools | null {
  const { open, close, write, resize, observe, attach } = terminalEnvironment;
  return {
    terminal: { open, close, write, resize, observe, attach },
    git: { status: vcsEnvironment.status },
    loadShell: async () => ({ openInEditor: shellEnvironment.openInEditor }),
  };
}
