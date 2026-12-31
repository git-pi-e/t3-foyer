// The bars and the style panel that show while drawing.
import { useLayoutEffect, useRef, type MouseEvent, type ReactNode } from "react";

import { Icon } from "../../../../ui/kit";
import { useBoard, useCanvas } from "../context";
import { Act } from "../parts";
import { TOOLS, withCommand } from "./commands";
import type { Tool } from "./drawings";
import { choicesOf, chosen, duplicate, kindsOf, remove, restyle, takes, type Choices } from "./edits";
import { insideOf, useInk } from "./ink";
import { fontOf } from "./letters";
import { COLOURS, paintRecord, shownColor } from "./paint";
import { DEFAULT_STYLE, type Family, type InkRecord } from "./records";

/** A press on a bar leaves the focus on the board or in the text, so that the keys go on working. */
const keepFocus = (event: MouseEvent) => {
  if (!(event.target as Element).matches("input")) event.preventDefault();
};

type Name = keyof Choices;
type Option = readonly [value: string | number, label: string];

const HEADS: ReadonlyArray<Option> = [["none", "No head"], ["arrow", "Arrow"], ["triangle", "Triangle"], ["dot", "Dot"]];
const GROUPS: ReadonlyArray<{ readonly name: Name; readonly label: string; readonly options: ReadonlyArray<Option> }> = [
  { name: "size", label: "Size", options: [[2, "Small"], [3.5, "Medium"], [5, "Large"], [7, "Extra large"]] },
  { name: "stroke", label: "Line", options: [["rough", "Hand-drawn"], ["clean", "Even"], ["dash", "Dashed"], ["dot", "Dotted"]] },
  { name: "fill", label: "Fill", options: [["none", "No fill"], ["paper", "Like a card, covers what is behind"], ["solid", "Tinted"], ["hachure", "Hatched"]] },
  { name: "corners", label: "Corners", options: [["round", "Round corners"], ["sharp", "Sharp corners"]] },
  { name: "route", label: "Path", options: [["round", "Curved"], ["sharp", "Straight pieces"], ["elbow", "Level and upright"]] },
  { name: "startHead", label: "Start", options: HEADS },
  { name: "endHead", label: "End", options: HEADS },
  { name: "family", label: "Font", options: [["draw", "Handwritten"], ["sans", "Plain"]] },
  { name: "align", label: "Align", options: [["left", "Align left"], ["center", "Align center"], ["right", "Align right"]] },
];

// The samples are drawings themselves, so they always look like what they stand for.

const wave = Array.from({ length: 14 }, (_, index) => ({ x: 4 + index * 2, y: 10 + Math.sin(index / 2.1) * 5 }));
const box = { kind: "rect", x: 7, y: 3, w: 20, h: 14, stroke: "clean", size: 1.6 };
const level = { kind: "arrow", a: { x: 9, y: 17 }, b: { x: 47, y: 17 }, bends: [], stroke: "clean", size: 2.6, startHead: "none", endHead: "none" };
const SAMPLES: Partial<Record<Name, object>> = {
  stroke: { kind: "pen", points: wave, x: 4, y: 5, w: 26, h: 10, size: 2.2 },
  fill: box,
  corners: box,
  route: { ...level, a: { x: 8, y: 26 }, b: { x: 48, y: 10 }, bends: [{ x: 22, y: 8 }], endHead: "arrow" },
  startHead: level,
  endHead: level,
};
const sampleOf = (fields: object) => ({ ...DEFAULT_STYLE, id: "sample", order: 0, seed: 7, angle: 0, start: null, end: null, text: "", ...fields }) as unknown as InkRecord;
/** Lies below each fill, to show which one covers it. */
const behind = sampleOf({ kind: "line", a: { x: 1, y: 10 }, b: { x: 33, y: 10 }, bends: [], size: 1.2, stroke: "clean", opacity: 0.45 });

