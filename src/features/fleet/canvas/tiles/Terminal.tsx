// A shell on any machine, drawn by T3's own terminal. The shell belongs to the machine and runs on when this goes away.
import { useEffect, useRef, useState } from "react";

import type { FleetTerminalState, TerminalSurface } from "../../../../host/fleetTypes";
import { useBoard, useCanvas } from "../context";
import type { Canvas, ShellTile, Theme, TileProps } from "../types";
import { Strip } from "./pieces";
import { createSender, outputSince, OWN_COLORS, readPointerUnscaled, shellThemeOf, tell } from "./shell";

const FONT_SIZE = 12.5;
const STARTING = "Starting…";

const colorsOf = ({ api }: Canvas, view: HTMLElement, theme: Theme) => api.terminalTheme(view, theme) ?? OWN_COLORS[theme];

/** The renderer in its element, with everything a person does in it on the way to the shell. */
async function openSurface(canvas: Canvas, tile: ShellTile, view: HTMLElement, onLost: () => void): Promise<TerminalSurface> {
  const { actions, api, store } = canvas;
  const { env: environmentId, threadId, terminalId } = tile;
  const { renderer, host } = await api.loadTerminal!();
  const send = createSender(
    (data, kind) => tell(api, environmentId, api.terminal?.write, { threadId, terminalId, data, ...(kind === "text" ? {} : { [kind]: true }) }),
    onLost,
  );
  return renderer.create(view, {
    host,
    theme: colorsOf(canvas, view, shellThemeOf(store.get())),
    font: { size: FONT_SIZE },
    onData: (data) => send(data, "text"),
    onBinary: (data) => send(data, "binary"),
    onReply: (data) => send(data, "reply"),
    // A size that gets lost is sent again with the next one, and with the next visit.
    onResize: (cols, rows) => void tell(api, environmentId, api.terminal?.resize, { threadId, terminalId, cols, rows }),
    onSelectionChange: () => {},
    // Every other key is the shell's, so this one is the way out. input.ts takes it first while the tile is large.
    beforeKey: ({ key, shiftKey, type }) => {
      const leaves = key === "Escape" && shiftKey;
      if (leaves && type === "keydown") actions.focus();
      return !leaves;
    },
    onLinkActivate: (text) => {
      if (/^https?:\/\//i.test(text)) window.open(text, "_blank", "noopener,noreferrer");
    },
  });
}

/** Why there is nothing to type into, or null while the shell runs. */
function wordFor({ status, error }: FleetTerminalState): string | null {
  if (status === "exited" || status === "closed") return "This shell has ended.";
  return status === "error" ? (error ?? "This shell stopped with an error.") : null;
}

export function TerminalBody({ tile, seen }: TileProps<ShellTile>) {
  const canvas = useCanvas();
  const { api } = canvas;
  const { env: environmentId, threadId, terminalId } = tile;
  const cwd = tile.cwd || "/";
  const isOn = useBoard(() => Boolean(api.terminal && api.loadTerminal));
  const isOnline = useBoard(({ model }) => model.machines.get(environmentId)?.online ?? false);
  const theme = useBoard(shellThemeOf);
  const look = useBoard((state) => state.look);
  const view = useRef<HTMLDivElement>(null);
  const [surface, setSurface] = useState<TerminalSurface | null>(null);
  const [word, setWord] = useState<string | null>(null);
  const attachAgain = useRef(() => {});

  useEffect(() => {
    const element = view.current;
    if (!isOn || !element) return;
    let isOver = false;
    let end = () => {};
    openSurface(canvas, tile, element, () => setWord("What you type does not arrive.")).then(
      (made) => {
        if (isOver) return made.dispose();
        const stop = readPointerUnscaled(element, element.querySelector("canvas")!);
        end = () => {
          stop();
          made.dispose();
        };
        setSurface(made);
        if (element.closest(".tile")?.contains(document.activeElement)) made.focus();
      },
      () => {
        if (!isOver) setWord("T3 Code’s terminal could not be loaded.");
      },
    );
    return () => {
      isOver = true;
      setSurface(null);
      end();
    };
    // A tile keeps its shell for life, so only its id counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, isOn, tile.id]);

  useEffect(() => {
    const element = view.current;
    if (!surface || !element) return;
    const colors = colorsOf(canvas, element, theme);
    const { r, g, b } = colors.background;
    element.style.backgroundColor = `rgb(${r} ${g} ${b})`;
    surface.setTheme(colors);
  }, [canvas, surface, theme, look]);

  useEffect(() => surface?.setVisible(seen), [surface, seen]);

  useEffect(() => {
    if (!surface || !isOnline || !api.terminal) return;
    const { cols, rows } = surface;
    const atom = api.terminal.attach({ environmentId, input: { threadId, terminalId, cwd, cols, rows, restartIfNotRunning: false } });
    attachAgain.current = () => api.store.refresh(atom);
    let drawn: FleetTerminalState["output"] | null = null;
    const read = () => {
      const result = api.store.get(atom);
      if (result._tag === "Failure") setWord("This shell could not be reached.");
      if (result._tag !== "Success") return;
      const { output } = result.value;
      const { text, again } = outputSince(output, drawn);
      drawn = output;
      if (again) surface.resetAndWrite(text);
      else if (text !== "") surface.write(text);
      setWord(wordFor(result.value));
    };
    const stop = api.store.subscribe(atom, read);
    read();
    return stop;
  }, [api, surface, isOnline, environmentId, threadId, terminalId, cwd]);

  const restart = async () => {
    if (!surface) return;
    setWord(STARTING);
    const { cols, rows } = surface;
    const isStarted = await tell(api, environmentId, api.terminal?.open, { threadId, terminalId, cwd, cols, rows });
    if (!isStarted) return setWord("The shell could not be started. Its folder may be gone.");
    setWord(null);
    attachAgain.current();
    surface.focus();
  };

  const offline = "This machine is offline. The shell is still there when it comes back.";
  const text = isOn ? (isOnline ? word : offline) : "Terminals are off. Customize Foyer turns them on.";
  const canStart = surface !== null && isOnline && word !== STARTING;
  return (
    <>
      <div ref={view} className="shell-view" />
      {text === null ? null : <Strip text={text} again={canStart ? "Start again" : null} onAgain={() => void restart()} />}
    </>
  );
}
