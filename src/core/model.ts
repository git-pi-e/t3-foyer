// Turns threads, projects and files into what the home page shows.
// No React and no T3 imports, so all of it runs in plain Node tests.
import type { FoyerProject, FoyerSchedule, FoyerThread, ThreadState } from "../host/types";
import type { FoyerConfig, ProjectNotes } from "./config";
import { DAY, dateRange, plural, slug, until } from "./format.ts";
import { lastOf } from "./once.ts";

export type Severity = "ask" | "bad" | "warn" | "good";

export interface InboxItem {
  readonly thread: FoyerThread;
  readonly severity: Severity;
  readonly tag: string;
  readonly detail: string;
  readonly action: string;
  /** Read from the text of a reply, so it can be wrong and can be put aside. */
  readonly written?: boolean;
}

const INBOX: Partial<Record<ThreadState, Omit<InboxItem, "thread">>> = {
  approval: {
    severity: "ask",
    tag: "Approve",
    detail: "Wants permission to continue",
    action: "Review",
  },
  input: { severity: "ask", tag: "Answer", detail: "Asked you a question", action: "Answer" },
  plan: { severity: "ask", tag: "Plan", detail: "A plan is ready", action: "Review" },
  failed: { severity: "bad", tag: "", detail: "Run failed", action: "Open" },
  limited: { severity: "warn", tag: "", detail: "Hit a usage limit", action: "Open" },
  interrupted: { severity: "warn", tag: "", detail: "Interrupted", action: "Open" },
};
const RANK: Partial<Record<ThreadState, number>> = {
  approval: 0,
  input: 1,
  // A thread that ended is on the list only for a question it wrote.
  ready: 2,
  plan: 3,
  failed: 4,
  limited: 5,
  interrupted: 6,
};
const NO_ASKS: ReadonlyMap<string, string> = new Map();
const WAITING = new Set<ThreadState>(["approval", "input"]);

const MINUTE = 60_000;

/**
 * Threads that need the user. A request always shows, and the rest drop off after `days`.
 * The sidebar, the header and Home all ask for the same list, so the last answer is kept for them.
 * Each of them has a clock of its own, a few seconds apart. `days` is counted in days, so the minute is exact enough for all.
 */
export const inbox = (
  threads: ReadonlyArray<FoyerThread>,
  days: number,
  now: number,
  /** Questions that agents wrote in plain text, by thread. */
  asks: ReadonlyMap<string, string> = NO_ASKS,
): ReadonlyArray<InboxItem> => inboxAt(threads, days, Math.floor(now / MINUTE) * MINUTE, asks);

const inboxAt = lastOf(function inboxAt(
  threads: ReadonlyArray<FoyerThread>,
  days: number,
  now: number,
  asks: ReadonlyMap<string, string>,
): ReadonlyArray<InboxItem> {
  return threads
    .flatMap((thread): InboxItem[] => {
      const ask = asks.get(thread.key);
      if (ask !== undefined) {
        // An agent that says what to reply has a next step ready, and asks nothing.
        const tag = /[?？؟]/.test(ask) ? "Question" : "Next step";
        return [{ thread, severity: "ask", tag, detail: ask, action: "Reply", written: true }];
      }
      const entry = INBOX[thread.state];
      if (!entry) return [];
      const recent = now - thread.updatedAt <= days * DAY;
      const shown = WAITING.has(thread.state) || (recent && !thread.settled && !thread.snoozed);
      return shown ? [{ ...entry, thread }] : [];
    })
    .sort(
      (a, b) =>
        (RANK[a.thread.state] ?? 9) - (RANK[b.thread.state] ?? 9) ||
        b.thread.updatedAt - a.thread.updatedAt,
    );
});

/**
 * The next thread that waits for an answer, after the one on screen, or null when no other does.
 * A thread leaves the list once it is answered, and then the first one is next.
 */
export function nextWaiting(items: ReadonlyArray<InboxItem>, current: string): FoyerThread | null {
  const waiting = items.filter(({ severity }) => severity === "ask").map(({ thread }) => thread);
  const next = waiting[(waiting.findIndex(({ key }) => key === current) + 1) % Math.max(1, waiting.length)];
  return next && next.key !== current ? next : null;
}

export const running = lastOf((threads: ReadonlyArray<FoyerThread>): ReadonlyArray<FoyerThread> =>
  threads
    .filter(({ state }) => state === "working")
    .sort((a, b) => (a.workingSince ?? a.updatedAt) - (b.workingSince ?? b.updatedAt)),
);

