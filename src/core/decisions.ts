// What was asked in question cards and what the answer was, kept as the decisions of a project.

export interface Decision {
  /** The question's own name, so a thread that was forked from another does not list it twice. */
  readonly key: string;
  readonly topic: string;
  readonly question: string;
  readonly answer: string;
  /** When the card came up, and when it was answered. */
  readonly asked: number;
  readonly at: number;
}

/** What is known of one thread. */
export interface Record {
  /** The state of the thread this was read from. */
  readonly mark: number;
  /** Everything up to here has been read. */
  readonly until: number;
  /** Everything since then was in view, without a gap. */
  readonly from: number;
  /** Whether the reading ever got to the thread's beginning. */
  readonly whole: boolean;
  readonly decisions: ReadonlyArray<Decision>;
}

const LONGEST = 600;
const short = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text);

/** Agents send one answer as text and several as a list. */
export function answerText(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) return value.map(answerText).filter(Boolean).join(", ");
  if (typeof value === "object" && value !== null) return answerText((value as { answers?: unknown }).answers);
  return typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

export function decisionsFrom(
  request: {
    readonly id: string;
    readonly asked: number;
    readonly at: number;
    readonly questions: ReadonlyArray<{ readonly id: string; readonly header?: string; readonly question: string }>;
    readonly answers: Readonly<{ [id: string]: unknown }>;
  },
): ReadonlyArray<Decision> {
  return request.questions.flatMap(({ id, header = "", question }) => {
    const answer = answerText(request.answers[id]);
    return answer === ""
      ? []
      : [{ key: `${request.id}:${id}`, topic: short(header.trim()), question: short(question.trim()), answer: short(answer), asked: request.asked, at: request.at }];
  });
}

/**
 * Adds what was read just now. A look at the whole thread replaces what was known.
 * A thread can be taken back to an earlier message, and its later answers go with it.
 */
export function merged(before: Record | undefined, now: Record): Record {
  if (now.whole || !before) return now;
  const known = new Map(before.decisions.filter(({ asked }) => asked < now.from).map((decision) => [decision.key, decision]));
  for (const decision of now.decisions) known.set(decision.key, decision);
  return { ...now, whole: before.whole, decisions: [...known.values()] };
}

/** Whether older pages of a thread can still hold answers nobody has read. */
export const needsOlder = (before: Record | undefined, oldest: number) => !before?.whole || oldest > before.until;

/** Newest first, each once, and only those with every word of `query` in them. */
export function listed<T extends Decision>(decisions: ReadonlyArray<T>, query: string): ReadonlyArray<T> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const seen = new Set<string>();
  return decisions
    .toSorted((a, b) => b.at - a.at)
    .filter(({ key, topic, question, answer }) => {
      if (seen.has(key)) return false;
      seen.add(key);
      const text = `${topic} ${question} ${answer}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
}