function Sample({ name, value }: { readonly name: Name; readonly value: Option[0] }) {
  const canvas = useCanvas();
  const look = useBoard((state) => state.look);
  const element = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    // A line by hand swells, which only shows when it is wide.
    const record = sampleOf({ ...SAMPLES[name], [name]: value, ...(value === "rough" ? { size: 3.4 } : {}) });
    const context = element.current!.getContext("2d")!;
    // Arrows are larger and shown smaller, because their heads have a least size.
    const scale = 2 * (record.kind === "arrow" ? 0.6 : 1);
    context.reset();
    context.scale(scale, scale);
    // Nothing gets simpler here, as it does far out on the board.
    const brush = insideOf(canvas).brush(2);
    if (name === "fill" && value !== "hachure") paintRecord(context, behind, brush);
    paintRecord(context, record, brush);
  }, [canvas, look, name, value]);
  return <canvas ref={element} width={68} height={40} aria-hidden="true" />;
}

const SHORT: Readonly<Record<string, string>> = { 2: "S", 3.5: "M", 5: "L", 7: "XL" };
const SIDES: Readonly<Record<string, string>> = { left: "alignLeft", center: "alignCenter", right: "alignRight" };

function faceOf(name: Name, value: Option[0]): ReactNode {
  if (name === "size") return SHORT[value];
  if (name === "family") return <span style={{ font: fontOf({ family: value as Family, font: 15 }) }}>Aa</span>;
  if (name === "align") return <Icon name={SIDES[value]!} size={16} />;
  return <Sample name={name} value={value} />;
}

function StylePanel() {
  const canvas = useCanvas();
  const ink = insideOf(canvas);
  // Both as text, so that a drag draws nothing here.
  const kinds = useInk((state) => kindsOf(state).join());
  const style: Choices = JSON.parse(useInk((state) => JSON.stringify(choicesOf(state))));
  const dark = useBoard(({ theme }) => theme === "dark");
  const isOpen = useInk(({ panel }) => panel === "style");
  if (!kinds) return null;

  const has = (name: Name) => kinds.split(",").some((kind) => takes(kind).includes(name));
  const pick = (change: Partial<Choices>) => restyle(ink, change);
  const giveFocusBack = () => (canvas.dialog.querySelector<HTMLElement>(".fc-words") ?? canvas.dialog.querySelector<HTMLElement>(".fc-board"))?.focus({ preventScroll: true });
  return (
    <div className="fc-style" role="group" aria-label="Style of the drawing" data-own data-open={isOpen || undefined} onMouseDown={keepFocus}>
      {has("color") ? (
        <div role="group" aria-label="Colour" className="fc-colours">
          {COLOURS.map(([color, name]) => (
            <button key={color} type="button" className="fc-focus" aria-label={name} title={name} aria-pressed={style.color === color} style={{ color: shownColor(color, dark) }} onClick={() => pick({ color })} />
          ))}
        </div>
      ) : null}
      <label className="fc-choice">
        <span>Opacity</span>
        <input type="range" className="fc-focus" min={0.1} max={1} step={0.05} value={style.opacity} onChange={({ target }) => pick({ opacity: Number(target.value) })} onPointerUp={giveFocusBack} />
      </label>
      {GROUPS.filter(({ name }) => has(name)).map(({ name, label, options }) => (
        <div key={name} role="group" aria-label={label} className="fc-choice">
          <span>{label}</span>
          {options.map(([value, about]) => (
            <button key={value} type="button" className="fc-act" aria-label={about} title={about} aria-pressed={style[name] === value} onClick={() => pick({ [name]: value })}>
              {faceOf(name, value)}
            </button>
          ))}
        </div>
      ))}
      {has("startHead") ? (
        <Act icon="swap" label="Swap both ends" onClick={() => pick({ startHead: style.endHead, endHead: style.startHead })}>
          Swap ends
        </Act>
      ) : null}
    </div>
  );
}