/** Finished since the user last looked, newest first. */
export const readyToReview = (threads: ReadonlyArray<FoyerThread>, asks: ReadonlyMap<string, string> = NO_ASKS) =>
  threads
    .filter((thread) => thread.state === "ready" && thread.unread && !thread.settled && !asks.has(thread.key))
    .sort((a, b) => b.updatedAt - a.updatedAt);

export interface ProjectActivity {
  readonly project: FoyerProject;
  readonly threads: ReadonlyArray<FoyerThread>;
  readonly lastAt: number;
}

/** Projects with their threads, most recently active first. */
export function activity(
  projects: ReadonlyArray<FoyerProject>,
  threads: ReadonlyArray<FoyerThread>,
): ReadonlyArray<ProjectActivity> {
  const byRef = new Map<string, FoyerThread[]>();
  for (const thread of threads) {
    const list = byRef.get(thread.projectRef);
    if (list) list.push(thread);
    else byRef.set(thread.projectRef, [thread]);
  }
  return projects
    .map((project) => {
      const own = project.members
        .flatMap(({ ref }) => byRef.get(ref) ?? [])
        .sort((a, b) => b.updatedAt - a.updatedAt);
      return { project, threads: own, lastAt: own[0]?.updatedAt ?? 0 };
    })
    .sort((a, b) => b.lastAt - a.lastAt || a.project.title.localeCompare(b.project.title));
}

export interface Workspace {
  readonly threads: ReadonlyArray<FoyerThread>;
  readonly projects: ReadonlyArray<ProjectActivity>;
  readonly projectOf: (thread: FoyerThread) => FoyerProject | undefined;
}

/**
 * The projects with their threads. About twenty parts of the page ask for this on every change of a thread.
 * They all get the same objects until one of the two lists is replaced, so nothing that only looks at a project draws again.
 */
export const workspaceOf = lastOf((projects: ReadonlyArray<FoyerProject>, threads: ReadonlyArray<FoyerThread>): Workspace => {
  const grouped = activity(projects, threads);
  const byRef = new Map(grouped.flatMap(({ project }) => project.members.map(({ ref }) => [ref, project] as const)));
  return { threads, projects: grouped, projectOf: (thread) => byRef.get(thread.projectRef) };
});

export interface Bar {
  readonly label: string;
  readonly value: number;
  readonly url: string;
  readonly projectKey: string;
}

export interface Trend {
  readonly label: string;
  readonly sub: string;
  readonly badge: string;
  readonly value: number;
  readonly delta: string;
  readonly points: ReadonlyArray<number>;
}

export interface Panel<T> {
  readonly title: string;
  readonly subtitle: string;
  readonly note: string;
  readonly items: ReadonlyArray<T>;
}

/** Threads active in the window, per project. */
export function projectBars(
  projects: ReadonlyArray<ProjectActivity>,
  days: number,
  now: number,
): Panel<Bar> {
  const since = now - days * DAY;
  return {
    title: "What’s moving",
    subtitle: `Active threads · ${plural(days, "day")}`,
    note: dateRange(days, now),
    items: projects
      .map(({ project, threads }) => ({
        label: project.title,
        value: threads.filter(({ updatedAt }) => updatedAt >= since).length,
        url: "",
        projectKey: project.key,
      }))
      .filter(({ value }) => value > 0)
      .sort((a, b) => b.value - a.value),
  };
}

const prettyModel = (model: string) => model.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Threads started per day in the window, per model. */
export function modelTrends(
  threads: ReadonlyArray<FoyerThread>,
  days: number,
  now: number,
): Panel<Trend> {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const firstDay = start.getTime() - (days - 1) * DAY;
  const rows = new Map<string, { provider: string; points: number[]; before: number }>();
  let total = 0;
  for (const thread of threads) {
    const day = Math.floor((thread.createdAt - firstDay) / DAY);
    if (day >= days || day < -days) continue;
    const row = rows.get(thread.model) ?? {
      provider: thread.provider,
      points: Array.from({ length: days }, () => 0),
      before: 0,
    };
    if (day >= 0) {
      row.points[day] = (row.points[day] ?? 0) + 1;
      total += 1;
    } else {
      row.before += 1;
    }
    rows.set(thread.model, row);
  }
  return {
    title: "Agents",
    subtitle: `Threads started · ${plural(days, "day")}`,
    note: `${total.toLocaleString()} total`,
    items: [...rows]
      .map(([model, { provider, points, before }]) => {
        const value = points.reduce((sum, point) => sum + point, 0);
        const change = value - before;
        const delta =
          change === 0 ? "Same as before" : `${change > 0 ? "+" : "−"}${Math.abs(change)} vs before`;
        return { label: prettyModel(model), sub: provider, badge: "", value, delta, points };
      })
      .filter(({ value }) => value > 0)
      .sort((a, b) => b.value - a.value),
  };
}

