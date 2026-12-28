import * as DateTime from "effect/DateTime";
import { useMemo } from "react";

import { useThreadOutline } from "~/state/entities";

import type { FoyerSubagent, FoyerThreadRef } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useThreadOutline>[0]>;

const DONE = new Set(["completed", "failed", "cancelled", "interrupted"]);

/** The agents a thread has started, with the ones that run inside Claude or Codex, newest first. */
export function useSubagents({ environmentId, id }: FoyerThreadRef): ReadonlyArray<FoyerSubagent> {
  const subagents = useThreadOutline({ environmentId, threadId: id } as ThreadRef)?.projection.subagents;
  return useMemo(
    () =>
      (subagents ?? [])
        .flatMap(({ childThreadId, title, prompt, status, startedAt, completedAt }): FoyerSubagent[] =>
          childThreadId === null
            ? []
            : [
                {
                  environmentId,
                  id: childThreadId,
                  name: title?.trim() || prompt.trim().split("\n")[0]!.slice(0, 60) || "Subagent",
                  startedAt: startedAt ? DateTime.toEpochMillis(startedAt) : 0,
                  // One that waits to be woken is not done, but it does nothing either.
                  endedAt: completedAt ? DateTime.toEpochMillis(completedAt) : DONE.has(status) || status === "idle" ? 0 : null,
                },
              ],
        )
        .reverse(),
    [subagents, environmentId],
  );
}
