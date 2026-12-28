// What a thread has used, and how long its prompt cache stays warm.

export interface TurnUsage {
  readonly model: string;
  /** Everything sent, with what came from the cache. */
  readonly input: number;
  readonly cached: number;
  readonly output: number;
  /** What subagents and compaction used on top. Agents give one figure for all of them. */
  readonly others: number;
  /** It had subagents, and the agent does not say what they used. */
  readonly untold: boolean;
  readonly complete: boolean;
}

export interface ModelUsage {
  readonly model: string;
  readonly fresh: number;
  readonly cached: number;
  readonly output: number;
}

export interface UsageTotals {
  readonly models: ReadonlyArray<ModelUsage>;
  readonly own: number;
  readonly others: number;
  readonly untold: boolean;
  /** False when a turn came without counts, so the sum is a lower bound. */
  readonly complete: boolean;
}

export function totals(turns: ReadonlyArray<TurnUsage>): UsageTotals {
  const models = new Map<string, ModelUsage>();
  let others = 0;
  for (const { model, input, cached, output, others: rest } of turns) {
    const sum = models.get(model) ?? { model, fresh: 0, cached: 0, output: 0 };
    models.set(model, {
      model,
      fresh: sum.fresh + Math.max(0, input - cached),
      cached: sum.cached + Math.min(input, cached),
      output: sum.output + output,
    });
    others += rest;
  }
  const list = [...models.values()]
    .filter(({ fresh, cached, output }) => fresh + cached + output > 0)
    .sort((a, b) => b.fresh + b.output - (a.fresh + a.output));
  return {
    models: list,
    own: list.reduce((sum, { fresh, cached, output }) => sum + fresh + cached + output, 0),
    others,
    untold: turns.some(({ untold }) => untold),
    complete: turns.every(({ complete }) => complete),
  };
}

export type CacheState =
  | { readonly state: "none" }
  | { readonly state: "warm" | "soon"; readonly left: number }
  | { readonly state: "cold"; readonly since: number };

/** `soon` covers the last sixth of the time, and never less than a minute. */
export function cacheState(expiresAt: number | null, lifetime: number | null, now: number): CacheState {
  if (expiresAt === null || !Number.isFinite(expiresAt)) return { state: "none" };
  const left = expiresAt - now;
  if (left <= 0) return { state: "cold", since: -left };
  return { state: left <= Math.max(60_000, (lifetime ?? 0) / 6) ? "soon" : "warm", left };
}

/** 865,372 as 865k. */
export function shortCount(value: number): string {
  if (value < 1_000) return String(Math.round(value));
  const [size, unit] = value < 999_500 ? [value / 1_000, "k"] : value < 999_500_000 ? [value / 1e6, "M"] : [value / 1e9, "B"];
  return `${size < 10 ? size.toFixed(1).replace(/\.0$/, "") : Math.round(size)}${unit}`;
}
