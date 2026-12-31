// Turns T3's threads, projects and machines into cards. Pure, so test/canvas.test.mjs runs it.
import type { FleetDetail, FleetMachine, FleetPreview, FleetProject, FleetServer, FleetSubagent, FleetThread } from "../../../host/fleetTypes";
import { lineOf, modelName } from "./cards/text";
import { bareId, cardId, projectId } from "./ids";
import type { Card, Hue, ItemId, Machine, Model, Project, State } from "./types";

export interface Sources {
  readonly machines: ReadonlyArray<FleetMachine>;
  readonly projects: ReadonlyArray<FleetProject>;
  readonly threads: ReadonlyArray<FleetThread>;
  /** By card id, only for the few threads whose details are read. */
  readonly details: ReadonlyMap<ItemId, FleetDetail>;
  readonly servers: ReadonlyMap<string, FleetServer>;
  readonly previews: Readonly<Record<string, FleetPreview>>;
  /** Threads with a phone or simulator open, by card id. */
  readonly devices: ReadonlySet<ItemId>;
  readonly seen: Readonly<Record<ItemId, number>>;
  readonly status: (thread: FleetThread) => string;
  /** Whether this T3 can settle threads. */
  readonly settles: boolean;
  readonly now: number;
}

const LIVE: ReadonlySet<State> = new Set(["Running", "Waiting", "Message", "Input", "Approval", "Limited"]);
export const isLive = ({ state }: Pick<Card, "state">) => LIVE.has(state);

/** T3's words for a thread in its own list. */
const LISTED: Readonly<Record<string, State>> = {
  approval: "Approval",
  input: "Input",
  // Something that the person has to do outside T3.
  action: "Input",
  request: "Message",
  limited: "Limited",
  preparing: "Running",
  working: "Running",
  waiting: "Waiting",
  failed: "Failed",
};

/** T3's words for a run and for a subagent. */
const RUNS: Readonly<Record<string, State>> = {
  failed: "Failed",
  cancelled: "Stopped",
  interrupted: "Stopped",
  rolled_back: "Stopped",
  running: "Running",
  pending: "Running",
  queued: "Running",
  waiting: "Waiting",
  completed: "Done",
  idle: "Idle",
};

const timeOf = (text: string | null | undefined): number | null => {
  const time = Date.parse(text ?? "");
  return Number.isNaN(time) ? null : time;
};

const titleOf = (text: string | null) => text?.replace(/\s+/g, " ").trim().slice(0, 200) || "Untitled";

function stateOf({ latestRun }: FleetThread, word: string): State {
  return LISTED[word] ?? (latestRun ? (RUNS[latestRun.status] ?? "Done") : "Idle");
}

function askOf(thread: FleetThread, state: State): string | null {
  if (thread.hasPendingApprovals) return "Needs your approval";
  if (thread.hasPendingUserInput) return "Asks you a question";
  if (thread.pendingSubagentRequest === "approval") return "A subagent needs your approval";
  if (thread.pendingSubagentRequest) return "A subagent asks you a question";
  if ((thread.pendingGuestMessageCount ?? 0) > 0) return "A guest wrote a message";
  return state === "Input" ? "Waits for something only you can do" : null;
}

const finishedAt = ({ latestRun: run }: FleetThread) => (run ? timeOf(run.completedAt ?? run.startedAt ?? run.requestedAt) : null);

/** Whether the last run ended since the person was here. A run that was stopped is never news. */
function newsOf(thread: FleetThread, seen: number | undefined): Card["news"] {
  const finished = finishedAt(thread);
  const visited = timeOf(thread.lastVisitedAt);
  if (finished === null || (seen !== undefined && seen >= finished)) return null;
  if (thread.latestRun?.status === "failed") return visited === null || finished > visited ? "bad" : null;
  return thread.latestRun?.status === "completed" && visited !== null && finished > visited ? "good" : null;
}

function contextOf(detail: FleetDetail | undefined): Card["context"] {
  if (!detail) return null;
  const { thread, providerThreads, providerTurns } = detail.projection;
  const id = thread.activeProviderThreadId;
  const usage =
    providerThreads.find((entry) => entry.id === id)?.contextUsage ??
    providerTurns.findLast((turn) => turn.providerThreadId === id && turn.tokenUsage)?.tokenUsage;
  return usage?.maxTokens ? { used: usage.usedTokens, most: usage.maxTokens } : null;
}

