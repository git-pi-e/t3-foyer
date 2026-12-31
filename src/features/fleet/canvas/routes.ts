// The paths of links. Every path of one kind has the same letters, so the stylesheet can let its `d` glide.
import { middleOf } from "./geometry";
import type { Box, Point } from "./types";

const ROUND = 10;

const round = (value: number) => Math.round(value * 10) / 10;
const at = ({ x, y }: Point) => `${round(x)} ${round(y)}`;

/** The point on the way from `corner` to `end` where a corner begins to bend. */
function bend(corner: Point, end: Point): Point {
  const [dx, dy] = [end.x - corner.x, end.y - corner.y];
  const length = Math.hypot(dx, dy);
  const share = length === 0 ? 0 : Math.min(ROUND, length / 2) / length;
  return { x: corner.x + dx * share, y: corner.y + dy * share };
}

/** Straight lines with round corners. */
function lines(points: ReadonlyArray<Point>): string {
  const steps = points.slice(1).map((point, index) => {
    const next = points[index + 2];
    return next ? `L ${at(bend(point, points[index]!))} Q ${at(point)} ${at(bend(point, next))}` : `L ${at(point)}`;
  });
  return `M ${at(points[0]!)} ${steps.join(" ")}`;
}

/** One smooth line between the sides that face each other. */
export function curve(from: Box, to: Box): string {
  const [a, b] = [middleOf(from), middleOf(to)];
  const [below, above] = [to.y >= from.y + from.h, from.y >= to.y + to.h];
  if (below || above) {
    const start = { x: a.x, y: below ? from.y + from.h : from.y };
    const end = { x: b.x, y: below ? to.y : to.y + to.h };
    const y = (start.y + end.y) / 2;
    return `M ${at(start)} C ${at({ x: a.x, y })} ${at({ x: b.x, y })} ${at(end)}`;
  }
  const right = b.x >= a.x;
  const start = { x: right ? from.x + from.w : from.x, y: a.y };
  const end = { x: right ? to.x : to.x + to.w, y: b.y };
  const x = (start.x + end.x) / 2;
  return `M ${at(start)} C ${at({ x, y: a.y })} ${at({ x, y: b.y })} ${at(end)}`;
}

/** From a machine down to the line on the left of a column, and from there to one card. */
export function trunk(hub: Box, card: Box): string {
  const [{ x }, { y }] = [middleOf(hub), middleOf(card)];
  const [bus, side] = [hub.y + hub.h + 26, card.x - 20];
  return lines([
    { x, y: hub.y + hub.h },
    { x, y: bus },
    { x: side, y: bus },
    { x: side, y },
    { x: card.x, y },
  ]);
}

/** From a machine to a frame in a later row, around the rows above it. `left` is where those rows begin. */
export const aisle =
  (left: number) =>
  (hub: Box, frame: Box): string => {
    const { x } = middleOf(hub);
    const [side, bus, above, end] = [left - 20, hub.y + hub.h + 26, frame.y - 12, frame.x + 34];
    return lines([
      { x, y: hub.y + hub.h },
      { x, y: bus },
      { x: side, y: bus },
      { x: side, y: above },
      { x: end, y: above },
      { x: end, y: frame.y },
    ]);
  };

/** From the lower left of a card to one of its subagents below. */
export function branch(parent: Box, child: Box): string {
  const [x, { y }] = [parent.x + 11, middleOf(child)];
  return lines([{ x, y: parent.y + parent.h }, { x, y }, { x: child.x, y }]);
}
