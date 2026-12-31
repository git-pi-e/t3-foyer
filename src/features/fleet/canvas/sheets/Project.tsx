// Every folder of a project: its checkouts on each machine and the worktrees of its threads. Read only.
import { plural } from "../../../../core/format";
import { sameList, useBoard, useCanvas } from "../context";
import { isLive } from "../model";
import { Files, Folder, useGit } from "../tiles/Git";
import { Item } from "../tiles/pieces";
import type { BoardState, Card, ItemId, Machine } from "../types";
import { SheetFrame } from "./Sheet";

interface Place {
  readonly machine: Machine;
  readonly path: string;
  readonly isWorktree: boolean;
  readonly cards: ReadonlyArray<Card>;
}

function placesOf({ model: { machines, projects, cards } }: BoardState, id: ItemId): ReadonlyArray<Place> {
  const name = projects.get(id)?.name.toLowerCase();
  // The same project has another id on each machine, so only its name ties them together.
  const same = [...projects.values()].filter((project) => project.name.toLowerCase() === name);
  const ids = new Set(same.map((project) => project.id));
  // A settled thread that rests has nothing to do with its folder any more.
  const threads = [...cards.values()].filter((card) => ids.has(card.project ?? "") && !card.bare && (card.open || isLive(card)));
  const found = new Map<string, Place>();
  const add = (machineId: string, path: string, isWorktree: boolean) => {
    const machine = machines.get(machineId);
    const key = `${machineId} ${path}`;
    if (!machine || found.has(key)) return;
    const here = threads.filter((card) => card.machine === machineId && card.folder === path);
    found.set(key, { machine, path, isWorktree, cards: here.toSorted((a, b) => Number(isLive(b)) - Number(isLive(a))) });
  };
  for (const { machine, folder } of same) add(machine, folder, false);
  for (const { machine, folder } of threads) if (folder !== null) add(machine, folder, true);
  return [...found.values()].toSorted(
    (a, b) =>
      a.machine.name.localeCompare(b.machine.name) ||
      Number(b.cards.length > 0) - Number(a.cards.length > 0) ||
      Number(a.isWorktree) - Number(b.isWorktree),
  );
}

const samePlaces = (a: ReadonlyArray<Place>, b: ReadonlyArray<Place>) =>
  a.length === b.length && a.every(({ machine, path, cards }, index) => machine === b[index]!.machine && path === b[index]!.path && sameList(cards, b[index]!.cards));

function Thread({ card: { id, ref, title, machineName, projectName, state } }: { readonly card: Card }) {
  const { peek } = useCanvas();
  return (
    <Item
      hint={state}
      data-state={state}
      onClick={(event) => peek.openPeek({ id, ref, title, host: machineName, project: projectName, state }, event.currentTarget.getBoundingClientRect())}
    >
      <i className="fc-dot" />
      <span className="fc-cut">{title}</span>
    </Item>
  );
}

function PlaceRow({ place: { machine, path, isWorktree, cards } }: { readonly place: Place }) {
  const { status, branch } = useGit(machine, path);
  const { workingTree, aheadCount = 0, behindCount = 0 } = status ?? {};
  const ways = [aheadCount > 0 ? `${plural(aheadCount, "commit")} to push` : "", behindCount > 0 ? `${plural(behindCount, "commit")} to pull` : ""].filter(Boolean);
  return (
    <li className="fc-place">
      <Folder branch={branch} path={path} isWorktree={isWorktree} machine={machine} />
      {ways.length > 0 ? <p className="fc-hint">{ways.join(", ")}</p> : null}
      {workingTree && workingTree.files.length > 0 ? (
        <details>
          <summary className="fc-focus">{plural(workingTree.fileCount ?? workingTree.files.length, "uncommitted file")}</summary>
          <Files files={workingTree.files} />
        </details>
      ) : null}
      <ul>
        {cards.map((card) => (
          <Thread key={card.id} card={card} />
        ))}
      </ul>
    </li>
  );
}

export function ProjectSheet({ id }: { readonly id: ItemId }) {
  const name = useBoard(({ model }) => model.projects.get(id)?.name ?? "Project");
  const places = useBoard((state) => placesOf(state, id), samePlaces);
  return (
    <SheetFrame title={name}>
      <ul className="fc-rows">
        {places.map((place) => (
          <PlaceRow key={`${place.machine.id} ${place.path}`} place={place} />
        ))}
      </ul>
      <p className="fc-hint">Commits are made in a thread.</p>
    </SheetFrame>
  );
}