function parentOf({ environmentId, delegatedFrom, lineage: { parentThreadId } }: FleetThread): ItemId | null {
  if (delegatedFrom) return cardId(delegatedFrom);
  return parentThreadId ? cardId({ environmentId, threadId: parentThreadId }) : null;
}

const hasTab = (preview: FleetPreview | undefined) =>
  preview !== undefined &&
  Object.values(preview.sessions).some(({ tabId }) => !preview.closingTabIds.has(tabId) && !preview.suppressedTabIds.has(tabId));

/** Always the same one of the four hues for an id, so that a project keeps its colour. */
function hueOf(id: ItemId): Hue {
  let hash = 0;
  for (let index = 0; index < id.length; index += 1) hash = (hash * 31 + id.charCodeAt(index)) | 0;
  return ((Math.abs(hash) % 4) + 1) as Hue;
}

function threadCard(thread: FleetThread, machine: Machine, project: Project | undefined, sources: Sources, before: Card | undefined): Card {
  const ref = { environmentId: thread.environmentId, threadId: thread.id };
  const id = cardId(ref);
  const detail = sources.details.get(id);
  const state = machine.online ? stateOf(thread, sources.status(thread)) : "Offline";
  const live = LIVE.has(state);
  const { relationshipToParent, sideChat, workflowStep } = thread.lineage;
  const listed = relationshipToParent !== "subagent" && sideChat !== true && workflowStep !== true && thread.handoff?.state !== "departed";
  const snoozed = (timeOf(thread.snoozedUntil) ?? 0) > sources.now;
  const open = !snoozed && !thread.settledAt && thread.settledOverride !== "settled";
  const updated = timeOf(thread.updatedAt) ?? 0;
  const finished = finishedAt(thread);
  // What a thread said last is only in its details. Most are let go once it has ended, and all while its machine is offline.
  const known = !detail && before?.finished === finished ? before.line : null;
  return {
    id,
    ref,
    bare: false,
    parent: parentOf(thread),
    machine: machine.id,
    machineName: machine.name,
    project: project?.id ?? null,
    projectName: project?.name ?? "",
    title: titleOf(thread.title),
    state,
    ask: live ? askOf(thread, state) : null,
    news: live || snoozed ? null : newsOf(thread, sources.seen[id]),
    dim: false,
    line: known ?? lineOf(thread, detail ?? null, state),
    model: modelName(thread.modelSelection.model),
    since: (live ? timeOf(thread.latestRun?.startedAt ?? thread.latestRun?.requestedAt) : null) ?? (updated || null),
    updated,
    finished,
    listed,
    open,
    context: contextOf(detail),
    branch: thread.branch ?? null,
    folder: thread.worktreePath ?? project?.folder ?? null,
    inWorktree: Boolean(thread.worktreePath),
    online: machine.online,
    canSettle: sources.settles && machine.online && listed && open && !live,
    hasBrowser: hasTab(sources.previews[`${machine.id}:${thread.id}`]),
    hasDevice: sources.devices.has(id),
  };
}

/** A subagent that is no thread. Its parent's details are all that T3 says about it. */
function bareCard(parent: Card, subagent: FleetSubagent, siblings: ReadonlySet<string>): Card {
  const said = RUNS[subagent.status] ?? "Stopped";
  const state = LIVE.has(said) && !isLive(parent) ? "Idle" : said;
  const updated = subagent.updatedAt.epochMilliseconds;
  return {
    ...parent,
    id: bareId(parent.ref, subagent.id),
    bare: true,
    parent: siblings.has(subagent.parentNodeId) ? bareId(parent.ref, subagent.parentNodeId) : parent.id,
    title: titleOf(subagent.title ?? subagent.prompt),
    state,
    ask: null,
    news: null,
    line: titleOf(subagent.progress ?? subagent.result ?? subagent.prompt),
    model: modelName(subagent.model ?? ""),
    since: LIVE.has(state) ? (subagent.startedAt?.epochMilliseconds ?? updated) : updated,
    updated,
    finished: null,
    listed: false,
    open: false,
    context: null,
    canSettle: false,
    hasBrowser: false,
    hasDevice: false,
  };
}

