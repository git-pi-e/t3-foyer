// The field in which the text of a drawing is written. It lies exactly over the painted text.
import { useEffect, useLayoutEffect, useRef } from "react";

import { useBoard, useCanvas } from "../context";
import { middleOf } from "../geometry";
import { endText, write } from "./edits";
import { insideOf, useInk, type InkInside } from "./ink";
import { fontOf, LINE_HEIGHT, LONGEST, measure, wordingOf } from "./letters";
import { textColor } from "./paint";
import type { ShapeRecord, TextRecord } from "./records";
import { labelPlace } from "./routes";
import { isLine, isText } from "./shapes";

/** Puts the field where the text is, with the same size, turn and zoom. */
function lay(ink: InkInside, field: HTMLTextAreaElement, id: string) {
  const record = ink.state().draft.records.get(id);
  const wording = record && wordingOf(record);
  if (!wording) return;
  const { x, y, z } = ink.canvas.camera.view();
  const { w, h } = measure(wording);
  // The label of a line has no box of its own, so its field is only as wide as its words.
  const room = isText(record) ? record.w : isLine(record) ? Math.min(w + wording.font, wording.width!) : wording.width!;
  const middle = isLine(record) ? labelPlace(ink.pathOf(record)) : middleOf(record as ShapeRecord | TextRecord);
  Object.assign(field.style, {
    // A little wider, so that the browser never breaks a line that the canvas does not break.
    width: `${wording.width === null ? room + wording.font : room + 1}px`,
    height: `${h}px`,
    font: fontOf(wording),
    lineHeight: String(LINE_HEIGHT),
    textAlign: wording.align,
    whiteSpace: wording.width === null ? "pre" : "pre-wrap",
    color: textColor(record, ink.canvas.store.get().theme === "dark"),
    transform: `translate(${x + middle.x * z}px, ${y + middle.y * z}px) scale(${z}) rotate(${"angle" in record ? record.angle : 0}rad) translate(-50%, -50%)`,
  });
}

export function Words({ id }: { readonly id: string }) {
  const canvas = useCanvas();
  const field = useRef<HTMLTextAreaElement>(null);
  const record = useInk((state) => state.draft.records.get(id));
  const theme = useBoard((state) => state.theme);

  useLayoutEffect(() => {
    const place = () => lay(insideOf(canvas), field.current!, id);
    place();
    return canvas.camera.onMove(place);
  }, [canvas, record, id, theme]);
  useEffect(() => {
    field.current!.focus({ preventScroll: true });
    field.current!.select();
    // The field goes away with the focus in it, and the keys belong to the board again.
    return () => canvas.actions.focus();
  }, [canvas]);

  return (
    <textarea
      ref={field}
      className="fc-words"
      aria-label="Text of the drawing"
      maxLength={LONGEST}
      spellCheck={false}
      value={record && "text" in record ? record.text : ""}
      onChange={(event) => write(insideOf(canvas), event.target.value)}
      onKeyDown={(event) => {
        // While Japanese and others are composed, Enter belongs to the composition. Escape goes to ../input.ts.
        if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        endText(insideOf(canvas));
      }}
    />
  );
}
