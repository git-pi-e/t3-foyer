import { useEffect, useMemo, useRef, useState } from "react";

import { newActs, type FileAct } from "../../core/activity";

/** How long a file stays lit, and a folder opened for it stays open. */
const GLOW = 10_000;
/** A read is over in a blink. This keeps it marked as current long enough to be noticed. */
const LEAST = 900;

export interface Live {
  /** Lit files, and when each goes dark. The current ones are among them. */
  readonly lit: ReadonlyMap<string, number>;
  /** What the agent is on right now. */
  readonly current: ReadonlyMap<string, FileAct>;
  readonly latest: string | null;
  /** Changes with every new act, so the same file can be shown twice in a row. */
  readonly pulse: number;
}

interface Held {
  readonly act: FileAct;
  readonly since: number;
  /** Infinity while the step runs. */
  readonly until: number;
}

/** The current steps, each for at least a moment. */
function useCurrent(running: ReadonlyArray<FileAct>): ReadonlyMap<string, Held> {
  const [held, setHeld] = useState<ReadonlyMap<string, Held>>(new Map());
  useEffect(() => {
    const now = Date.now();
    setHeld((before) => {
      if (before.size === 0 && running.length === 0) return before;
      const next = new Map(running.map((act) => [act.path, { act, since: before.get(act.path)?.since ?? now, until: Infinity }]));
      for (const [path, last] of before) {
        const until = Math.min(last.until, Math.max(last.since + LEAST, now));
        if (!next.has(path) && until > now) next.set(path, { ...last, until });
      }
      return next;
    });
  }, [running]);
  const ends = Math.min(...[...held.values()].map(({ until }) => until));
  useEffect(() => {
    if (!Number.isFinite(ends)) return;
    const timer = setTimeout(
      () => setHeld((before) => new Map([...before].filter(([, { until }]) => until > Date.now()))),
      Math.max(0, ends - Date.now()) + 20,
    );
    return () => clearTimeout(timer);
  }, [ends, held]);
  return held;
}

/** Lights up what the agent touches from now on, and marks what it is on. Work that was already there stays dark. */
export function useLive(acts: ReadonlyArray<FileAct>, running: ReadonlyArray<FileAct>): Live {
  const seen = useRef<ReadonlySet<string>>(new Set());
  const [past, setPast] = useState<Omit<Live, "current">>({ lit: new Map(), latest: null, pulse: 0 });
  const held = useCurrent(running);
  useEffect(() => {
    const now = Date.now();
    const fresh = newActs(acts, seen.current, now);
    seen.current = new Set(acts.map(({ key }) => key));
    const latest = fresh.at(-1);
    if (!latest) return;
    setPast(({ lit, pulse }) => ({
      lit: new Map([...lit, ...fresh.map(({ path }) => [path, now + GLOW] as const)]),
      latest: latest.path,
      pulse: pulse + 1,
    }));
  }, [acts]);
  const started = running.at(-1)?.path ?? null;
  useEffect(() => {
    if (started !== null) setPast((before) => ({ ...before, latest: started, pulse: before.pulse + 1 }));
  }, [started]);
  useEffect(() => {
    if (past.lit.size === 0) return;
    const next = Math.min(...past.lit.values());
    const timer = setTimeout(
      () => {
        const now = Date.now();
        setPast((current) => ({
          ...current,
          lit: new Map([...current.lit].filter(([, until]) => until > now)),
        }));
      },
      Math.max(0, next - Date.now()) + 20,
    );
    return () => clearTimeout(timer);
  }, [past.lit]);
  return useMemo(
    () => ({
      ...past,
      lit: held.size === 0 ? past.lit : new Map([...past.lit, ...[...held.keys()].map((path) => [path, Infinity] as const)]),
      current: new Map([...held].map(([path, { act }]) => [path, act])),
    }),
    [past, held],
  );
}