/** Only those of the current run, and none that has a thread of its own. */
function bareCards(parent: Card, thread: FleetThread, detail: FleetDetail | undefined): ReadonlyArray<Card> {
  const run = thread.latestRun?.runId;
  const own = (detail?.projection.subagents ?? []).filter(
    ({ childThreadId, remoteChild, runId }) => childThreadId === null && !remoteChild && (runId === null || runId === run),
  );
  const siblings = new Set(own.map(({ id }) => id));
  return own.map((subagent) => bareCard(parent, subagent, siblings));
}

/** Takes away each parent that leads back to its own card. */
function withoutLoops(cards: Map<ItemId, Card>) {
  for (const card of cards.values()) {
    const passed = new Set([card.id]);
    for (let { parent } = card; parent !== null; parent = cards.get(parent)?.parent ?? null) {
      if (passed.has(parent)) {
        cards.set(card.id, { ...card, parent: null });
        break;
      }
      passed.add(parent);
    }
  }
}

const isPlain = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;

const isSame = (a: object, b: object): boolean =>
  Object.entries(a).every(([name, value]) => {
    const other = (b as Readonly<Record<string, unknown>>)[name];
    return value === other || (isPlain(value) && isPlain(other) && isSame(value, other));
  });

/** Keeps the object of each entry that did not change, and the whole map when none did. */
export function kept<T extends object>(next: ReadonlyMap<string, T>, previous: ReadonlyMap<string, T>): ReadonlyMap<string, T> {
  let same = next.size === previous.size;
  const result = new Map<string, T>();
  for (const [id, entry] of next) {
    const before = previous.get(id);
    const stays = before !== undefined && isSame(entry, before);
    same &&= stays;
    result.set(id, stays ? before : entry);
  }
  return same ? previous : result;
}

function readMachines({ machines, servers }: Sources, previous: Model): ReadonlyMap<string, Machine> {
  const enabled = machines.filter(({ isEnabled }) => isEnabled);
  const entries = enabled.map(({ environmentId: id, environmentLabel: name, connectionState }, index): [string, Machine] => {
    const { count = 0, running = 0 } = previous.machines.get(id) ?? {};
    const os = servers.get(id)?.environment.platform.os ?? "";
    return [id, { id, name, online: connectionState === "connected", laptop: /book|laptop/i.test(name), hue: ((index % 4) + 1) as Hue, count, running, os }];
  });
  return kept(new Map(entries), previous.machines);
}

function readProjects({ projects }: Sources, machines: Model["machines"], previous: Model): ReadonlyMap<ItemId, Project> {
  const found = new Map<ItemId, Project>();
  for (const { environmentId: machine, id: own, title, workspaceRoot, archivedAt, deletedAt, isScratch } of projects) {
    if (archivedAt || deletedAt || !machines.has(machine)) continue;
    const id = projectId(machine, own);
    found.set(id, { id, machine, projectId: own, name: title, folder: workspaceRoot, hue: hueOf(id), scratch: isScratch === true });
  }
  return kept(found, previous.projects);
}

/** What did not change keeps its object from `previous`. Which cards are on the canvas is up to derive.ts. */
export function readModel(sources: Sources, previous: Model): Model {
  const machines = readMachines(sources, previous);
  const projects = readProjects(sources, machines, previous);
  const found = new Map<ItemId, Card>();
  for (const thread of sources.threads) {
    const machine = machines.get(thread.environmentId);
    if (!machine || thread.archivedAt || thread.deletedAt) continue;
    const before = previous.cards.get(cardId({ environmentId: machine.id, threadId: thread.id }));
    const card = threadCard(thread, machine, projects.get(projectId(machine.id, thread.projectId)), sources, before);
    for (const entry of [card, ...bareCards(card, thread, sources.details.get(card.id))]) {
      found.set(entry.id, { ...entry, dim: previous.cards.get(entry.id)?.dim ?? false });
    }
  }
  withoutLoops(found);
  const cards = kept(found, previous.cards);
  const same = machines === previous.machines && projects === previous.projects && cards === previous.cards;
  return same ? previous : { ...previous, machines, projects, cards };
}
