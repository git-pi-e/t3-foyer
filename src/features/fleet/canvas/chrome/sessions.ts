// New sessions, and a drawing sent to one.
import type { FleetThread, ThreadRef } from "../../../../host/fleetTypes";
import { peekOf } from "../cards/text";
import { boxAt, CARD } from "../geometry";
import { cardId, projectId as projectKey } from "../ids";
import type { Canvas, MenuEntry, MenuItem, Point, Sessions, StartPlace } from "../types";

const LIST = 80;

type MakePicture = () => Promise<Blob | null>;

/** Groups of rows with a line between them. An empty one leaves no line either. */
export const grouped = (...groups: ReadonlyArray<ReadonlyArray<MenuItem>>): ReadonlyArray<MenuEntry> =>
  groups.filter((group) => group.length > 0).flatMap((group, index): ReadonlyArray<MenuEntry> => (index === 0 ? group : ["line", ...group]));

/** The machine for something new: the one that was asked for, the one in the filter, or the only one there is. */
function machineFor({ store }: Canvas, wanted?: string): string | undefined {
  const { machine, model } = store.get();
  return wanted ?? machine ?? (model.machines.size === 1 ? [...model.machines.keys()][0] : undefined);
}

/** Why nothing can start there now, or false. */
export function noMachine(canvas: Canvas, wanted?: string): string | false {
  const { machines } = canvas.store.get().model;
  const id = machineFor(canvas, wanted);
  if (id !== undefined) return machines.get(id)?.online ? false : "This machine is offline.";
  return [...machines.values()].some(({ online }) => online) ? false : "No machine is online.";
}

export const noSession = (canvas: Canvas, wanted?: string): string | false =>
  canvas.api.newThread ? noMachine(canvas, wanted) : "This T3 Code cannot start a session from the canvas.";

/** Machines, then their projects by name. `last` is the row below them, for a place that is no project. */
export function placesOf(canvas: Canvas, last: Pick<MenuItem, "label" | "icon">, choose: (place: StartPlace) => void, wanted?: string): ReadonlyArray<MenuEntry> {
  const { machines, projects } = canvas.store.get().model;
  const inside = (machine: string) =>
    grouped(
      [...projects.values()]
        .filter((project) => project.machine === machine && !project.scratch)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((project) => ({ label: project.name, icon: "folder", run: () => choose(project) })),
      [{ ...last, run: () => choose({ machine, projectId: null }) }],
    );
  const single = machineFor(canvas, wanted);
  if (single !== undefined) return inside(single);
  return [...machines.values()].map(({ id, name, laptop }) => ({
    label: name,
    icon: laptop ? "laptop" : "computer",
    disabled: noMachine(canvas, id),
    items: () => inside(id),
  }));
}

export function createSessions(canvas: Canvas): Sessions {
  const { api, store } = canvas;
  const say = (text: string) => canvas.actions.notify(text);

  /** Threads on machines that answer, the one with the latest news first. */
  const recent = (): ReadonlyArray<FleetThread> => {
    const { model, machine } = store.get();
    return api.store
      .get(api.threads.visibleThreadShellsAtom)
      .filter(({ environmentId }) => model.machines.get(environmentId)?.online && (machine === null || environmentId === machine))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
  };

  /** The project used last, or the scratch project of a machine that answers. */
  function usual(): StartPlace {
    const { machines, projects } = store.get().model;
    const thread = recent().find(({ environmentId, projectId }) => projects.has(projectKey(environmentId, projectId)));
    if (thread) return { machine: thread.environmentId, projectId: thread.projectId };
    return { machine: machineFor(canvas) ?? [...machines.values()].find(({ online }) => online)!.id, projectId: null };
  }

  async function start(wanted: StartPlace | null, at: Point | null): Promise<string | null> {
    const none = noSession(canvas, wanted?.machine);
    if (none) {
      say(none);
      return null;
    }
    const { machine, projectId: chosen } = wanted ?? usual();
    const projectId = chosen ?? (await api.scratch?.(machine).catch(() => null))?.id;
    if (projectId === undefined) {
      say("Choose a project for this session. This machine has no scratch project.");
      return null;
    }
    const { machines, projects } = store.get().model;
    const project = projects.get(projectKey(machine, projectId));
    return new Promise((resolve) => {
      const go = async () => {
        const made = await api.newThread?.({ environmentId: machine, projectId }, { replace: true }).catch(() => null);
        resolve(made?.draftId ?? null);
        if (!made) throw new Error("The session did not start.");
        const id = cardId({ environmentId: machine, threadId: made.threadId });
        store.save(({ pending }) => ({ pending: { ...pending, [id]: { at, t: Date.now() } } }));
      };
      // Until its first message a draft has no thread, and quick-view.ts only needs one without `go`.
      const draft = { id: "draft", ref: undefined as unknown as ThreadRef, title: "New session", host: machines.get(machine)?.name ?? "", project: project?.name ?? "" };
      canvas.peek.openPeek(draft, at && canvas.camera.toScreen(boxAt(at, CARD)), go);
    });
  }

  /** Attaches a picture to a message that is not sent yet. The target is a thread, or the id of a draft. */
  async function attach(target: ThreadRef | string, picture: Blob) {
    const drafts = api.composerDrafts?.();
    if (!drafts) return say("This T3 Code cannot attach a drawing.");
    // T3 keeps the pictures of a draft as text.
    const letters = Array.from(await picture.bytes(), (byte) => String.fromCharCode(byte));
    const dataUrl = `data:${picture.type};base64,${btoa(letters.join(""))}`;
    const about = { id: crypto.randomUUID(), name: "Drawing.png", mimeType: "image/png", sizeBytes: picture.size };
    const image = { ...about, type: "image" as const, previewUrl: dataUrl, file: new File([picture], about.name, { type: about.mimeType }) };
    if (!drafts.addImages(target, [image]).includes(about.id)) return say("The message did not take the drawing. It is full, or has this picture already.");
    await drafts.appendPersistedAttachments(target, [image], [{ ...about, dataUrl }]);
  }

  /** Makes the picture first, because drawing ends when the chat opens. */
  async function send(make: MakePicture, open: () => Promise<ThreadRef | string | null>) {
    try {
      const picture = await make();
      if (!store.get().open) return;
      if (!picture) return say("There is nothing to send.");
      canvas.ink.stop();
      const target = await open();
      if (target) await attach(target, picture);
    } catch {
      say("The drawing could not be attached.");
    }
  }

  function openThreads(make: MakePicture): ReadonlyArray<MenuEntry> {
    const { cards } = store.get().model;
    return recent()
      .flatMap(({ environmentId, id }) => cards.get(cardId({ environmentId, threadId: id })) ?? [])
      .filter((card) => card.open)
      .slice(0, LIST)
      .map((card) => ({
        label: card.title,
        hint: card.projectName,
        icon: "chat",
        run: () =>
          void send(make, async () => {
            canvas.peek.openPeek(peekOf(card), canvas.stage.screenOf(card.id));
            return card.ref;
          }),
      }));
  }

  const places: Sessions["places"] = (choose, wanted) => placesOf(canvas, { label: "No project", icon: "circle" }, choose, wanted);

  return {
    start,
    places,
    recipients: (make, at) => [
      { label: "New session", icon: "plus", disabled: noSession(canvas), items: () => places((place) => void send(make, () => start(place, at()))) },
      {
        label: "Existing thread",
        icon: "chat",
        disabled: openThreads(make).length === 0 && "No open thread on a machine that is online.",
        items: () => openThreads(make),
      },
    ],
  };
}
