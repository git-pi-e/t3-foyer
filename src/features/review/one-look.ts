// Which of a thread's agents to keep a connection to.
import { useCallback, useEffect, useState } from "react";

import type { FoyerSubagent } from "../../host/types";

/** T3 first shows what it kept from an earlier look at a thread, so a finished one gets this long to bring the rest. */
export const SETTLE = 1_500;
/** A machine that is offline never sends its threads, and must not hold up the others. */
export const PATIENCE = 20_000;

/**
 * Watching an agent holds a connection to its thread open. One that runs needs that.
 * One that has ended changes nothing more, so those are looked at once, one at a time, and `onRead` ends each look.
 */
export function useOneLook(agents: ReadonlyArray<FoyerSubagent>): {
  readonly watched: ReadonlyArray<FoyerSubagent>;
  readonly onRead: (id: string) => void;
} {
  const [read, setRead] = useState<ReadonlySet<string>>(new Set());
  const onRead = useCallback((id: string) => setRead((before) => new Set(before).add(id)), []);
  // One that was woken again has more to show when it ends the next time.
  const woken = agents.filter(({ id, endedAt }) => endedAt === null && read.has(id)).map(({ id }) => id);
  const wokenKey = woken.join("\n");
  useEffect(() => {
    if (wokenKey === "") return;
    const again = new Set(wokenKey.split("\n"));
    setRead((before) => new Set([...before].filter((id) => !again.has(id))));
  }, [wokenKey]);
  const ended = agents.find(({ id, endedAt }) => endedAt !== null && !read.has(id));
  return { watched: agents.filter((agent) => agent.endedAt === null || agent === ended), onRead };
}
