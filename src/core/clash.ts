// Finds files that two agents of one thread changed within a few minutes of each other.
// The later one can have written over the earlier one's work without knowing it.
import type { FileAct } from "./activity";

export interface AgentActs {
  readonly id: string;
  readonly name: string;
  readonly acts: ReadonlyArray<FileAct>;
}

export interface Clash {
  readonly key: string;
  readonly path: string;
  /** The last of the two changes. */
  readonly at: number;
  /** The one that changed the file last comes second. */
  readonly agents: readonly [string, string];
}

export const CLASH_WINDOW = 5 * 60_000;

/** One entry for each file, newest first. */
export function clashes(agents: ReadonlyArray<AgentActs>, now: number, keep = 30 * 60_000): ReadonlyArray<Clash> {
  const edits = agents
    .flatMap(({ id, name, acts }) =>
      acts
        // Reading is harmless, and a guess from a shell command is too weak to warn about.
        .filter(({ act, guessed }) => act !== "read" && act !== "git" && !guessed)
        .map(({ path, at }) => ({ id, name, path, at })),
    )
    .sort((a, b) => a.at - b.at);
  const last = new Map<string, Map<string, (typeof edits)[number]>>();
  const found = new Map<string, Clash>();
  for (const edit of edits) {
    const others = last.get(edit.path) ?? new Map<string, typeof edit>();
    const rival = [...others.values()]
      .filter(({ id, at }) => id !== edit.id && edit.at - at <= CLASH_WINDOW)
      .sort((a, b) => b.at - a.at)[0];
    if (rival && now - edit.at <= keep) {
      found.set(edit.path, {
        key: `${edit.path}:${[rival.id, edit.id].sort().join(":")}`,
        path: edit.path,
        at: edit.at,
        agents: [rival.name, edit.name],
      });
    }
    others.set(edit.id, edit);
    last.set(edit.path, others);
  }
  return [...found.values()].sort((a, b) => b.at - a.at);
}
