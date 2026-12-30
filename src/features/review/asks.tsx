// Questions that agents only wrote in their last reply.
// T3's thread list carries no text, so each finished thread is loaded once, one at a time, and the answer is kept.
import { useEffect, useEffectEvent, useState, useSyncExternalStore, type ReactNode } from "react";

import { writtenAsk } from "../../core/ask";
import { batched } from "../../core/batch";
import { useConfig } from "../../core/config";
import { DAY } from "../../core/format";
import { readsReplies, useLastReply } from "../../host/replies";
import { useThreads } from "../../host/threads";
import type { FoyerThread } from "../../host/types";
import { whenIdle } from "../../ui/idle";

const KEY = "foyer:asks:v1";
/** The threads that are looked at, newest first. More are remembered, or the newest would be forgotten and read again. */
const MOST = 200;
const REMEMBERED = 1_000;
const PATIENCE = 20_000;
/** How long a machine that did not answer is left alone. */
const PAUSE = 2 * 60_000;
/** Nobody waits for this, so the app gets its start to itself. */
const START = 3_000;
/** The pause between two threads, which leaves the thread on screen its share. */
const REST = 150;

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

function write() {
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...found]));
  } catch {
    // Without storage, the threads are read again after a reload.
  }
}

// A first start reads up to 200 threads in a row. What is lost in a crash is simply read again.
const writeSoon = batched(write);

function keep(key: string, entry: Found) {
  const next = new Map(found);
  next.delete(key);
  next.set(key, entry);
  found = new Map([...next].slice(-REMEMBERED));
  for (const listener of listeners) listener();
}

const settledDown = ({ state, settled, snoozed, completedAt }: FoyerThread) =>
  state === "ready" && !settled && !snoozed && completedAt !== null;

const NONE: ReadonlyMap<string, string> = new Map();
let lastAsks = NONE;
const answered = new WeakMap<ReadonlyArray<FoyerThread>, { readonly known: ReadonlyMap<string, Found>; readonly asks: ReadonlyMap<string, string> }>();

/**
 * The questions among `threads`. Most threads that are read hold none, so the answer is mostly the same as before.
 * Everyone then gets the map they already have, and nothing that is built on it is drawn again.
 */
function asksOf(known: ReadonlyMap<string, Found>, threads: ReadonlyArray<FoyerThread>): ReadonlyMap<string, string> {
  const last = answered.get(threads);
  if (last?.known === known) return last.asks;
  const next = new Map(
    threads.flatMap((thread) => {
      const entry = known.get(thread.key);
      return settledDown(thread) && entry?.ask && entry.at === thread.completedAt ? [[thread.key, entry.ask] as const] : [];
    }),
  );
  const before = last?.asks ?? lastAsks;
  const isSame = next.size === before.size && [...next].every(([key, ask]) => before.get(key) === ask);
  const asks = isSame ? before : next.size === 0 ? NONE : next;
  answered.set(threads, { known, asks });
  lastAsks = asks;
  return asks;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The written question of each thread that still waits for an answer, by thread. */
export function useAsks(threads: ReadonlyArray<FoyerThread>): ReadonlyMap<string, string> {
  const { features } = useConfig();
  // Asked for the questions and not for all that was read, so reading a thread without one draws nothing again.
  const asks = useSyncExternalStore(subscribe, () => asksOf(found, threads));
  return features.writtenQuestions ? asks : NONE;
}

/** Takes a question off the lists until the thread asks again. A person did this, so it is written at once. */
export const dismissAsk = ({ key, completedAt }: FoyerThread) => {
  keep(key, { at: completedAt ?? 0, ask: null });
  write();
};

const turnOf = ({ key, completedAt }: FoyerThread) => `${key}:${completedAt}`;

function Read({ thread, onGiveUp }: { readonly thread: FoyerThread; readonly onGiveUp: () => void }) {
  const reply = useLastReply(thread, thread.completedAt ?? 0);
  useEffect(() => {
    if (reply === null) return;
    keep(thread.key, { at: thread.completedAt ?? 0, ask: writtenAsk(reply) });
    writeSoon();
  }, [reply, thread]);
  // The timer runs from the start, however often the list around this is drawn again.
  const giveUp = useEffectEvent(onGiveUp);
  useEffect(() => {
    const timer = setTimeout(() => giveUp(), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  return null;
}

/** Leaves a pause before the next thread is loaded. */
function Rested({ children }: { readonly children: ReactNode }) {
  const [isRested, setRested] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setRested(true), REST);
    return () => clearTimeout(timer);
  }, []);
  return isRested ? children : null;
}

/** False until the app has had a quiet moment after its start, and while nobody can see the window. */
function useQuietTime(): boolean {
  const [hasStarted, setStarted] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => whenIdle(() => setStarted(true)), START);
    return () => clearTimeout(timer);
  }, []);
  const isSeen = useSyncExternalStore(
    (listener) => {
      document.addEventListener("visibilitychange", listener);
      return () => document.removeEventListener("visibilitychange", listener);
    },
    () => !document.hidden,
  );
  return hasStarted && isSeen;
}

/** Reads the threads that finished since the last look. */
export function AskReader() {
  const { features } = useConfig();
  const isQuiet = useQuietTime();
  // Until then nothing is counted either. The list of threads changes with every run that starts or ends.
  // Both outlive the reader, which goes whenever the window is hidden. It would otherwise wait for the same dead thread on every return.
  // A machine that is offline never sends its threads, and must not hold up the others.
  const paused = useState<ReadonlyMap<string, number>>(new Map());
  // Those that took too long, the one that waited longest first.
  const late = useState<ReadonlyArray<string>>([]);
  return features.writtenQuestions && readsReplies() && isQuiet ? <Reader paused={paused} late={late} /> : null;
}

type Kept<T> = readonly [T, (next: (before: T) => T) => void];

function Reader({
  paused: [paused, setPaused],
  late: [late, setLate],
}: {
  readonly paused: Kept<ReadonlyMap<string, number>>;
  readonly late: Kept<ReadonlyArray<string>>;
}) {
  const { home } = useConfig();
  const threads = useThreads();
  const known = useSyncExternalStore(subscribe, () => found);
  useEffect(() => {
    if (paused.size === 0) return;
    const now = Date.now();
    const timer = setTimeout(
      () => setPaused((before) => new Map([...before].filter(([, until]) => until > Date.now()))),
      Math.max(0, Math.min(...paused.values()) - now) + 50,
    );
    return () => clearTimeout(timer);
  }, [paused]);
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
    <Rested key={turn}>
      <Read
        thread={next}
        onGiveUp={() => {
          setLate((before) => [...before.filter((other) => other !== turn), turn].slice(-MOST));
          // One thread that never loads is no reason to doubt its machine again and again.
          const pausing = late.includes(turn) ? turn : next.environmentId;
          setPaused((before) => new Map(before).set(pausing, Date.now() + PAUSE));
        }}
      />
    </Rested>
  );
}
