import { useEffect, useRef, useState } from "react";

import { newActs, type FileAct } from "../../core/activity";

/** How long a file stays lit, and a folder opened for it stays open. */
const GLOW = 10_000;

export interface Live {
  /** Lit files, and when each goes dark. */
  readonly lit: ReadonlyMap<string, number>;
  readonly latest: string | null;
  /** Changes with every new act, so the same file can be shown twice in a row. */
  readonly pulse: number;
}

/** Lights up what the agent touches from now on. Work that was already there stays dark. */
export function useLive(acts: ReadonlyArray<FileAct>): Live {
  const seen = useRef<ReadonlySet<string>>(new Set());
  const [live, setLive] = useState<Live>({ lit: new Map(), latest: null, pulse: 0 });
  useEffect(() => {
    const now = Date.now();
    const fresh = newActs(acts, seen.current, now);
    seen.current = new Set(acts.map(({ key }) => key));
    const latest = fresh.at(-1);
    if (!latest) return;
    setLive(({ lit, pulse }) => ({
      lit: new Map([...lit, ...fresh.map(({ path }) => [path, now + GLOW] as const)]),
      latest: latest.path,
      pulse: pulse + 1,
    }));
  }, [acts]);
  useEffect(() => {
    if (live.lit.size === 0) return;
    const next = Math.min(...live.lit.values());
    const timer = setTimeout(
      () => {
        const now = Date.now();
        setLive((current) => ({
          ...current,
          lit: new Map([...current.lit].filter(([, until]) => until > now)),
        }));
      },
      Math.max(0, next - Date.now()) + 20,
    );
    return () => clearTimeout(timer);
  }, [live.lit]);
  return live;
}
