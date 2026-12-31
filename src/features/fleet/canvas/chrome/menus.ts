// What is in each right-click menu.
import { peekOf } from "../cards/text";
import { projectId as projectKey } from "../ids";
import { KINDS } from "../tiles/registry";
import type { Canvas, Card, ItemId, MenuEntry, MenuItem, Menus, MenuTarget, Point, StartPlace, Tiles } from "../types";
import { grouped, noMachine, noSession, placesOf } from "./sessions";

/** The gap between a card and a session that starts from it. */
const BESIDE = 34;

/** The kind without a panel is the terminal, which opens on the board. */
const TERMINAL_FIRST = KINDS.toSorted((a, b) => Number(b.pop === null) - Number(a.pop === null));

type TilePlace = Parameters<Tiles["add"]>[1];

export function createMenus(canvas: Canvas): Menus {
  const { api, store } = canvas;

  const noTerminal = (machine?: string) => (api.terminal && api.loadTerminal ? noMachine(canvas, machine) : "Terminals are off. Customize Foyer turns them on.");

  /** A terminal in a project's folder, or at the root of the machine. */
  function addTerminal({ machine, projectId }: StartPlace, place: TilePlace) {
    const { machines, projects } = store.get().model;
    const host = machines.get(machine);
    const project = projects.get(projectKey(machine, projectId ?? ""));
    const cwd = project?.folder ?? (host?.os === "windows" ? "C:\\" : "/");
    canvas.tiles.add({ type: "shell", env: machine, cwd, label: project?.name ?? host?.name ?? "" }, place);
  }

  const loose = (place: TilePlace): ReadonlyArray<MenuItem> => [
    { label: "Note", icon: "note", run: () => canvas.tiles.add({ type: "note" }, place) },
    { label: "Web preview", icon: "globe", run: () => canvas.tiles.add({ type: "preview" }, place) },
  ];

  function ofBoard(at: Point, machine?: string): ReadonlyArray<MenuEntry> {
    const { actions, camera, sessions } = canvas;
    const { projects } = store.get().saved;
    return grouped(
      [
        { label: "New session", icon: "plus", disabled: noSession(canvas, machine), items: () => sessions.places((place) => void sessions.start(place, at), machine) },
        ...loose({ at }),
        {
          label: "Terminal",
          icon: "terminal",
          disabled: noTerminal(machine),
          items: () => placesOf(canvas, { label: "System root", icon: "computer" }, (place) => addTerminal(place, { at }), machine),
        },
      ],
      [
        ...(machine ? [{ label: "Machine details", icon: "activity", run: () => store.ui({ sheet: { kind: "machines", machine } }) }] : []),
        { label: "Group by project", icon: "squares", checked: projects, run: () => actions.setGrouped(!projects) },
        { label: "Tidy up", icon: "grip", run: actions.tidy },
      ],
      [
        { label: "Fit everything", icon: "focus", hint: "F", run: () => camera.fit("all") },
        { label: "Actual size", icon: "search", hint: "0", run: camera.actual },
      ],
    );
  }

  function ofProject(id: ItemId, at: Point): ReadonlyArray<MenuEntry> {
    const { actions, sessions } = canvas;
    const { model, layout } = store.get();
    const project = model.projects.get(id);
    if (!project) return ofBoard(at);
    const { machine } = project;
    const folded = layout.frames.get(id)?.folded === true;
    return grouped(
      [
        { label: "New session", icon: "plus", disabled: noSession(canvas, machine), run: () => void sessions.start(project, at) },
        ...loose({ at, frame: id }),
        { label: "Terminal", icon: "terminal", disabled: noTerminal(machine), run: () => addTerminal(project, { at, frame: id }) },
      ],
      [
        { label: "All folders", icon: "folder", run: () => store.ui({ sheet: { kind: "project", project: id } }) },
        { label: folded ? "Unfold" : "Fold", icon: folded ? "down" : "right", run: () => actions.fold(id, !folded) },
        ...(actions.isPlaced(id) ? [{ label: "Reset place", icon: "undo", run: () => actions.reset(id) }] : []),
      ],
    );
  }

  function newBeside({ machine, project, id }: Card) {
    const projectId = store.get().model.projects.get(project ?? "")?.projectId ?? null;
    const box = canvas.stage.boxOf(id);
    void canvas.sessions.start({ machine, projectId }, box && { x: box.x + box.w + BESIDE, y: box.y });
  }

  const panels = (card: Card): ReadonlyArray<MenuItem> =>
    TERMINAL_FIRST.flatMap(({ type, label, icon, on }) => {
      const offer = on(card, api);
      return offer === false ? [] : [{ label, icon, disabled: offer !== true && offer, run: () => canvas.tiles.toggle(card, type) }];
    });

  function ofCard(id: ItemId, at: Point): ReadonlyArray<MenuEntry> {
    const { actions, peek, stage } = canvas;
    const { model, saved } = store.get();
    const card = model.cards.get(id);
    if (!card) return ofBoard(at);
    const { bare, canSettle, listed, project, news, machine } = card;
    const pinned = saved.pins[id] === true;
    return grouped(
      [
        { label: "Quick view", icon: "chat", run: () => peek.openPeek(peekOf(card), stage.screenOf(id)) },
        { label: bare ? "Open parent thread" : "Open in the whole window", icon: "bigger", run: () => peek.openFull(peekOf(card)) },
        { label: pinned ? "Unpin" : "Pin here", icon: "pin", run: () => (pinned ? actions.unpin(id) : actions.pin(id)) },
        ...(news ? [{ label: "Mark as read", icon: "bell", run: () => actions.markRead(id) }] : []),
      ],
      [
        ...(actions.isPlaced(id) ? [{ label: "Reset place and size", icon: "undo", run: () => actions.reset(id) }] : []),
        // A subagent is not on the shelf, so one that was hidden could never come back.
        ...(listed
          ? [
              { label: "Settle", icon: "check", disabled: !canSettle && "Only an open thread at rest can be settled.", run: () => actions.settle(id) },
              { label: "Hide from the canvas", icon: "shelf", run: () => actions.hide(id) },
            ]
          : []),
        ...(project ? [{ label: "Project folders", icon: "folder", run: () => store.ui({ sheet: { kind: "project" as const, project } }) }] : []),
      ],
      [
        ...(bare ? [] : [{ label: "New session here", icon: "plus", disabled: noSession(canvas, machine), run: () => newBeside(card) }]),
        ...panels(card),
      ],
    );
  }

  const entriesOf = ({ kind, id, at }: MenuTarget): ReadonlyArray<MenuEntry> => {
    if (kind === "card") return ofCard(id, at);
    if (kind === "project") return ofProject(id, at);
    return ofBoard(at, kind === "machine" ? id : undefined);
  };

  const open: Menus["open"] = (at, entries) => store.ui({ menu: { at, entries } });
  return {
    open,
    openFor: (target, at) => open(at, entriesOf(target)),
    close: () => store.ui({ menu: null }),
  };
}
