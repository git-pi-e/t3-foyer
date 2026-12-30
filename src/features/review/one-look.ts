// Which of a thread's agents to keep a connection to.
import { useCallback, useEffect, useMemo, useState } from "react";

import type { FoyerSubagent } from "../../host/types";

/** T3 first shows what it kept from an earlier look at a thread, so a finished one gets this long to bring the rest. */
export const SETTLE = 1_500;
/** A machine that is offline never sends its threads, and must not hold up the others. */
export const PATIENCE = 20_000;
/** Finished agents looked at together. One at a time made a thread with many of them wait for minutes. */
const AT_ONCE = 4;
/** How often one that brings nothing is tried, before it is left alone. */
const TRIES = 2;

export interface Look {
  /** All of it is seen, so the connection can go. */
  readonly onRead: (id: string) => void;
  /** Nothing came in time. It goes behind the others and gets another turn. */
  readonly onLate: (id: string) => void;
}

/**
 * Watching an agent holds a connection to its thread open. One that runs needs that.
 * One that has ended changes nothing more, so those are looked at once, a few at a time, and the look ends each one.
 */
export function useOneLook(agents: ReadonlyArray<FoyerSubagent>): { readonly watched: ReadonlyArray<FoyerSubagent>; readonly look: Look } {
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const [late, setLate] = useState<ReadonlyArray<string>>([]);
  const onRead = useCallback((id: string) => setRead((before) => new Set(before).add(id)), []);
  const onLate = useCallback((id: string) => setLate((before) => [...before, id]), []);
  const tries = (id: string) => late.filter((other) => other === id).length;
  // One that was woken again has more to show when it ends the next time.
  const woken = agents.filter(({ id, endedAt }) => endedAt === null && (read.has(id) || late.includes(id))).map(({ id }) => id);
  const wokenKey = woken.join("\n");
  useEffect(() => {
    if (wokenKey === "") return;
    const again = new Set(wokenKey.split("\n"));
    setRead((before) => new Set([...before].filter((id) => !again.has(id))));
    setLate((before) => before.filter((id) => !again.has(id)));
  }, [wokenKey]);
  const ended = agents
    .filter(({ id, endedAt }) => endedAt !== null && !read.has(id) && tries(id) < TRIES)
    .sort((a, b) => tries(a.id) - tries(b.id))
    .slice(0, AT_ONCE);
  // The same object each time, because a new one would start every agent's timer again.
  const look = useMemo(() => ({ onRead, onLate }), [onRead, onLate]);
  return { watched: agents.filter((agent) => agent.endedAt === null || ended.includes(agent)), look };
}

/** Ends the look at an agent that has ended: soon after T3 has all of it, or as late when nothing comes. */
export function useLookEnd(id: string, settled: boolean, look: Look | null) {
  useEffect(() => {
    if (look === null) return;
    const timer = setTimeout(() => (settled ? look.onRead(id) : look.onLate(id)), settled ? SETTLE : PATIENCE);
    return () => clearTimeout(timer);
  }, [look, settled, id]);
}