export interface Metrics {
  readonly bars: Panel<Bar> | null;
  readonly trends: Panel<Trend> | null;
  readonly insights: ReadonlyArray<string>;
}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) =>
  typeof value === "string" ? value.slice(0, 200) : typeof value === "number" ? String(value) : "";
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const webAddress = (value: unknown) => (/^https?:\/\//.test(text(value)) ? text(value) : "");

function panel<T>(value: unknown, title: string, read: (item: Json) => T): Panel<T> | null {
  if (!isObject(value) || !Array.isArray(value.items)) return null;
  return {
    title: text(value.title) || title,
    subtitle: text(value.subtitle),
    note: text(value.note),
    items: value.items.filter(isObject).slice(0, 50).map(read),
  };
}

/** Reads the user's own numbers. Throws a message that says what to fix. */
export function parseMetrics(source: string): Metrics {
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("The metrics file is not valid JSON.");
  }
  if (!isObject(value)) throw new Error("The metrics file must hold one JSON object.");
  const bars = panel<Bar>(value.bars, "What’s working", (item) => ({
    label: text(item.label) || "Untitled",
    value: count(item.value),
    url: webAddress(item.url),
    projectKey: "",
  }));
  const trends = panel<Trend>(value.trends, "Growth", (item) => ({
    label: text(item.label) || "Untitled",
    sub: text(item.sub),
    badge: text(item.badge),
    value: count(item.value),
    delta: text(item.delta),
    points: Array.isArray(item.points) ? item.points.map(count).slice(-60) : [],
  }));
  const insights = Array.isArray(value.insights) ? value.insights.map(text).filter(Boolean) : [];
  if (!bars && !trends && insights.length === 0) {
    throw new Error("The metrics file needs a bars, trends or insights entry.");
  }
  return { bars, trends, insights: insights.slice(0, 20) };
}

/** Short facts for the pill under the composer. */
export function insights(input: {
  readonly bars: Panel<Bar> | null;
  readonly threads: ReadonlyArray<FoyerThread>;
  readonly schedules: ReadonlyArray<FoyerSchedule>;
  readonly days: number;
  readonly now: number;
}): ReadonlyArray<string> {
  const { threads, schedules, days, now } = input;
  const facts: string[] = [];
  const [first, second] = input.bars?.items ?? [];
  if (first && second && first.value > second.value) {
    const lead = plural(first.value - second.value, "more active thread", "more active threads");
    facts.push(`${first.label} had ${lead} than ${second.label} · ${dateRange(days, now)}`);
  } else if (first) {
    facts.push(`${first.label} is your busiest project · ${dateRange(days, now)}`);
  }
  const finished = threads.filter(
    ({ completedAt, state }) => state === "ready" && (completedAt ?? 0) >= now - days * DAY,
  ).length;
  if (finished > 0) {
    facts.push(`${plural(finished, "thread")} finished in ${plural(days, "day")}`);
  }
  const next = schedules
    .filter(({ enabled, nextRunAt }) => enabled && nextRunAt !== null)
    .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0))[0];
  if (next?.nextRunAt) facts.push(`${next.title} runs next, ${until(next.nextRunAt, now)}`);
  return facts;
}

