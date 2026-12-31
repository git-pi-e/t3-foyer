import * as DateTime from "effect/DateTime";
import { useMemo, useRef } from "react";

import { useRightPanelStore } from "~/rightPanelStore";
import {
  useQuietThreadShell,
  useQuietThreadVisibleTurnItems,
  useThreadCheckpointSummaries,
  useThreadHistory,
  useThreadOutline,
  useThreadStatus,
} from "~/state/entities";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";

import type { ToolCall } from "../core/activity";
import type { FoyerThreadRef, FoyerToolCalls, FoyerTurn } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useQuietThreadVisibleTurnItems>[0]>;
type Item = ReturnType<typeof useQuietThreadVisibleTurnItems>[number]["item"];

const refOf = ({ environmentId, id }: FoyerThreadRef) => ({ environmentId, threadId: id }) as ThreadRef;

/** The file a read tool was pointed at. Agents name the field differently. */
function readPath(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const fields = input as Record<string, unknown>;
  const path = ["file_path", "path", "filePath", "notebook_path"]
    .map((name) => fields[name])
    .find((value) => typeof value === "string" && value !== "");
  return typeof path === "string" ? path : null;
}

/**
 * Codex starts a shell for each command, and Claude goes on in the last one.
 * One thread can hold both. Only the item's id says who made it, and an id of another kind leaves it open.
 */
function shellOf(id: string): ToolCall["shell"] {
  const [, agent] = /^turn-item:provider:(codex|claudeAgent):/.exec(id) ?? [];
  return agent === "codex" ? "fresh" : agent === "claudeAgent" ? "kept" : undefined;
}

/** A step that ended well, or one that is still at it. */
function toolCallOf(item: Item): ToolCall | null {
  if (item.status !== "completed" && item.status !== "running") return null;
  const call = {
    id: item.id,
    run: item.runId ?? "",
    at: item.completedAt ? DateTime.toEpochMillis(item.completedAt) : Date.now(),
    command: null,
    files: [],
  };
  if (item.type === "command_execution") {
    // Claude only gives a number when a command failed, so no number means it worked.
    // T3 also guesses from words such as "not found" in the output, but a file that was read can hold those.
    return (item.exitCode ?? 0) === 0 ? { ...call, command: item.input, shell: shellOf(item.id) } : null;
  }
  if (item.type === "file_change") {
    if (item.changes && item.changes.length > 0) {
      return {
        ...call,
        files: item.changes.map(({ operation, path, oldPath }) => ({ operation, path, from: oldPath })),
      };
    }
    // T3 writes one of these in place of a name when the agent gave none.
    if (/^(\w+ result|file|file change|generated-image|apply_patch|patch|edit|write|create|delete)$/i.test(item.fileName)) {
      return null;
    }
    return { ...call, files: [{ operation: item.operation ?? "write", path: item.fileName }] };
  }
  if (item.type === "dynamic_tool" && /^(read|read_?file|view|view_?image)$/i.test(item.toolName ?? "")) {
    const path = readPath(item.input);
    // Pi puts an @ in front of a file it was pointed at.
    return path === null ? null : { ...call, files: [{ operation: "read", path: path.replace(/^@(?=[./])/, "") }] };
  }
  return null;
}

// T3 keeps an item's identity until it changes, so a long thread only pays for what is new.
const calls = new WeakMap<Item, ToolCall | null>();

function remembered(item: Item): ToolCall | null {
  const before = calls.get(item);
  if (before !== undefined) return before;
  const call = toolCallOf(item);
  calls.set(item, call);
  return call;
}

/** False in the stand-in for this file, so a build without the data shows no empty history. */
export const knowsActivity = () => true;

const sameCalls = (left: ReadonlyArray<ToolCall>, right: ReadonlyArray<ToolCall>) =>
  left.length === right.length && left.every((call, index) => call === right[index]);

