import * as DateTime from "effect/DateTime";
import { useMemo } from "react";

import { useQuietThreadVisibleTurnItems, useThreadHistory, useThreadOutline, useThreadStatus } from "~/state/entities";

import { decisionsFrom } from "../core/decisions";
import type { FoyerAnswers, FoyerThreadRef } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useQuietThreadVisibleTurnItems>[0]>;

/** False in the stand-in for this file. */
export const knowsDecisions = () => true;

/**
 * The answered question cards in the part of a thread that T3 has loaded, or null until it has loaded any.
 * T3's thread list does not have them, so this loads the thread for as long as the caller is mounted.
 */
export function useAnswers({ environmentId, id }: FoyerThreadRef, completedAt: number | null): FoyerAnswers | null {
  const ref = { environmentId, threadId: id } as ThreadRef;
  const status = useThreadStatus(ref);
  const rows = useQuietThreadVisibleTurnItems(ref);
  const { hasMoreHistory, gaps } = useThreadHistory(ref);
  const gap = gaps?.[0]?.seamItemId ?? null;
  const runs = useThreadOutline(ref)?.projection.runs;
  // T3 first shows the copy it kept from the last visit, which can end before the newest run did.
  const current =
    completedAt === null ||
    runs?.some((run) => run.completedAt !== null && DateTime.toEpochMillis(run.completedAt) === completedAt) === true;
  return useMemo(() => {
    if (status !== "live" || !current) return null;
    const times = rows.flatMap(({ item }) => (item.startedAt ? [DateTime.toEpochMillis(item.startedAt)] : []));
    return {
      decisions: rows.flatMap(({ item }) =>
        // Another agent can answer a card as well, and that is no decision of the person's.
        item.type === "user_input_request" && item.questionAnswer && item.answeredBy === undefined
          ? decisionsFrom({
              id: item.requestId,
              asked: item.startedAt ? DateTime.toEpochMillis(item.startedAt) : 0,
              at: item.completedAt ? DateTime.toEpochMillis(item.completedAt) : 0,
              questions: item.questions,
              answers: item.questionAnswer.answers,
            })
          : [],
      ),
      readAt: Date.now(),
      oldest: Math.min(...times, Date.now()),
      steps: rows.length,
      more: hasMoreHistory,
      gap,
    };
  }, [status, current, rows, hasMoreHistory, gap]);
}
