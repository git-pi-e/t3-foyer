// Shell sessions, Git status, opening a folder and forwarded ports, for Fleet.
import type { appAtomRegistry } from "~/rpc/atomRegistry";
import { shellEnvironment } from "~/state/shell";
import { terminalEnvironment } from "~/state/terminal";
import { vcsEnvironment } from "~/state/vcs";

import type { FleetGitStatus, FleetPorts, FleetResult, FleetTerminalState, FleetTools } from "./fleetTypes";

type Readable<A> = Parameters<typeof appAtomRegistry.get<A>>[0];
type Attach = Parameters<typeof terminalEnvironment.attach>[0];
type Status = Parameters<typeof vcsEnvironment.status>[0];

/** T3 marks its ids with types of their own. The canvas reads them as plain text and hands them back unchanged. */
const plain = <A>(value: unknown) => value as A;

export function fleetTools(): FleetTools | null {
  const { open, close, write, resize, attach } = terminalEnvironment;
  const { status } = vcsEnvironment;
  attach satisfies (target: Attach) => Readable<FleetResult<FleetTerminalState>>;
  status satisfies (target: Status) => Readable<FleetResult<FleetGitStatus | null>>;
  return {
    terminal: plain({ open, close, write, resize, attach }),
    git: { status: plain(status) },
    loadShell: async () => ({ openInEditor: plain(shellEnvironment.openInEditor) }),
    ports: () => plain<FleetPorts | undefined>(window.desktopBridge?.preview) ?? null,
  };
}
