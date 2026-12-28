// Questions that agents only wrote in their last reply.
// T3's thread list carries no text, so each finished thread is loaded once, one at a time, and the answer is kept.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { writtenAsk } from "../../core/ask";
import { useConfig } from "../../core/config";
import { DAY } from "../../core/format";
import { readsReplies, useLastReply } from "../../host/replies";
import { useThreads } from "../../host/threads";
import type { FoyerThread } from "../../host/types";

const KEY = "foyer:asks:v1";
/** The threads that are looked at, newest first. More are remembered, or the newest would be forgotten and read again. */
const MOST = 200;
const REMEMBERED = 1_000;
const PATIENCE = 20_000;
/** How long a machine that did not answer is left alone. */
const PAUSE = 2 * 60_000;

interface Found {
  /** When the reply was finished, so a newer one is read again. */
  readonly at: number;
  readonly ask: string | null;
}

function load(): ReadonlyMap<string, Found> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return new Map();
    return new Map(
      saved.filter(
        (entry): entry is [string, Found] =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          typeof entry[1]?.at === "number" &&
          (entry[1].ask === null || typeof entry[1].ask === "string"),
      ),
    );
  } catch {
    return new Map();
  }
}

let found = load();
const listeners = new Set<() => void>();

function keep(key: string, entry: Found) {
  const next = new Map(found);
  next.delete(key);
  next.set(key, entry);
  found = new Map([...next].slice(-REMEMBERED));
  for (const listener of listeners) listener();
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...found]));
  } catch {
    // Without storage, the threads are read again after a reload.
  }
}

const useFound = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => found,
  );

const settledDown = ({ state, settled, snoozed, completedAt }: FoyerThread) =>
  state === "ready" && !settled && !snoozed && completedAt !== null;

const NONE: ReadonlyMap<string, string> = new Map();

/** The written question of each thread that still waits for an answer, by thread. */
export function useAsks(threads: ReadonlyArray<FoyerThread>): ReadonlyMap<string, string> {
  const { features } = useConfig();
  const known = useFound();
  return useMemo(() => {
    if (!features.writtenQuestions) return NONE;
    return new Map(
      threads.flatMap((thread) => {
        const entry = known.get(thread.key);
        return settledDown(thread) && entry?.ask && entry.at === thread.completedAt
          ? [[thread.key, entry.ask] as const]
          : [];
      }),
    );
  }, [features.writtenQuestions, known, threads]);
}

/** Takes a question off the lists until the thread asks again. */
export const dismissAsk = ({ key, completedAt }: FoyerThread) => keep(key, { at: completedAt ?? 0, ask: null });

const turnOf = ({ key, completedAt }: FoyerThread) => `${key}:${completedAt}`;

function Read({ thread, onGiveUp }: { readonly thread: FoyerThread; readonly onGiveUp: () => void }) {
  const reply = useLastReply(thread, thread.completedAt ?? 0);
  // The timer runs from the start, however often the list around this is drawn again.
  const giveUp = useRef(onGiveUp);
  giveUp.current = onGiveUp;
  useEffect(() => {
    if (reply !== null) keep(thread.key, { at: thread.completedAt ?? 0, ask: writtenAsk(reply) });
  }, [reply, thread]);
  useEffect(() => {
    const timer = setTimeout(() => giveUp.current(), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  return null;
}

/** Reads the threads that finished since the last look. */
export function AskReader() {
  const { features, home } = useConfig();
  const threads = useThreads();
  const known = useFound();
  // A machine that is offline never sends its threads, and must not hold up the others.
  const [paused, setPaused] = useState<ReadonlyMap<string, number>>(new Map());
  // Those that took too long, the one that waited longest first.
  const [late, setLate] = useState<ReadonlyArray<string>>([]);
  useEffect(() => {
    if (paused.size === 0) return;
    const now = Date.now();
    const timer = setTimeout(
      () => setPaused((before) => new Map([...before].filter(([, until]) => until > Date.now()))),
      Math.max(0, Math.min(...paused.values()) - now) + 50,
    );
    return () => clearTimeout(timer);
  }, [paused]);
  if (!features.writtenQuestions || !readsReplies()) return null;
  const since = Date.now() - home.days * DAY;
  const next = threads
    .filter((thread) => settledDown(thread) && thread.completedAt! >= since)
    .sort((a, b) => b.completedAt! - a.completedAt!)
    .slice(0, MOST)
    .filter((thread) => known.get(thread.key)?.at !== thread.completedAt)
    .filter((thread) => !paused.has(thread.environmentId) && !paused.has(turnOf(thread)))
    // One that took too long goes behind the others.
    .sort((a, b) => late.indexOf(turnOf(a)) - late.indexOf(turnOf(b)))[0];
  if (!next) return null;
  const turn = turnOf(next);
  return (
    <Read
      key={turn}
      thread={next}
      onGiveUp={() => {
        setLate((before) => [...before.filter((other) => other !== turn), turn].slice(-MOST));
        // One thread that never loads is no reason to doubt its machine again and again.
        const pausing = late.includes(turn) ? turn : next.environmentId;
        setPaused((before) => new Map(before).set(pausing, Date.now() + PAUSE));
      }}
    />
  );
}
