// Follows T3's data while the canvas is open, and gives the store a new model at most every 180 ms.
import type { FleetAtom, FleetDetail, FleetMachine, FleetServer, FleetThread } from "../../../host/fleetTypes";
import { reportFault } from "../../../kernel/slot";
import { cardId } from "./ids";
import { isLive, readModel } from "./model";
import type { Canvas, Card, ItemId } from "./types";

const GATHER = 180;
/** Open browser tabs and the end of a snooze come without a word from T3. */
const AGAIN = 5_000;
/** Details of a thread are expensive, so only this many live ones have them. */
const MOST_DETAILS = 16;
/** Finished threads are read this many at a time, and given up after a while. */
const AT_ONCE = 2;
const PATIENCE = 5_000;

export function createFeed(canvas: Canvas) {
  const { api, dialog, store } = canvas;
  /** What runs now, by a name for it, with the function that ends it. */
  const running = new Map<string, () => void>();
  /** Threads whose last words were asked for, with the run that they ended and until when to wait. It is 0 once they are there. */
  const asked = new Map<ItemId, { readonly finished: number | null; readonly until: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let interval: ReturnType<typeof setInterval> | undefined;

  const mark = () => {
    timer ??= setTimeout(read, GATHER);
  };

  /** Starts what is new in the list, and ends what is no longer in it. */
  function follow(wanted: ReadonlyMap<string, () => () => void>) {
    for (const [name, end] of running) {
      if (wanted.has(name)) continue;
      running.delete(name);
      end();
    }
    for (const [name, begin] of wanted) {
      if (running.has(name)) continue;
      // Also when it fails, or it would be tried again at every update.
      running.set(name, () => {});
      attempt(name, () => running.set(name, begin()));
    }
  }

  /** One odd value never takes the others with it. */
  function attempt<A>(name: string, work: () => A): A | undefined {
    try {
      return work();
    } catch (error) {
      reportFault(`fleet ${name.split(" ")[0]}`, error);
      return undefined;
    }
  }

  const live = <A>(atom: FleetAtom<A>) => () => api.store.subscribe(atom, mark);
  /** The value of something that is followed. */
  function valueOf<A>(name: string, atomOf: () => FleetAtom<A> | undefined): A | undefined {
    if (!running.has(name)) return undefined;
    const atom = attempt(name, atomOf);
    return atom && attempt(name, () => api.store.get(atom));
  }

  const devicesOf = (environmentId: string) => api.devices?.state({ environmentId, input: {} });

  function devicesOn(machines: ReadonlyArray<FleetMachine>): ReadonlySet<ItemId> {
    const found = machines.flatMap(({ environmentId }) => {
      const result = valueOf(`devices ${environmentId}`, () => devicesOf(environmentId));
      const sessions = result?._tag === "Success" ? (result.value?.sessions ?? []) : [];
      return sessions.map(({ threadId }) => cardId({ environmentId, threadId }));
    });
    return new Set(found);
  }

  function detailsOf(cards: ReadonlyMap<ItemId, Card>): ReadonlyMap<ItemId, FleetDetail> {
    const details = new Map<ItemId, FleetDetail>();
    for (const [id, { ref }] of cards) {
      const detail = valueOf(`thread ${id}`, () => api.detail.threadAtom(ref));
      if (detail) details.set(id, detail);
    }
    return details;
  }

  function read() {
    timer = undefined;
    // A drag shows its own layout. What came in meanwhile is read once it ends.
    if (dialog.hasAttribute("data-dragging")) return mark();
    attempt("threads", update);
  }

  function update() {
    const { saved, model } = store.get();
    const machines = api.store.get(api.machines.environmentsAtom);
    const threads = api.store.get(api.threads.visibleThreadShellsAtom);
    const servers = new Map<string, FleetServer>();
    for (const { environmentId: id } of machines) {
      const server = valueOf(`machine ${id}`, () => api.config.configValueAtom(id));
      if (server) servers.set(id, server);
    }
    const details = detailsOf(model.cards);
    const next = readModel(
      {
        machines,
        projects: api.store.get(api.projects.projectsAtom),
        threads,
        details,
        servers,
        previews: api.previews(),
        devices: devicesOn(machines),
        seen: saved.seen,
        status: api.status,
        settles: api.threadCommands?.settle !== undefined,
        now: Date.now(),
      },
      model,
    );
    store.set({ model: next });
    for (const id of details.keys()) {
      const card = next.cards.get(id);
      if (card && !isLive(card)) asked.set(id, { finished: card.finished, until: 0 });
    }
    // A card that comes back has to be told again what it said.
    for (const id of asked.keys()) if (!next.cards.has(id)) asked.delete(id);
    follow(wantedOf(machines, threads));
    arrived();
  }

  function wantedOf(machines: ReadonlyArray<FleetMachine>, threads: ReadonlyArray<FleetThread>) {
    const wanted = new Map<string, () => () => void>([
      ["machines", live(api.machines.environmentsAtom)],
      ["projects", live(api.projects.projectsAtom)],
      ["threads", live(api.threads.visibleThreadShellsAtom)],
    ]);
    for (const { environmentId, connectionState } of machines) {
      if (connectionState !== "connected") continue;
      wanted.set(`machine ${environmentId}`, live(api.config.configValueAtom(environmentId)));
      const devices = devicesOf(environmentId);
      if (devices) wanted.set(`devices ${environmentId}`, live(devices));
    }
    const helpers = new Map(threads.map((thread) => [cardId({ environmentId: thread.environmentId, threadId: thread.id }), thread.runningSubagentCount ?? 0]));
    for (const { id, ref } of detailed(helpers)) {
      wanted.set(`thread ${id}`, live(api.detail.threadAtom(ref)));
      if (helpers.get(id)) wanted.set(`family ${id}`, () => api.families.mount(api.store, ref.environmentId, ref.threadId));
    }
    return wanted;
  }

  /** The threads whose details are read: live ones with the most subagents, then pinned ones and the one with an open panel. */
  function detailed(helpers: ReadonlyMap<ItemId, number>): ReadonlySet<Card> {
    const { model, saved, ui } = store.get();
    const all = [...model.cards.values()].filter((card) => card.online && !card.bare && isLive(card));
    const most = all.toSorted((a, b) => (helpers.get(b.id) ?? 0) - (helpers.get(a.id) ?? 0) || b.updated - a.updated).slice(0, MOST_DETAILS);
    const owner = model.cards.get(saved.tiles[ui.pop ?? ""]?.owner ?? "");
    return new Set([...most, ...all.filter(({ id }) => saved.pins[id]), ...(owner?.online && !owner.bare ? [owner] : []), ...lastWords()]);
  }

  /** What a finished thread said last is read once and then kept by its card. T3 does not have it in its list. */
  function lastWords(): ReadonlyArray<Card> {
    const { model } = store.get();
    const now = Date.now();
    const found: Card[] = [];
    for (const id of model.shown) {
      const card = model.cards.get(id)!;
      if (card.bare || !card.online || isLive(card)) continue;
      const { finished } = card;
      const last = asked.get(id);
      const until = last?.finished === finished ? last.until : found.length < AT_ONCE ? now + PATIENCE : 0;
      if (until <= now) continue;
      asked.set(id, { finished, until });
      found.push(card);
    }
    return found;
  }

  /** New sessions whose first message was sent get their card where the person wanted it. */
  function arrived() {
    const { model, saved } = store.get();
    for (const [id, { at }] of Object.entries(saved.pending)) {
      if (!model.cards.has(id)) continue;
      store.save(({ pending: { [id]: _, ...pending } }) => ({ pending }));
      if (at) canvas.actions.place(id, at);
      canvas.actions.flash([id]);
    }
  }

  return {
    start: () => {
      follow(wantedOf([], []));
      read();
      interval = setInterval(mark, AGAIN);
    },
    /** Ends every subscription, timer and mounted family. */
    stop: () => {
      clearTimeout(timer);
      clearInterval(interval);
      timer = undefined;
      follow(new Map());
    },
  };
}