/** Pulls the next step out of a status note. Looks for a Next section, then an open checkbox. */
export function nextStepFrom(note: string): string {
  const lines = note.split(/\r?\n/).map((line) => line.trim());
  const clean = (line: string) =>
    line
      .replace(/^[-*+]\s+(\[[ xX]\]\s*)?/, "")
      .replace(/^\d+[.)]\s+/, "")
      .replace(/[*`]|\b_|_\b/g, "")
      .trim()
      .replace(/^\p{Ll}/u, (letter) => letter.toUpperCase())
      .slice(0, 300);
  for (const [index, line] of lines.entries()) {
    const inline = /^(?:[-*+]\s+)?(?:\*\*)?next(?: steps?| up| action)?(?:\*\*)?\s*:(?:\*\*)?\s*(.+)$/i.exec(line);
    if (inline?.[1]) return clean(inline[1]);
    if (!/^#{1,6}\s*next\b/i.test(line)) continue;
    const step = lines
      .slice(index + 1)
      .find((candidate) => candidate !== "" && !/^[-*+]\s+\[[xX]\]/.test(candidate));
    if (step && !step.startsWith("#")) return clean(step);
  }
  return clean(lines.find((line) => /^[-*+]\s+\[ \]\s+\S/.test(line)) ?? "");
}

export interface NextStep {
  readonly text: string;
  readonly at: number;
  readonly source: "note" | "vault" | "thread" | "none";
}

/** What to do next in a project: the user's own note, then the vault, then the last thread. */
export function nextStep(
  notes: ProjectNotes | undefined,
  vaultStep: string,
  threads: ReadonlyArray<FoyerThread>,
): NextStep {
  if (notes?.nextStep) return { text: notes.nextStep, at: notes.nextStepAt, source: "note" };
  const last = threads[0];
  if (vaultStep) return { text: vaultStep, at: last?.updatedAt ?? 0, source: "vault" };
  if (last) return { text: `Pick up “${last.title}”`, at: last.updatedAt, source: "thread" };
  return { text: "", at: 0, source: "none" };
}

const shortHome = (path: string) =>
  path.replace(/^(?:\/Users\/[^/]+|\/home\/[^/]+|\/root)(?=\/|$)/, "~").replace(/\/+$/, "");

export interface WritableFolder {
  readonly project: FoyerProject;
  readonly root: string;
  /** Where the folder sits inside the project. Empty when it is the project's own root. */
  readonly inside: string;
}

/**
 * The project on this machine that holds a folder.
 * T3 reads files anywhere, but it only writes inside a project it knows.
 */
export function writableFolder(
  projects: ReadonlyArray<ProjectActivity>,
  environmentId: string | null,
  path: string,
): WritableFolder | null {
  const wanted = shortHome(path);
  if (wanted === "") return null;
  let best: WritableFolder | null = null;
  for (const { project } of projects) {
    for (const member of project.members) {
      const root = shortHome(member.root);
      const holds = wanted === root || wanted.startsWith(`${root}/`);
      if (member.environmentId !== environmentId || !holds) continue;
      if (best && best.root.length >= member.root.length) continue;
      best = { project, root: member.root, inside: wanted.slice(root.length + 1) };
    }
  }
  return best;
}

export const statusNotePath =(config: FoyerConfig, project: FoyerProject) =>
  `${config.vault.projectsFolder.replace(/^\/+|\/+$/g, "")}/${slug(project.title)}/status.md`;

/** Applies the sidebar's category filter. An empty category means all projects. */
export function inCategory(
  projects: ReadonlyArray<ProjectActivity>,
  config: FoyerConfig,
  category: string,
): ReadonlyArray<ProjectActivity> {
  return projects.filter(
    ({ project }) =>
      !project.scratch &&
      (category === "" || config.projects[project.key]?.category === category),
  );
}

/**
 * The checkout that T3's dialog has just added, or null while there is none.
 * T3 goes to the project it added. Others that turn up meanwhile, from an agent or another machine, are none of ours.
 */
export function addedProject({
  known,
  now,
  shown,
  hasLanded,
}: {
  readonly known: ReadonlySet<string>;
  readonly now: ReadonlyArray<string>;
  /** The project of the page T3 shows. */
  readonly shown: string | null;
  /** Whether T3 went there from the dialog, which it also does for a folder that was a project before. */
  readonly hasLanded: boolean;
}): string | null {
  if (shown === null || !now.includes(shown)) return null;
  return hasLanded || !known.has(shown) ? shown : null;
}

/** A project under the name it has now, or under the id it went by before Git named its repository. */
export const projectNamed = (projects: ReadonlyArray<ProjectActivity>, name: string): ProjectActivity | undefined =>
  projects.find(({ project }) => project.key === name) ?? projects.find(({ project }) => project.members.some(({ ref }) => ref === name));

/** A list with one entry at another place. */
export function movedTo<T>(list: ReadonlyArray<T>, entry: T, index: number): ReadonlyArray<T> {
  if (!list.includes(entry)) return list;
  const rest = list.filter((other) => other !== entry);
  const at = Math.max(0, Math.min(index, rest.length));
  return [...rest.slice(0, at), entry, ...rest.slice(at)];
}

/**
 * Project settings under the name a project has now, or null when nothing changed.
 * A new project goes by its id until Git says which repository it is. What was set in between would stay behind.
 */
export function movedNotes(
  projects: ReadonlyArray<{ readonly key: string; readonly members: ReadonlyArray<{ readonly ref: string }> }>,
  notes: FoyerConfig["projects"],
  /** The categories there are. A project can still name one that was removed. */
  categories: ReadonlyArray<string>,
): {
  readonly notes: FoyerConfig["projects"];
  /** Checkouts of a repository that has a category already. That one wins, and the person should hear of it. */
  readonly copies: ReadonlyArray<{ readonly key: string; readonly category: string }>;
} | null {
  const next = { ...notes };
  const copies: Array<{ readonly key: string; readonly category: string }> = [];
  for (const { key, members } of projects) {
    for (const { ref } of members) {
      const before = next[ref];
      if (ref === key || before === undefined) continue;
      const known = next[key];
      const kept = known && categories.includes(known.category) ? known.category : "";
      if (kept && before.category && kept !== before.category) copies.push({ key, category: kept });
      next[key] = known
        ? {
            category: kept || before.category,
            tags: known.tags.length > 0 ? known.tags : before.tags,
            link: known.link || before.link,
            ...(known.nextStep === "" ? { nextStep: before.nextStep, nextStepAt: before.nextStepAt } : { nextStep: known.nextStep, nextStepAt: known.nextStepAt }),
          }
        : before;
      delete next[ref];
    }
  }
  return Object.keys(next).length === Object.keys(notes).length && Object.keys(next).every((key) => next[key] === notes[key]) ? null : { notes: next, copies };
}

interface FilterGroup {
  readonly key: string;
  readonly refs: ReadonlyArray<string>;
  /** False for one that T3 leaves out of its list, because it is archived or on a hidden machine. */
  readonly listed: boolean;
}

/** The keys of T3's project groups that hold any of these projects. */
export const filterKeys = (groups: ReadonlyArray<FilterGroup>, refs: ReadonlyArray<string>): ReadonlyArray<string> => {
  const wanted = new Set(refs);
  return groups.filter((group) => group.listed && group.refs.some((ref) => wanted.has(ref))).map(({ key }) => key);
};

/**
 * What to do about a category that is on, when T3's filter or the category's projects changed.
 * Null means nothing, "leave" means the person chose another filter in T3, and "clear" means the category is gone.
 * Otherwise `own` is the category's part and `filter` is what T3 has to get.
 */
export function categoryStep({
  set,
  current,
  wanted,
  loaded,
  ready,
}: {
  /** The category's part, as Foyer set it last. */
  readonly set: ReadonlyArray<string>;
  /** T3's filter now. */
  readonly current: ReadonlyArray<string>;
  /** The category's projects as T3 lists them now, or null without the category. */
  readonly wanted: ReadonlyArray<string> | null;
  /** Every project T3 knows by now, listed or not. */
  readonly loaded: ReadonlyArray<string>;
  /** False while a machine is offline or has not sent its projects yet. */
  readonly ready: boolean;
}): "leave" | "clear" | { readonly own: ReadonlyArray<string>; readonly filter: ReadonlyArray<string> } | null {
  const isSame = (a: ReadonlyArray<string>, b: ReadonlyArray<string>) => a.length === b.length && a.every((key) => b.includes(key));
  if (wanted === null) return isSame(set, current) ? "clear" : "leave";
  // A project nobody has heard of yet may be on a machine that still has to answer.
  const own = ready ? wanted : [...wanted, ...set.filter((key) => !loaded.includes(key))];
  // T3 adds the project of a thread that was opened from elsewhere. It stays until the next click on the category.
  const extra = current.filter((key) => !set.includes(key));
  // T3 also takes projects out, when the person hides their machine. Those have left the category's part as well.
  const isTakenOut = set.some((key) => own.includes(key) && !current.includes(key));
  if (isTakenOut || (extra.length > 0 && set.length === 0)) return "leave";
  // The category can be empty for a while, as with its only machine hidden. A thread from elsewhere alone would not be this category.
  const filter = own.length === 0 ? [] : [...new Set([...own, ...extra])];
  return isSame(own, set) && isSame(filter, current) ? null : { own, filter };
}

export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
}

/** Wraps a prompt for swarm mode. Commands and empty prompts stay as they are. */
export function swarmPrompt(config: FoyerConfig, prompt: string): string {
  if (prompt.trim() === "" || prompt.trimStart().startsWith("/")) return prompt;
  const template = config.swarm.prompt.includes("{prompt}")
    ? config.swarm.prompt
    : `${config.swarm.prompt}\n\n{prompt}`;
  return fill(template, { count: String(config.swarm.count), prompt });
}

/** An SVG path for a small line chart in a 100 by 28 box. */
export function sparkline(points: ReadonlyArray<number>): string {
  if (points.length === 0) return "";
  const series = points.length === 1 ? [points[0]!, points[0]!] : points;
  const low = Math.min(...series);
  const span = Math.max(...series) - low;
  return series
    .map((point, index) => {
      const x = (index / (series.length - 1)) * 100;
      const y = span === 0 ? 14 : 26 - ((point - low) / span) * 24;
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}
