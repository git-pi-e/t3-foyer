// Starting sessions, settling threads and attaching drawings, for Fleet.
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { useMemo } from "react";

import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { projectEnvironment } from "~/state/projects";
import { threadEnvironment } from "~/state/threads";

import type { FleetActions, FleetNewThread } from "./fleetTypes";

type Start = ReturnType<typeof useNewThreadHandler>;
type Machine = Parameters<Start>[0]["environmentId"];

export function useFleetActions(): FleetActions | null {
  const start = useNewThreadHandler();
  return useMemo(
    () => ({
      threadCommands: { startTurn: threadEnvironment.startTurn, settle: threadEnvironment.settle },
      composerDrafts: () => {
        const { addImages, appendPersistedAttachments } = useComposerDraftStore.getState();
        return { addImages, appendPersistedAttachments };
      },
      scratch: async (environmentId) => {
        const result = await runAtomCommand(
          appAtomRegistry,
          projectEnvironment.openScratch,
          { environmentId: environmentId as Machine, input: {} },
          { reportFailure: false },
        );
        return result._tag === "Success" ? result.value : null;
      },
      newThread: (project, options: FleetNewThread) =>
        start(project as Parameters<Start>[0], {
          ...(options.replace ? { replace: true } : {}),
          ...(options.prompt === undefined ? {} : { prompt: options.prompt }),
        }),
    }),
    // T3 makes a new handler on every render, and any of them does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}
