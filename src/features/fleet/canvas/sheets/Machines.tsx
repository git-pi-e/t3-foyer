// All machines, or one of them with what keeps it busy.
import { useEffect, useState } from "react";

import { duration, HOUR, MINUTE, plural } from "../../../../core/format";
import { Icon } from "../../../../ui/kit";
import { sameList, useBoard, useCanvas } from "../context";
import { partsOf } from "../ids";
import { Act } from "../parts";
import { isEmptyNote } from "../saved";
import { openHiddenShell } from "../tiles/hidden-shell";
import { Gauge, Item } from "../tiles/pieces";
import { isLoose } from "../tiles/tiles";
import type { BoardState, Machine, NoteTile, Tile } from "../types";
import { amount, Load, useResources } from "./Load";
import { readProcesses, SCRIPTS, type Process } from "./processes";
import { SheetFrame } from "./Sheet";

/** From one answer to the next question, and how long an answer may take, in milliseconds. */
const PAUSE = 4_000;
const WITHIN = 15_000;

/** So much processor time often means that something hangs. */
const LONG = 6 * HOUR;

const runs = ({ online, running }: Machine) => (online ? (running > 0 ? `${plural(running, "agent")} running` : "Nothing running") : "Offline");

/** Notes of threads that are gone and that never had a place of their own. Nothing else would show them. */
function lostNotes({ saved, model }: BoardState): ReadonlyArray<NoteTile> {
  return Object.values(saved.tiles).filter((tile): tile is NoteTile => {
    if (tile.type !== "note" || !tile.owner || !isLoose(tile) || isEmptyNote(tile) || model.cards.has(tile.owner)) return false;
    // While its machine is away, the thread may only be out of reach.
    return model.machines.get(partsOf(tile.owner)?.[0] ?? "")?.online !== false;
  });
}

function LostNotes() {
  const { store, tiles } = useCanvas();
  const notes = useBoard(lostNotes, sameList);
  // In one step, because the browser may not have room for its pictures twice.
  const rescue = ({ id, text, tasks, photos }: NoteTile) => {
    const made = tiles.add({ type: "note" }, {});
    store.save(({ tiles: { [id]: _lost, ...rest } }) => ({ tiles: { ...rest, [made]: { ...rest[made], text, tasks, photos } as Tile } }));
  };
  if (notes.length === 0) return null;
  return (
    <section>
      <h3>Notes of threads that are gone</h3>
      <ul>
        {notes.map((note) => (
          <Item key={note.id} hint="Put on the canvas" onClick={() => rescue(note)}>
            <Icon name="note" size={14} />
            <span className="fc-cut">{note.text.trim() || note.tasks[0]?.text || "Pictures"}</span>
          </Item>
        ))}
      </ul>
    </section>
  );
}

function List() {
  const { store } = useCanvas();
  const machines = useBoard(({ model }) => model.machines);
  return (
    <SheetFrame title="Machines">
      <ul>
        {[...machines.values()].map((machine) => (
          <Item key={machine.id} hint={runs(machine)} onClick={() => store.ui({ sheet: { kind: "machines", machine: machine.id } })}>
            <Icon name={machine.laptop ? "laptop" : "computer"} size={16} />
            <b className="fc-cut">{machine.name}</b>
            {machine.online ? <Load machine={machine.id} /> : null}
          </Item>
        ))}
      </ul>
      <LostNotes />
    </SheetFrame>
  );
}

function ProcessRow({ process: { name, app, path, pid, percent, bytes, spent } }: { readonly process: Process }) {
  return (
    <li>
      <Gauge
        name={name}
        value={`${percent < 10 ? percent.toFixed(1) : Math.round(percent)}%`}
        share={percent}
        tone={percent >= 80 ? "bad" : percent >= 30 ? "wait" : undefined}
        title={`${path}\nProcess ${pid}`}
      >
        <small>
          {app && app !== name ? `${app} · ` : null}
          {amount(bytes)}
          {spent >= MINUTE ? <span data-tone={spent >= LONG ? "wait" : undefined}> · {duration(spent)} of processor time</span> : null}
        </small>
      </Gauge>
    </li>
  );
}

/** Nothing found until the first answer. Asks again a few seconds after each one, for as long as someone looks. */
function useProcesses(machine: string, script: string | undefined) {
  const canvas = useCanvas();
  const [found, setFound] = useState<ReadonlyArray<Process> | null>(null);
  const [fault, setFault] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (!script) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isOver = false;
    const shell = openHiddenShell(canvas, machine);
    const look = async () => {
      const next = readProcesses(await shell.ask(script, [], WITHIN));
      if (isOver) return;
      if (next.length === 0) throw new Error("This machine lists its programs in a way that cannot be read here.");
      setFound(next);
      timer = setTimeout(work, PAUSE);
    };
    const work = () => {
      look().catch((error: unknown) => {
        shell.close();
        if (!isOver) setFault(error instanceof Error ? error.message : "The programs could not be read.");
      });
    };
    work();
    return () => {
      isOver = true;
      clearTimeout(timer);
      shell.close();
      setFound(null);
      setFault(null);
    };
  }, [canvas, machine, script, round]);
  return { found, fault, retry: () => setRound(round + 1) };
}

function Processes({ machine: { id, os, online, name } }: { readonly machine: Machine }) {
  const { api } = useCanvas();
  const isOn = useBoard(() => Boolean(api.terminal));
  const { found, fault, retry } = useProcesses(id, isOn && online ? SCRIPTS[os] : undefined);
  const why = !online
    ? `${name} is offline.`
    : !isOn
      ? "This needs terminals. Customize Foyer turns them on."
      : os !== "" && !SCRIPTS[os]
        ? "The list of programs works on macOS and Linux."
        : fault;
  return (
    <section>
      <h3>Busiest programs</h3>
      {found && !why ? (
        <ul className="fc-rows">
          {found.map((process) => (
            <ProcessRow key={process.pid} process={process} />
          ))}
        </ul>
      ) : (
        <p className="fc-hint" role="status">
          {why ?? "Reading…"}
          {fault ? (
            <Act icon="refresh" size={14} label="Read them again" onClick={retry}>
              Try again
            </Act>
          ) : null}
        </p>
      )}
    </section>
  );
}

function One({ machine }: { readonly machine: Machine }) {
  const { store } = useCanvas();
  const read = useResources(machine.id);
  const facts = [
    runs(machine),
    ...(read ? [plural(read.cpuCount, "processor"), `${amount(read.availableMemoryBytes)} of ${amount(read.totalMemoryBytes)} memory free`] : []),
    ...(read?.diskFreeBytes ? [`${amount(read.diskFreeBytes)} disk free`] : []),
  ];
  return (
    <SheetFrame title={machine.name} onBack={() => store.ui({ sheet: { kind: "machines", machine: null } })}>
      {machine.online ? <Load machine={machine.id} /> : null}
      <p className="fc-hint">{facts.join(" · ")}</p>
      <Processes machine={machine} />
    </SheetFrame>
  );
}

export function MachinesSheet({ machine: id }: { readonly machine: string | null }) {
  const machine = useBoard(({ model }) => (id ? model.machines.get(id) : undefined));
  return machine ? <One key={machine.id} machine={machine} /> : <List />;
}
