import * as DateTime from "effect/DateTime";

import {
  useAssistantMessageText,
  useQuietThreadVisibleTurnItems,
  useThreadOutline,
  useThreadStatus,
} from "~/state/entities";

import type { FoyerThreadRef } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useQuietThreadVisibleTurnItems>[0]>;

/** False in the stand-in for this file. */
export const readsReplies = () => true;

/**
 * The text an agent ended with at `completedAt`, or null until T3 has loaded that much of the thread.
 * T3's thread list carries no text, so this loads the thread for as long as the caller is mounted.
 */
export function useLastReply({ environmentId, id }: FoyerThreadRef, completedAt: number): string | null {
  const ref = { environmentId, threadId: id } as ThreadRef;
  const status = useThreadStatus(ref);
  const rows = useQuietThreadVisibleTurnItems(ref);
  const last = rows.findLast(({ item }) => item.type === "assistant_message" || item.type === "user_message");
  const own = last?.item.type === "assistant_message" ? last : undefined;
  const text = useAssistantMessageText(ref, own?.item.id);
  const runs = useThreadOutline(ref)?.projection.runs;
  // T3 first shows the copy it kept from the last visit, and calls it live as well. That one has not seen this run end.
  const ended = runs?.some((run) => run.completedAt !== null && DateTime.toEpochMillis(run.completedAt) === completedAt);
  if (status !== "live" || !ended) return null;
  // Nothing is left of a thread that was taken back to its start.
  return own === undefined ? "" : text;
}
