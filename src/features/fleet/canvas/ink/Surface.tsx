// The two canvas elements that the drawings are painted on, and the text field over them.
import { useLayoutEffect, useRef } from "react";

import { useBoard, useCanvas } from "../context";
import { insideOf, useInk } from "./ink";
import { createPainter } from "./painter";
import { listenForInk } from "./pointer";
import { Words } from "./Words";

export function InkSurface() {
  const canvas = useCanvas();
  const drawing = useBoard(({ ui }) => ui.drawing);
  const editing = useInk((state) => state.editing);
  const area = useRef<HTMLDivElement>(null);
  const lower = useRef<HTMLCanvasElement>(null);
  const upper = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => createPainter(insideOf(canvas), lower.current!, upper.current!), [canvas]);
  useLayoutEffect(() => (drawing ? listenForInk(insideOf(canvas), area.current!) : undefined), [canvas, drawing]);

  return (
    <div className="fc-ink">
      <canvas ref={lower} aria-hidden="true" />
      <canvas ref={upper} aria-hidden="true" />
      <div ref={area} className="fc-ink-area" />
      {editing ? <Words key={editing} id={editing} /> : null}
    </div>
  );
}
