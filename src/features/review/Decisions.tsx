// The decisions of one project: what agents asked in question cards with the answer, and what the person saved from a message.
// T3 keeps the answers inside each thread, so the threads are read one at a time while the panel is open, and the answers are kept.
import { useEffect, useEffectEvent, useReducer, useRef, useState, useSyncExternalStore } from "react";

import { batched } from "../../core/batch";
import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { listed, merged, needsOlder, type Decision, type Record } from "../../core/decisions";
import { plural, when } from "../../core/format";
import { inbox, type InboxItem } from "../../core/model";
import { useLoadEarlier } from "../../host/activity";
import { knowsDecisions, useAnswers } from "../../host/decisions";
import { asDecision, homeOf } from "../../core/saved";
import { useNavigation } from "../../host/navigation";
import type { FoyerProject, FoyerThread, FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import { Button, Empty, Icon, IconButton, useNow } from "../../ui/kit";
import { useAsks } from "./asks";
import { removeSaved, useSaved } from "./saved-store";

const KEY = "foyer:decisions:v2";
/** The newest threads of a project are read, and more are remembered, or reading one would push out another. */
const MOST_THREADS = 500;
const REMEMBERED = 2_000;
const PATIENCE = 20_000;
/** A thread can go back months, and each page is one more request. */
const MOST_PAGES = 40;
const FIRST = 40;
/** How long a machine that did not answer is left alone, and after that a thread that never loads. */
const PAUSE = 2 * 60_000;

function load(): ReadonlyMap<string, Record> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(saved)) return new Map();
    return new Map(
      saved.filter(
        (entry): entry is [string, Record] =>
          Array.isArray(entry) &&
          typeof entry[0] === "string" &&
          typeof entry[1]?.mark === "number" &&
          typeof entry[1]?.until === "number" &&
          typeof entry[1]?.from === "number" &&
          Array.isArray(entry[1]?.decisions) &&
          entry[1].decisions.every(
            (decision: Partial<Decision> | null) =>
              typeof decision?.key === "string" &&
              typeof decision.topic === "string" &&
              typeof decision.question === "string" &&
              typeof decision.answer === "string" &&
              typeof decision.asked === "number" &&
              typeof decision.at === "number",
          ),
      ),
    );
  } catch {
    return new Map();
  }
}

// Read when the panel is first opened. Most windows never open it, and the text of every answer is a lot to parse at the start.
let loaded: ReadonlyMap<string, Record> | null = null;
const records = () => (loaded ??= load());
const listeners = new Set<() => void>();

// Opening the panel on a large project reads hundreds of threads in a row. What is lost in a crash is simply read again.
const writeSoon = batched(() => {
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...records()]));
  } catch {
    // Without storage, the threads are read again after a reload.
  }
});

function keep(key: string, now: Record) {
  const before = records().get(key);
  const entry = merged(before, now);
  if (before && JSON.stringify(before) === JSON.stringify(entry)) return;
  const next = new Map(records());
  next.delete(key);
  next.set(key, entry);
  loaded = new Map([...next].slice(-REMEMBERED));
  for (const listener of listeners) listener();
  writeSoon();
}

const useRecords = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    records,
  );

/** Changes when a thread can hold a new answer. Its other updates are none of ours. */
const markOf = ({ completedAt, createdAt }: FoyerThread) => completedAt ?? createdAt;

function Read({ thread, onGiveUp }: { readonly thread: FoyerThread; readonly onGiveUp: () => void }) {
  const answers = useAnswers(thread, thread.completedAt);
  const loadEarlier = useLoadEarlier();
  const { environmentId, id, key } = thread;
  // What was known when the reading began, how many pages were asked for, and for which state of the thread.
  const before = useRef(records().get(key));
  const pages = useRef(0);
  const asked = useRef("");
  const giveUp = useEffectEvent(onGiveUp);
  const load = useEffectEvent((gap: string | null) => loadEarlier({ environmentId, id }, null, gap));
  const mark = markOf(thread);
  useEffect(() => {
    if (answers === null) return;
    const older = (answers.gap !== null || (answers.more && needsOlder(before.current, answers.oldest))) && pages.current < MOST_PAGES;
    if (!older) {
      const { readAt: until, oldest, more, gap, decisions } = answers;
      keep(key, { mark, until, from: gap === null ? oldest : Number.MAX_SAFE_INTEGER, whole: !more && gap === null, decisions });
      return;
    }
    // One request for each state of the thread, or a page that brings nothing would be asked for without end.
    const state = `${answers.steps} ${answers.gap}`;
    if (asked.current === state) return;
    asked.current = state;
    pages.current += 1;
    void load(answers.gap).then((worked) => {
      if (!worked) giveUp();
    });
  }, [answers, key, mark]);
  const steps = answers?.steps ?? -1;
  useEffect(() => {
    const timer = setTimeout(() => giveUp(), PATIENCE);
    return () => clearTimeout(timer);
  }, [steps]);
  return null;
}

