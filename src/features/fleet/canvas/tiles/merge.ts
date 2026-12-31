// Brings the commits of a worktree into the branch that its project folder has checked out.
import { plural } from "../../../../core/format";
import type { Canvas } from "../types";
import { NoAnswer, openHiddenShell } from "./hidden-shell";

/** Both folders are only ever arguments of the script. */
export interface Folders {
  readonly machine: string;
  readonly worktree: string;
  readonly project: string;
}

export type MergeState =
  | { readonly branch: string; readonly ahead: number; readonly behind: number; readonly dirty: number }
  | { readonly blocked: string };

const LOOK = 12_000;
const MERGE = 120_000;

const BLOCKED: Readonly<Record<string, string>> = {
  worktree: "The worktree’s folder is gone.",
  project: "The project’s folder is gone.",
  repository: "The project’s folder is not a Git repository.",
  detached: "The project’s folder has no branch checked out.",
  merging: "The project’s folder is in the middle of another merge.",
  apart: "The two folders have no history in common.",
};

// Git must never wait for a password or an editor here, because nobody would see it.
const SETUP = [
  "export GIT_TERMINAL_PROMPT=0 GIT_EDITOR=true GIT_MERGE_AUTOEDIT=no GIT_ASKPASS=true SSH_ASKPASS=true LC_ALL=C",
  'no() { echo "no $1"; exit; }',
  '[ -d "$1" ] || no worktree',
  '[ -d "$2" ] || no project',
  'git -C "$2" rev-parse --git-dir >/dev/null 2>&1 || no repository',
  'branch=$(git -C "$2" symbolic-ref --short -q HEAD) || no detached',
  // Without this, giving up on our merge would throw away someone else's.
  'git -C "$2" rev-parse --verify -q MERGE_HEAD >/dev/null && no merging',
  'head=$(git -C "$1" rev-parse --verify -q HEAD) || no worktree',
  'git -C "$2" merge-base HEAD "$head" >/dev/null 2>&1 || no apart',
  'dirty=$(git -C "$2" status --porcelain --untracked-files=no | wc -l | tr -d " ")',
];

export const LOOK_SCRIPT = [
  ...SETUP,
  'echo "ahead $(git -C "$2" rev-list --count "HEAD..$head")"',
  'echo "behind $(git -C "$2" rev-list --count "$head..HEAD")"',
  'echo "dirty $dirty"',
  'echo "branch $branch"',
].join("; ");

/** Whether the folder is clean is asked once more here, because it can change between the look and the merge. */
export const MERGE_SCRIPT = [
  ...SETUP,
  '[ "$dirty" = 0 ] || { echo "dirty $dirty"; exit; }',
  'said=$(git -C "$2" merge --no-edit "$head" 2>&1) && { echo "merged $branch"; exit; }',
  'conflicts=$(git -C "$2" diff --name-only --diff-filter=U | wc -l | tr -d " ")',
  'git -C "$2" merge --abort >/dev/null 2>&1',
  '[ "$conflicts" = 0 ] || { echo "conflicts $conflicts"; exit; }',
  'echo "failed $(echo "$said" | tail -n 1)"',
].join("; ");

/** Every line of an answer is a word and what belongs to it. */
async function ask(canvas: Canvas, { machine, worktree, project }: Folders, script: string, within: number) {
  const shell = openHiddenShell(canvas, machine);
  try {
    const lines = await shell.ask(script, [worktree, project], within);
    return new Map(lines.map((line) => [line.split(" ", 1)[0], line.slice(line.indexOf(" ") + 1)]));
  } finally {
    shell.close();
  }
}

export async function readMerge(canvas: Canvas, folders: Folders): Promise<MergeState> {
  const answer = await ask(canvas, folders, LOOK_SCRIPT, LOOK);
  const count = (name: string) => Number(answer.get(name));
  const branch = answer.get("branch");
  const state = { ahead: count("ahead"), behind: count("behind"), dirty: count("dirty") };
  if (branch !== undefined && Object.values(state).every(Number.isInteger)) return { branch, ...state };
  return { blocked: BLOCKED[answer.get("no") ?? ""] ?? "Git gave no answer that makes sense here." };
}

/** Two merges into one folder would trip over each other. */
const busy = new Set<string>();

/** Merges, and gives a text for the person either way. It goes on when the panel closes. */
export async function merge(canvas: Canvas, folders: Folders): Promise<string> {
  const place = `${folders.machine} ${folders.project}`;
  if (busy.has(place)) return "A merge into this folder is already going on.";
  busy.add(place);
  try {
    const answer = await ask(canvas, folders, MERGE_SCRIPT, MERGE);
    const [merged, conflicts, dirty, no] = ["merged", "conflicts", "dirty", "no"].map((name) => answer.get(name));
    if (merged) return `Merged into ${merged}.`;
    if (conflicts) return `${plural(Number(conflicts), "file")} would conflict, so nothing was changed. Merge the project’s branch into this worktree first.`;
    if (dirty) return `The project’s folder has ${plural(Number(dirty), "uncommitted file")}, so nothing was merged.`;
    return BLOCKED[no ?? ""] ?? `Git could not merge: ${answer.get("failed") || "it did not say why"}`;
  } catch (error) {
    if (error instanceof NoAnswer) return "No answer came, so the merge may or may not be done. Look at the project’s folder before you try again.";
    return error instanceof Error ? error.message : "The merge did not start.";
  } finally {
    busy.delete(place);
  }
}
