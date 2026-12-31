// The empty window of the quick view. quick-view.ts moves it, fills it in and hides it.
import { memo } from "react";

import { Act } from "../parts";
import { useCanvas } from "../context";

/** Drawn once. React must not touch what quick-view.ts has changed since. */
export const Peek = memo(function Peek() {
  const canvas = useCanvas();
  return (
    <>
      <div className="peek-scrim" hidden />
      <div className="peek-frame" hidden>
        <div className="peek-bar">
          <i className="fc-dot" />
          <strong className="fc-cut" />
          <small className="fc-cut" />
          <Act icon="bigger" label="Open in the whole window" onClick={() => canvas.peek.closePeek(true)} />
          <Act icon="close" label="Back to the canvas" data-action="peekClose" onClick={() => canvas.peek.closePeek()} />
        </div>
      </div>
    </>
  );
});