// Machines and threads that are left alone for now, kept here so that opening the panel again does not start over.
const paused = new Map<string, number>();
const late = new Set<string>();

function pause({ key, environmentId }: FoyerThread) {
  paused.set(late.has(key) ? key : environmentId, Date.now() + PAUSE);
  late.add(key);
}

const isPaused = ({ key, environmentId }: FoyerThread) =>
  Math.max(paused.get(key) ?? 0, paused.get(environmentId) ?? 0) > Date.now();

const isIn = (project: FoyerProject) => {
  const refs = new Set(project.members.map(({ ref }) => ref));
  return ({ projectRef }: FoyerThread) => refs.has(projectRef);
};

const NO_QUESTIONS: ReadonlyArray<InboxItem> = [];

/** Threads of one project that stopped for an answer. A question that an agent only wrote is no decision to make here. */
export function useOpenQuestions(project: FoyerProject | null): ReadonlyArray<InboxItem> {
  const { home } = useConfig();
  const { threads } = useWorkspace();
  const now = useNow();
  const asks = useAsks(threads);
  // The same list that the sidebar and Home ask for, so it is worked out once for all of them.
  const items = inbox(threads, home.days, now, asks);
  if (project === null) return NO_QUESTIONS;
  const isOwn = isIn(project);
  return items.filter(({ severity, written, thread }) => severity === "ask" && !written && isOwn(thread));
}

