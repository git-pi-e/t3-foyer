// Decisions a person saved from a message. T3 does not have them anywhere, so nothing here may drop one by itself.
import type { Decision } from "./decisions";

export interface SavedDecision {
  /** One for each message, so saving again changes it. */
  readonly key: string;
  readonly projectRef: string;
  /** The project's key and title, to find it again on another machine or after it was removed and added. */
  readonly project?: string | undefined;
  readonly projectTitle?: string | undefined;
  readonly environmentId: string;
  readonly threadId: string;
  /** The thread's title at that time, for when the thread is gone. */
  readonly thread: string;
  readonly text: string;
  readonly by: MessageAuthor;
  readonly at: number;
}

/** T3 itself, a schedule or a guest can write a message as well, and those are "other". */
export type MessageAuthor = "you" | "agent" | "other";

export const LONGEST_SAVED = 2_000;
/** Up to here a message is taken as it is. A longer one says more than the decision. */
const SHORT_MESSAGE = 300;

const isSaved = (value: unknown): value is SavedDecision => {
  const entry = value as Partial<SavedDecision> | null;
  return (
    typeof entry === "object" &&
    entry !== null &&
    [entry.key, entry.projectRef, entry.environmentId, entry.threadId, entry.thread, entry.text].every(
      (part) => typeof part === "string",
    ) &&
    [entry.project, entry.projectTitle].every((part) => part === undefined || typeof part === "string") &&
    entry.text !== "" &&
    (entry.by === "you" || entry.by === "agent" || entry.by === "other") &&
    typeof entry.at === "number"
  );
};

export interface SavedList {
  readonly entries: ReadonlyArray<SavedDecision>;
  /** What another version of Foyer wrote and this one does not know. It goes back into the storage as it is. */
  readonly others: ReadonlyArray<unknown>;
}

/** Reads stored or imported text. Null means that it holds no list, which is not the same as an empty one. */
export function readSaved(source: string): SavedList | null {
  try {
    const value: unknown = JSON.parse(source);
    return Array.isArray(value) ? { entries: value.filter(isSaved), others: value.filter((entry) => !isSaved(entry)) } : null;
  } catch {
    return null;
  }
}

/** Adds entries. For the same message, the later one counts. */
export function withSaved(
  known: ReadonlyArray<SavedDecision>,
  added: ReadonlyArray<SavedDecision>,
): ReadonlyArray<SavedDecision> {
  const all = new Map(known.map((entry) => [entry.key, entry]));
  for (const entry of added) {
    const before = all.get(entry.key);
    if (!before || before.at <= entry.at) all.set(entry.key, entry);
  }
  return [...all.values()];
}

/** What to start from without a selection: a short message as it is, or nothing. */
export const draftFor = (message: string): string => {
  const text = message.trim();
  return text.length <= SHORT_MESSAGE ? text : "";
};

interface Place {
  readonly key: string;
  readonly members: ReadonlyArray<{ readonly ref: string }>;
}

/**
 * The project a saved decision belongs to now, or null when T3 lists none that fits.
 * `current` is where its thread is today, because a thread can move to another project.
 */
export function homeOf<P extends Place>(
  { projectRef, project }: SavedDecision,
  current: string | undefined,
  projects: ReadonlyArray<P>,
): P | null {
  const at = (ref: string | undefined) => projects.find(({ members }) => members.some((member) => member.ref === ref));
  // Only a repository has the same key everywhere. The key of a plain folder is made of ids.
  const same = project?.startsWith("repo:") ? projects.find(({ key }) => key === project) : undefined;
  return (current === undefined ? undefined : at(current)) ?? at(projectRef) ?? same ?? null;
}

/**
 * The saved decisions whose thread is in another project than they say, corrected.
 * A thread leaves T3's list when it is archived or deleted, and then nobody can tell any more where it had moved.
 */
export const movedAlong = (
  entries: ReadonlyArray<SavedDecision>,
  threads: ReadonlyArray<{ readonly environmentId: string; readonly id: string; readonly projectRef: string }>,
  projects: ReadonlyArray<Place & { readonly title: string }>,
): ReadonlyArray<SavedDecision> =>
  entries.flatMap((entry) => {
    const now = threads.find(({ environmentId, id }) => environmentId === entry.environmentId && id === entry.threadId)?.projectRef;
    const project = projects.find(({ members }) => members.some(({ ref }) => ref === now));
    return now === undefined || now === entry.projectRef || !project
      ? []
      : [{ ...entry, projectRef: now, project: project.key, projectTitle: project.title }];
  });

const SOURCE = { you: "Saved from your message", agent: "Saved from an agent’s message", other: "Saved from a message" };

/** A saved decision in the shape of an answered question, to list the two together. */
export const asDecision = ({ key, text, by, at }: SavedDecision): Decision => ({
  key,
  topic: "",
  question: SOURCE[by],
  answer: text,
  asked: at,
  at,
});