/** The tool calls in the part of a thread that T3 has loaded, oldest first. */
export function useToolCalls(thread: FoyerThreadRef): FoyerToolCalls {
  const ref = refOf(thread);
  const rows = useQuietThreadVisibleTurnItems(ref);
  const { hasMoreHistory } = useThreadHistory(ref);
  // A command can outlive its turn, such as a server left running. That is no longer what the agent is on.
  const working = useThreadOutline(ref)?.projection.runs.find(({ completedAt }) => completedAt === null)?.id ?? null;
  const before = useRef<Pick<FoyerToolCalls, "calls" | "running">>({ calls: [], running: [] });
  return useMemo(() => {
    const ofStatus = (status: Item["status"], run: string | null) =>
      rows.flatMap(({ item }) => (item.status === status && (run === null || item.runId === run) ? (remembered(item) ?? []) : []));
    // The same lists as long as nothing in them changed, so the panel only works when there is something new.
    const keep = (next: ReadonlyArray<ToolCall>, last: ReadonlyArray<ToolCall>) => (sameCalls(next, last) ? last : next);
    const found = keep(ofStatus("completed", null), before.current.calls);
    const running = keep(working === null ? [] : ofStatus("running", working), before.current.running);
    before.current = { calls: found, running };
    // T3 sends a finished turn as its first step and a count of the others.
    const folded = rows.flatMap(({ item, sourceItemId }) =>
      item.deferredWork ? [{ anchor: sourceItemId, steps: item.deferredWork.itemCount }] : [],
    );
    return { calls: found, running, folded, more: hasMoreHistory };
  }, [rows, hasMoreHistory, working]);
}

/**
 * Whether T3 has a thread from its server and nothing runs in it. One look at such a thread is enough.
 * Watching a thread keeps a connection to it open, so a caller that only needs one look lets go after this.
 */
export function useSettled(thread: FoyerThreadRef, endedAt = 0): boolean {
  const ref = refOf(thread);
  const status = useThreadStatus(ref);
  const runs = useThreadOutline(ref)?.projection.runs;
  if (status !== "live" || runs === undefined || runs.some((run) => run.completedAt === null)) return false;
  // T3 first shows the copy it kept from an earlier look, and calls that live as well. It has not seen a later run end.
  // The thread that started an agent notes its end a moment after the agent's own run, so a few seconds are allowed.
  return endedAt === 0 || runs.some((run) => run.completedAt !== null && DateTime.toEpochMillis(run.completedAt) >= endedAt - 5_000);
}

/** Asks T3 for the steps of a folded turn, for a part it left out, or without either for the page before the oldest loaded turn. */
export function useLoadEarlier() {
  const load = useAtomCommand(threadEnvironment.loadEarlierHistory, { reportFailure: false });
  return async (thread: FoyerThreadRef, anchor: string | null, gap: string | null = null): Promise<boolean> => {
    const { environmentId, threadId } = refOf(thread);
    const result = await load({
      environmentId,
      input:
        anchor !== null
          ? { threadId, workAnchorId: anchor as Item["id"] }
          : gap !== null
            ? { threadId, gapSeamItemId: gap }
            : { threadId },
    });
    return result._tag === "Success" && result.value._tag !== "error";
  };
}

/** Whether another agent started this thread as its helper. */
export function useHelper(thread: FoyerThreadRef): boolean {
  return useQuietThreadShell(refOf(thread))?.lineage.relationshipToParent === "subagent";
}

/** The thread's own checkout, or null when it works in the project folder. */
export function useWorktree(thread: FoyerThreadRef): string | null {
  return useQuietThreadShell(refOf(thread))?.worktreePath ?? null;
}

/** What each finished turn changed, newest first. */
export function useTurns(thread: FoyerThreadRef): ReadonlyArray<FoyerTurn> {
  const summaries = useThreadCheckpointSummaries(refOf(thread));
  return useMemo(
    () =>
      summaries
        .filter(({ files }) => files.length > 0)
        .map(({ runId, checkpointTurnCount, files, filesTotal, completedAt }) => ({
          key: runId,
          number: checkpointTurnCount,
          at: Date.parse(completedAt),
          files: files.map(({ path, additions, deletions }) => ({ path, added: additions, removed: deletions })),
          total: filesTotal?.count ?? files.length,
        }))
        .toReversed(),
    [summaries],
  );
}

/** Opens a file of the thread in T3's own panel, as the tab that the next file replaces. */
export function useOpenFile() {
  return (thread: FoyerThreadRef, path: string) =>
    useRightPanelStore.getState().openFile(refOf(thread), path, undefined, "preview");
}