export function ProjectDecisions({
  project,
  current,
  onOpen,
}: {
  readonly project: FoyerProject;
  /** The thread on screen, which is followed while it works. */
  readonly current: FoyerThreadRef | null;
  readonly onOpen: () => void;
}) {
  const { threads, projects } = useWorkspace();
  const { features } = useConfig();
  const navigation = useNavigation();
  const now = useNow();
  const known = useRecords();
  const open = useOpenQuestions(project);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(FIRST);
  const [removing, setRemoving] = useState<string | null>(null);
  const [openedAt] = useState(Date.now);
  // The thread on screen, once it did not load, and how often it was tried.
  const [stuck, setStuck] = useState({ key: "", tries: 0 });
  const [, redraw] = useReducer((count: number) => count + 1, 0);

  const own = threads.filter(isIn(project)).sort((a, b) => markOf(b) - markOf(a));
  const watched = own.find(({ environmentId, id }) => environmentId === current?.environmentId && id === current.id);
  const isRead = (thread: FoyerThread) => {
    const record = known.get(thread.key);
    // A thread that works can get an answer at any time, so it is read once each time the panel opens.
    return thread.completedAt === null ? (record?.until ?? 0) >= openedAt : record?.mark === markOf(thread);
  };
  const unread = own.slice(0, MOST_THREADS).filter((thread) => thread !== watched && !isRead(thread));
  const waiting = unread
    .filter((thread) => !isPaused(thread))
    .sort((a, b) => Number(late.has(a.key)) - Number(late.has(b.key)));
  const next = knowsDecisions() ? waiting[0] : undefined;
  const watching = watched !== undefined && knowsDecisions() && !isRead(watched);
  const isStuck = watching && stuck.key === watched.key;
  const reading = waiting.length + Number(watching && !isStuck);
  const missing = unread.length + Number(isStuck);
  useEffect(() => {
    if (!isStuck) return;
    const timer = setTimeout(() => setStuck(({ tries }) => ({ key: "", tries: tries + 1 })), PAUSE);
    return () => clearTimeout(timer);
  }, [isStuck]);
  const saved = useSaved();
  const all = [
    ...own.flatMap(({ key, title, environmentId, id }) =>
      (known.get(key)?.decisions ?? []).map((decision) => ({ ...decision, title, environmentId, id, isSaved: false })),
    ),
    // The thread may be archived or gone by now. The decision stays, with the title it had.
    ...saved.flatMap((entry) => {
      const { environmentId, threadId: id } = entry;
      const thread = threads.find((candidate) => candidate.environmentId === environmentId && candidate.id === id);
      const home = homeOf(entry, thread?.projectRef, projects.map((candidate) => candidate.project));
      return home?.key === project.key
        ? [{ ...asDecision(entry), title: thread?.title ?? entry.thread, environmentId, id, isSaved: true }]
        : [];
    }),
  ];
  const found = listed(all, query);
  const total = new Set(all.map(({ key }) => key)).size;
  const go = (thread: FoyerThreadRef) => {
    onOpen();
    navigation.openThread(thread.environmentId, thread.id);
  };
  return (
    <>
      {watched && knowsDecisions() ? (
        <Boundary key={`${watched.key}:${stuck.tries}`} name="decisions of this thread">
          <Read thread={watched} onGiveUp={() => watching && setStuck(({ tries }) => ({ key: watched.key, tries }))} />
        </Boundary>
      ) : null}
      {next ? (
        <Boundary key={`${next.key}:${markOf(next)}`} name="decisions of a thread">
          <Read thread={next} onGiveUp={() => {
              pause(next);
              redraw();
            }} />
        </Boundary>
      ) : null}
      {open.length > 0 ? (
        <ul className="fy-rows">
          {open.map(({ thread, tag, detail, action }) => (
            <li key={thread.key}>
              <div className="fy-row-text">
                <strong>{thread.title}</strong>
                <span>
                  <em className="fy-tag" data-severity="ask">
                    Open · {tag}
                  </em>
                  {detail}
                </span>
              </div>
              <Button onClick={() => go(thread)}>{action}</Button>
            </li>
          ))}
        </ul>
      ) : null}
      {total > 6 || query !== "" ? (
        <input
          type="search"
          className="fy-panel-search"
          aria-label="Search decisions"
          placeholder={`Search ${total} decisions`}
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      ) : null}
      <ul className="fy-files fy-decisions">
        {found.slice(0, shown).map(({ key, topic, question, answer, at, title, isSaved, environmentId, id }) => (
          <li key={key} data-saved={isSaved ? "" : undefined}>
            <button type="button" title={`Open ${title}`} onClick={() => go({ environmentId, id })}>
              <Icon name={isSaved ? "decisions" : "check"} size={15} />
              <span className="fy-row-text">
                <span>{question || topic}</span>
                <strong>{answer}</strong>
                <small>
                  {at > 0 ? `${when(at, now)} · ` : ""}
                  {title}
                </small>
              </span>
            </button>
            {!isSaved ? null : removing === key ? (
              // Nothing else has a copy, so the first click only asks. This one lies under the same pointer, and a double click is not an answer.
              <Button autoFocus look="solid" onBlur={() => setRemoving(null)} onClick={({ detail }) => (detail > 1 ? undefined : removeSaved(key))}>
                Remove
              </Button>
            ) : (
              <IconButton label="Remove this decision" icon="close" onClick={() => setRemoving(key)} />
            )}
          </li>
        ))}
      </ul>
      {found.length > shown ? (
        <Button look="quiet" onClick={() => setShown(shown + FIRST * 3)}>
          Show more ({(found.length - shown).toLocaleString()} left)
        </Button>
      ) : null}
      {knowsDecisions() && reading > 0 ? (
        <p className="fy-faint" role="status">
          Reading {plural(reading, "thread")} of this project…
        </p>
      ) : total === 0 ? (
        <Empty>
          No decisions in {project.title} yet. The answers you give in question cards show up here
          {features.saveDecisions ? ", and what you save with the signpost button under a message" : ""}.
        </Empty>
      ) : found.length === 0 ? (
        <Empty>No decision has these words in it.</Empty>
      ) : null}
      {reading === 0 && missing > 0 && knowsDecisions() ? (
        <p className="fy-faint">T3 did not load {plural(missing, "thread")}, so some decisions may be missing.</p>
      ) : null}
      {own.length > MOST_THREADS ? (
        <p className="fy-faint">Only the {MOST_THREADS} newest threads are read.</p>
      ) : null}
    </>
  );
}