function TopBar() {
  const canvas = useCanvas();
  const ink = insideOf(canvas);
  const canUndo = useInk((state) => state.canUndo);
  const canRedo = useInk((state) => state.canRedo);
  const isAny = useInk(({ selected }) => selected.size > 0);
  const isFree = useInk(({ records, selected }) => [...selected].some((id) => !records.get(id)?.locked));
  const isEmpty = useInk(({ records }) => records.size === 0);
  const trouble = useInk((state) => state.trouble);
  const isStyling = useInk(({ panel }) => panel === "style");
  const color = useInk((state) => choicesOf(state).color);
  const dark = useBoard(({ theme }) => theme === "dark");
  const send = ({ currentTarget }: MouseEvent) => {
    const { left, bottom } = currentTarget.getBoundingClientRect();
    canvas.menus.open({ x: left, y: bottom + 6 }, ink.recipients());
  };
  return (
    <div className="fc-ink-bar" role="toolbar" aria-label="Drawing" data-own onMouseDown={keepFocus}>
      <Act icon="undo" label={`Undo (${withCommand("Z")})`} disabled={!canUndo} onClick={ink.undo} />
      <Act icon="redo" label={`Redo (${withCommand("⇧Z")})`} disabled={!canRedo} onClick={ink.redo} />
      <Act icon="trash" label="Delete (⌫)" disabled={!isFree} onClick={() => remove(ink, chosen(ink.state()))} />
      <Act icon="copy" label={`Duplicate (${withCommand("D")})`} disabled={!isAny} onClick={() => duplicate(ink)} />
      <button type="button" className="fc-act fc-colour-dot" aria-label="Style" title="Style" aria-expanded={isStyling} style={{ color: shownColor(color, dark) }} onClick={() => ink.set({ panel: isStyling ? null : "style" })} />
      <i />
      {trouble ? (
        <Act icon="warning" label="Not saved yet. Try again now" className="fc-trouble" onClick={ink.retry}>
          Not saved yet
        </Act>
      ) : null}
      <Act icon="bot" label="Send the drawing to an agent" disabled={isEmpty} onClick={send}>
        To agent
      </Act>
      <Act icon="check" label="Done drawing (Esc)" className="fc-main" onClick={ink.stop}>
        Done
      </Act>
    </div>
  );
}

function ToolButton({ tool }: { readonly tool: Tool }) {
  const ink = insideOf(useCanvas());
  const isOn = useInk((state) => state.tool === tool);
  const { icon, label, shown } = TOOLS.find((entry) => entry.tool === tool)!;
  return <Act icon={icon} size={19} label={shown ? `${label} (${shown})` : label} aria-pressed={isOn} onClick={() => ink.pick(tool)} />;
}

const toolButtons = (more: boolean) => TOOLS.filter((entry) => Boolean(entry.more) === more).map(({ tool }) => <ToolButton key={tool} tool={tool} />);

function Dock() {
  const ink = insideOf(useCanvas());
  const isMore = useInk(({ panel }) => panel === "more");
  const shape = useInk((state) => state.shape);
  const keeps = useInk((state) => state.keeps);
  const canKeep = useInk(({ tool }) => tool !== "select" && tool !== "hand");
  return (
    <div className="fc-dock" role="toolbar" aria-label="Drawing tools" data-own onMouseDown={keepFocus}>
      {canKeep ? <Act icon="lock" label="Keep the tool after one use (Q)" className="fc-keep" aria-pressed={keeps} onClick={() => ink.set({ keeps: !keeps })} /> : null}
      {toolButtons(false)}
      <Act icon="image" size={19} label="Picture (I)" onClick={ink.choosePictures} />
      <i />
      <ToolButton tool={shape} />
      <Act icon="up" label="More tools" aria-expanded={isMore} onClick={() => ink.set({ panel: isMore ? null : "more" })} />
      {isMore ? (
        <div className="fc-more" role="group" aria-label="More tools">
          {toolButtons(true)}
        </div>
      ) : null}
    </div>
  );
}

export function InkControls() {
  const drawing = useBoard(({ ui }) => ui.drawing);
  if (!drawing) return null;
  return (
    <>
      <TopBar />
      <StylePanel />
      <Dock />
    </>
  );
}
