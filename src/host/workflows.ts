import { useAtomValue } from "@effect/atom-react";
import { groupWorkflowRuns, workflowRunState } from "@t3tools/client-runtime/workflows";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRouter } from "@tanstack/react-router";
import { useMemo } from "react";

import { useWorkflowEnvironmentIds } from "~/components/workflows/useWorkflowEnvironmentIds";
import { serverEnvironment } from "~/state/server";

import type { FoyerRun, FoyerRuns } from "./types";

// The type comes from the function itself, because T3 moves its type files more often than its functions.
type Node = ReturnType<typeof groupWorkflowRuns>["needsYou"][number];

const runKeys = (environmentId: string, { run, children }: Node): string[] => [
  `${environmentId}:${run.runId}`,
  ...children.flatMap((child) => runKeys(environmentId, child)),
];

function present(environmentId: string, node: Node): FoyerRun {
  const { run, questions } = node;
  const asked = (questions[0]?.request as { title?: unknown } | undefined)?.title;
  const why = run.status === "paused" && run.detail ? `Paused: ${run.detail}` : workflowRunState(node).word;
  return {
    key: `${environmentId}:${run.runId}`,
    environmentId,
    id: run.runId,
    title: run.title || run.workflow,
    workflow: run.workflow,
    detail: typeof asked === "string" ? asked : why,
    runKeys: runKeys(environmentId, node),
  };
}

/** Workflow runs that have not ended, on every connected machine that has workflows on. */
export function useWorkflowRuns(): FoyerRuns {
  const live = useAtomValue(serverEnvironment.workflowsLiveAcross(JSON.stringify(useWorkflowEnvironmentIds())));
  return useMemo(() => {
    const waiting: FoyerRun[] = [];
    const running: FoyerRun[] = [];
    for (const { environmentId, result } of live) {
      const snapshot = Option.getOrUndefined(AsyncResult.value(result));
      if (!snapshot) continue;
      const groups = groupWorkflowRuns(snapshot.workflows, snapshot.runs, snapshot.questions);
      waiting.push(...groups.needsYou.map((node) => present(environmentId, node)));
      for (const { active } of groups.workflows) {
        running.push(...active.map((node) => present(environmentId, node)));
      }
    }
    return { waiting, running };
  }, [live]);
}

/** Shows a run on T3's Workflows page. */
export function useOpenRun() {
  const router = useRouter();
  return ({ environmentId, id }: FoyerRun) =>
    void router.navigate({ to: "/workflows", search: { env: environmentId, run: id } } as never);
}
