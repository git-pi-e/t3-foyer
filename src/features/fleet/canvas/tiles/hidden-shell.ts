// A private shell for questions that T3 has no answer to. It never touches an agent's shell and is deleted afterwards.
import type { FleetTerminalState } from "../../../../host/fleetTypes";
import type { Canvas } from "../types";
import { outputSince, tell } from "./shell";

/** Wide enough that no line of an answer wraps. */
const SIZE = { cols: 512, rows: 40 };
/** A login shell reads its settings first, and would lose what is typed meanwhile. */
const SETTLE = 1_200;
const OPENING = 15_000;

/** The command may have run all the same. */
export class NoAnswer extends Error {}

/** Quoted so that bash, zsh and fish all read it as this one text. Fish alone reads a backslash inside single quotes. */
export const quoted = (text: string) => `'${text.replace(/['\\]/g, (sign) => (sign === "'" ? `'"'"'` : `'"\\\\"'`))}'`;

/** Drops colours and other orders to the terminal. */
// eslint-disable-next-line no-control-regex
const plain = (text: string) => text.replace(/\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[ -/]*[0-~])/g, "").replace(/\r/g, "");

/** The two halves of a mark meet only in the answer, so the echo of the command is never taken for one. */
function command(script: string, args: ReadonlyArray<string>, a: string, b: string): string {
  const whole = `a=$1; b=$2; shift 2; echo "$a$b"; ( ${script} ); echo "$b$a"`;
  // The space in front keeps it out of most shell histories.
  return ` sh -c ${[whole, "sh", a, b, ...args].map(quoted).join(" ")}\r`;
}

export function openHiddenShell({ api }: Canvas, machine: string) {
  const { terminal } = api;
  if (!terminal) throw new Error("Terminals are off. Customize Foyer turns them on.");
  const ref = { threadId: `fleet-ask-${crypto.randomUUID()}`, terminalId: "ask" };
  const atom = terminal.attach({ environmentId: machine, input: { ...ref, cwd: "/", ...SIZE, restartIfNotRunning: false } });
  const ending = new AbortController();
  const { signal } = ending;

  /** Waits until `read` finds something in what the shell has said. */
  const wait = <T,>(read: (state: FleetTerminalState) => T | null, within: number) =>
    new Promise<T>((resolve, reject) => {
      signal.throwIfAborted();
      const end = (finish: () => void) => {
        clearTimeout(timer);
        stop();
        signal.removeEventListener("abort", onClose);
        finish();
      };
      const look = () => {
        const result = api.store.get(atom);
        if (result._tag === "Failure") end(() => reject(new Error("This machine opened no shell.")));
        if (result._tag !== "Success") return;
        const found = read(result.value);
        if (found !== null) end(() => resolve(found));
      };
      const onClose = () => end(() => reject(signal.reason));
      const timer = setTimeout(() => end(() => reject(new NoAnswer("No answer came."))), within);
      const stop = api.store.subscribe(atom, look);
      signal.addEventListener("abort", onClose);
      look();
    });

  // This one keeps the shell open between questions.
  const hold = api.store.subscribe(atom, () => {});
  const ready = wait(({ status, pid }) => (status === "running" ? pid : null), OPENING).then(async (pid) => {
    await new Promise((resolve) => setTimeout(resolve, SETTLE));
    return pid;
  });
  // Whoever asks hears of it.
  ready.catch(() => {});

  const close = () => {
    if (signal.aborted) return;
    ending.abort(new NoAnswer("The question was dropped."));
    hold();
    window.removeEventListener("pagehide", close);
    void tell(api, machine, terminal.close, { ...ref, deleteHistory: true });
  };
  window.addEventListener("pagehide", close);

  /**
   * Runs a script with `sh` and gives the lines of its answer.
   * The script is always the same text. What differs goes into `args`, which it reads as $1, $2 and so on.
   */
  const ask = async (script: string, args: ReadonlyArray<string>, within: number): Promise<ReadonlyArray<string>> => {
    const pid = await ready;
    const [a, b] = [crypto.randomUUID(), crypto.randomUUID()];
    const [start, end] = [a + b, b + a];
    const before = await wait(({ output }) => output, OPENING);
    const isSent = await tell(api, machine, terminal.write, { ...ref, data: command(script, args, a, b), expectedPid: pid });
    if (!isSent) throw new Error("This machine took no question.");
    return wait(({ output }) => {
      const said = plain(outputSince(output, before).text);
      const [from, to] = [said.indexOf(start), said.lastIndexOf(end)];
      return from < 0 || to < from ? null : said.slice(from + start.length, to).split("\n").map((line) => line.trimEnd()).filter(Boolean);
    }, within);
  };
  return { ask, close };
}
