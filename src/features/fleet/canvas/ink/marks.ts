// Paints what is not a drawing: frames, handles, the selection box, snap lines and what an arrow would be attached to.
import { middleOf } from "../geometry";
import type { Palette } from "../palette";
import type { Point } from "../types";
import { NO_DRAFT, type Drawings } from "./drawings";
import { chosen } from "./edits";
import { frameOf, handlesOf, paddedBy, type Frame } from "./selection";
import { boxCorners, isBoxed, turn, type Points } from "./shapes";

type Context = CanvasRenderingContext2D;

function outlined(context: Context, points: Points, alpha = 1) {
  context.globalAlpha = alpha;
  context.beginPath();
  for (const { x, y } of points) context.lineTo(x, y);
  context.closePath();
  context.stroke();
  context.globalAlpha = 1;
}

function paintFrames(context: Context, ink: Drawings, screen: (point: Point) => Point) {
  const shown = chosen(ink.state()).map(ink.shownOf);
  const ring = (frame: Frame, alpha?: number) => {
    const wide = paddedBy(frame, ink.canvas.camera.view().z);
    outlined(context, boxCorners(wide).map((corner) => screen(turn(corner, middleOf(wide), wide.angle))), alpha);
  };
  const frame = frameOf(ink, shown);
  if (shown.some(({ locked }) => locked)) context.setLineDash([5, 5]);
  if (frame) ring(frame);
  context.setLineDash([]);
  if (shown.length === 1 || shown.length > 100) return;
  for (const record of shown) ring(isBoxed(record) ? record : { ...ink.boxOfRecord(record), angle: 0 }, 0.4);
}

function paintHandles(context: Context, ink: Drawings, palette: Palette, screen: (point: Point) => Point) {
  for (const { kind, at } of handlesOf(ink)) {
    const { x, y } = screen(at);
    context.beginPath();
    if (kind === "size") context.roundRect(x - 4, y - 4, 8, 8, 2);
    else context.arc(x, y, kind === "middle" ? 3 : 5, 0, 2 * Math.PI);
    context.fillStyle = kind === "middle" ? palette.accent : palette.bg;
    context.fill();
    context.stroke();
  }
}

/** `context` counts in pixels. */
export function paintMarks(context: Context, ink: Drawings, palette: Palette) {
  const { draft, editing } = ink.state();
  const { camera } = ink.canvas;
  const { x: left, y: top, z } = camera.view();
  const { w, h } = camera.size();
  const screen = ({ x, y }: Point): Point => ({ x: x * z + left, y: y * z + top });
  context.strokeStyle = palette.accent;
  context.lineWidth = 1.5;
  if (!editing) paintFrames(context, ink, screen);
  if (draft === NO_DRAFT) return paintHandles(context, ink, palette, screen);

  if (draft.box) {
    const corners = boxCorners(draft.box).map(screen);
    context.globalAlpha = 0.08;
    context.fillStyle = palette.accent;
    context.fillRect(corners[0]!.x, corners[0]!.y, draft.box.w * z, draft.box.h * z);
    outlined(context, corners);
  }
  const target = draft.target === null ? null : ink.outlineOf(draft.target);
  if (target) {
    context.lineWidth = 3;
    outlined(context, target.map(screen), 0.6);
  }
  context.strokeStyle = palette.hue3;
  context.lineWidth = 1;
  for (const { x, y } of draft.guides) {
    const at = screen({ x: x ?? 0, y: y ?? 0 });
    outlined(context, x === undefined ? [{ x: 0, y: at.y }, { x: w, y: at.y }] : [{ x: at.x, y: 0 }, { x: at.x, y: h }]);
  }
}
