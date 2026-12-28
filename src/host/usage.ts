import { keptProviderTurns, latestProviderTurnTokenUsage } from "@t3tools/client-runtime/state/context-window";
import { useMemo } from "react";

import { useThreadHistory, useThreadOutline } from "~/state/entities";

import type { TurnUsage } from "../core/usage";
import type { FoyerThreadRef, FoyerUsage } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useThreadOutline>[0]>;

function startsAtOne(turns: ReadonlyArray<{ readonly providerThreadId: string | null; readonly ordinal: number }>): boolean {
  const first = new Map<string | null, number>();
  for (const { providerThreadId, ordinal } of turns) {
    first.set(providerThreadId, Math.min(ordinal, first.get(providerThreadId) ?? Infinity));
  }
  return [...first.values()].every((ordinal) => ordinal <= 1);
}

/** False in the stand-in for this file, so a build without the data shows no empty counter. */
export const knowsUsage = () => true;

/** What the thread has used so far, and until when its prompt cache is warm. Null until T3 has loaded it. */
export function useUsage({ environmentId, id }: FoyerThreadRef): FoyerUsage | null {
  const ref = { environmentId, threadId: id } as ThreadRef;
  const projection = useThreadOutline(ref)?.projection ?? null;
  const { hasMoreHistory } = useThreadHistory(ref);
  return useMemo(() => {
    if (projection === null) return null;
    const kept = keptProviderTurns(projection);
    const active = projection.thread.activeProviderThreadId;
    const latest = latestProviderTurnTokenUsage(kept.filter(({ providerThreadId }) => providerThreadId === active));
    const turns = kept.flatMap((turn): TurnUsage[] => {
      const usage = turn.turnTokenUsage;
      if (!usage || usage.localCommand) return [];
      return [
        {
          model: turn.model ?? usage.models?.[0] ?? projection.thread.modelSelection.model,
          input: usage.inputTokens ?? 0,
          cached: usage.cachedInputTokens ?? 0,
          output: usage.outputTokens ?? 0,
          others: (usage.otherUsage?.inputTokens ?? 0) + (usage.otherUsage?.outputTokens ?? 0),
          untold: usage.hasSubagents === true && usage.otherUsage === undefined,
          complete: usage.usageStatus === "complete",
        },
      ];
    });
    const expires = latest?.promptCacheExpiresAt ? Date.parse(latest.promptCacheExpiresAt) : Number.NaN;
    return {
      turns,
      context: latest?.usedTokens ?? null,
      window: latest?.maxTokens ?? null,
      cacheEndsAt: Number.isFinite(expires) ? expires : null,
      cacheLifetime: latest?.promptCacheTtlMs ?? null,
      // While it works, every request starts the clock again.
      working: projection.runs.some(({ status }) => status === "running" || status === "starting"),
      // Loading more of the chat brings its messages and never the counts. T3 numbers the turns from 1, so a gap shows.
      partial: hasMoreHistory || !startsAtOne(projection.providerTurns),
    };
  }, [projection, hasMoreHistory]);
}
