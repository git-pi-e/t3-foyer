import { useQuietThreadShells } from "~/state/entities";

import { lastOf } from "../core/once";
import type { FoyerThread, ThreadState } from "./types";

type Shell = ReturnType<typeof useQuietThreadShells>[number];

const time = (value: string | null | undefined): number | null => {
  const at = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(at) ? at : null;
};

const WORKING = new Set(["preparing", "queued", "starting", "running", "waiting"]);

function stateOf(thread: Shell): ThreadState {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") return "approval";
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") return "input";
  if (thread.remoteWorking || WORKING.has(thread.runtime?.status ?? "")) return "working";
  if (thread.hasActionableProposedPlan) return "plan";
  const status = thread.latestRun?.status;
  if (thread.runtime?.status === "failed" || status === "failed") {
    return thread.runtime?.lastErrorClass === "usage_limit" ? "limited" : "failed";
  }
  return status === "interrupted" || status === "cancelled" ? "interrupted" : "ready";
}

function present(thread: Shell): FoyerThread {
  const completedAt = time(thread.latestRun?.completedAt);
  const visitedAt = time(thread.lastVisitedAt);
  const createdAt = time(thread.createdAt) ?? 0;
  const state = stateOf(thread);
  return {
    key: `${thread.environmentId}:${thread.id}`,
    environmentId: thread.environmentId,
    id: thread.id,
    projectRef: `${thread.environmentId}:${thread.projectId}`,
    title: thread.title.trim() || "Untitled thread",
    state,
    createdAt,
    updatedAt: Math.max(time(thread.latestUserMessageAt) ?? 0, completedAt ?? 0, createdAt),
    completedAt,
    workingSince:
      state === "working"
        ? (time(thread.runtime?.activityStartedAt) ?? time(thread.latestRun?.startedAt))
        : null,
    unread: completedAt !== null && visitedAt !== null && completedAt > visitedAt,
    settled:
      thread.settledOverride === "settled" ||
      (thread.settledAt !== null && thread.settledOverride !== "active"),
    pinned: thread.pinnedAt !== null,
    snoozed: (time(thread.snoozedUntil) ?? 0) > Date.now(),
    startedBy: thread.source.createdBy,
    provider: thread.providerInstanceId,
    model: thread.modelSelection.model,
    error: thread.runtime?.lastError ?? null,
    preview: (thread.source.latestVisibleMessage?.text ?? "").slice(0, 280),
    runKey: thread.workflowRun ? `${thread.workflowRun.environmentId}:${thread.workflowRun.runId}` : null,
  };
}

// Shells are immutable, so an unchanged thread keeps its presented object.
const presented = new WeakMap<Shell, FoyerThread>();

// T3 hands out the same list until a thread changes, so everyone who asks in between gets one list as well.
const listed = lastOf((shells: ReadonlyArray<Shell>): ReadonlyArray<FoyerThread> =>
  shells.flatMap((shell) => {
    if (
      shell.archivedAt !== null ||
      shell.deletedAt !== null ||
      shell.lineage.relationshipToParent === "subagent" ||
      shell.lineage.sideChat === true
    ) {
      return [];
    }
    const thread = presented.get(shell) ?? present(shell);
    presented.set(shell, thread);
    // A workflow run's agent step stays hidden, as in T3, until it waits for the user.
    return shell.lineage.workflowStep !== true || thread.state === "approval" || thread.state === "input"
      ? [thread]
      : [];
  }),
);

/** Listed threads, and workflow steps that wait. Subagents, archived threads and threads hidden by tag stay out. */
export function useThreads(): ReadonlyArray<FoyerThread> {
  return listed(useQuietThreadShells());
}
