// Where an arrow runs, from the edge of what it is attached to, around its bends. Pure, so test/ink.test.mjs runs it.
import { middleOf } from "../geometry";
import type { Point } from "../types";
import type { LineRecord } from "./records";
import { between, boxAround, crossing, distance, type Points } from "./shapes";

/** The outline of a drawing, card or tile, or null for one that is not on the board now. */
type OutlineOf = (id: string) => Points | null;

/** The room between the end of an arrow and what it points at. */
const GAP = 6;
const CORNER = 18;

/** Where a line from the middle of a target to `aim` leaves its outline. */
function edge(outline: Points, middle: Point, aim: Point): Point {
  const shares = outline.map((point, index) => crossing(middle, aim, outline.at(index - 1)!, point) ?? 0);
  const far = distance(middle, aim);
  const share = Math.max(...shares);
  return far === 0 || share === 0 ? middle : between(middle, aim, Math.min(1, share + GAP / far));
}

/** Both ends, and whether an elbow leaves them to the side or up and down. An elbow has no use for bends. */
function endsOf({ a, b, bends, start, end, route }: LineRecord, outlineOf: OutlineOf) {
  const [from, to] = [start && outlineOf(start), end && outlineOf(end)];
  const [first, last] = [from ? middleOf(boxAround(from)) : a, to ? middleOf(boxAround(to)) : b];
  const isLevel = Math.abs(last.x - first.x) >= Math.abs(last.y - first.y);
  const aim = (here: Point, there: Point, bend: Point | undefined) => {
    if (route !== "elbow") return bend ?? there;
    return isLevel ? { x: there.x, y: here.y } : { x: here.x, y: there.y };
  };
  return {
    a: from ? edge(from, first, aim(first, last, bends[0])) : first,
    b: to ? edge(to, last, aim(last, first, bends.at(-1))) : last,
    isLevel,
  };
}

/** Both ends and the bends between them. */
export function knotsOf(line: LineRecord, outlineOf: OutlineOf): Points {
  const { a, b } = endsOf(line, outlineOf);
  return line.route === "elbow" ? [a, b] : [a, ...line.bends, b];
}

/** One smooth curve through all knots. The direction at a knot is that from the one before it to the one after it. */
function smooth(knots: Points, piece: number, share: number): Point {
  const [p, a, b, q] = [knots[piece - 1] ?? knots[piece]!, knots[piece]!, knots[piece + 1]!, knots[piece + 2] ?? knots[piece + 1]!];
  const [s2, s3] = [share ** 2, share ** 3];
  const along = (axis: "x" | "y") =>
    a[axis] * (2 * s3 - 3 * s2 + 1) + b[axis] * (3 * s2 - 2 * s3) + ((b[axis] - p[axis]) / 2) * (s3 - 2 * s2 + share) + ((q[axis] - a[axis]) / 2) * (s3 - s2);
  return { x: along("x"), y: along("y") };
}

/** A corner as six short pieces of a curve. */
function rounded(from: Point, corner: Point, to: Point, radius: number): Points {
  const near = between(corner, from, radius / distance(corner, from));
  const far = between(corner, to, radius / distance(corner, to));
  return [0, 1, 2, 3, 4, 5, 6].map((step) => between(between(near, corner, step / 6), between(corner, far, step / 6), step / 6));
}

function elbow({ a, b, isLevel }: ReturnType<typeof endsOf>): Points {
  const half = between(a, b);
  const [c, d] = isLevel ? [{ x: half.x, y: a.y }, { x: half.x, y: b.y }] : [{ x: a.x, y: half.y }, { x: b.x, y: half.y }];
  const radius = Math.min(CORNER, distance(a, c), distance(c, d) / 2);
  return radius === 0 ? [a, b] : [a, ...rounded(a, c, d, radius), ...rounded(c, d, b, radius), b];
}

/** The whole way as short straight pieces, fine enough to look like a curve. */
export function routeOf(line: LineRecord, outlineOf: OutlineOf): Points {
  if (line.route === "elbow") return elbow(endsOf(line, outlineOf));
  const knots = knotsOf(line, outlineOf);
  if (line.route === "sharp" || knots.length === 2) return knots;
  const curves = knots.slice(1).flatMap((knot, piece) => {
    const count = Math.min(64, Math.max(4, Math.ceil(distance(knots[piece]!, knot) / 8)));
    return Array.from({ length: count }, (_, index) => smooth(knots, piece, (index + 1) / count));
  });
  return [knots[0]!, ...curves];
}

/** The middle of each piece between two knots, where a new bend can be pulled out. */
export const middlesOf = ({ route }: LineRecord, knots: Points): Points =>
  route === "elbow" ? [] : knots.slice(1).map((knot, piece) => (route === "round" ? smooth(knots, piece, 0.5) : between(knots[piece]!, knot)));

export const lengthOf = (points: Points) => points.reduce((sum, point, index) => sum + (index ? distance(points[index - 1]!, point) : 0), 0);

/** What is left of a line without a stretch at its start. */
function shortened(points: Points, by: number): Points {
  let left = by;
  for (let index = 1; index < points.length; index += 1) {
    const [from, to] = [points[index - 1]!, points[index]!];
    const step = distance(from, to);
    if (step > left) return [between(from, to, left / step), ...points.slice(index)];
    left -= step;
  }
  return points.slice(-1);
}

/** The same at both ends. */
export const trimmed = (points: Points, start: number, end: number): Points => shortened(shortened(points, start).toReversed(), end).toReversed();

/** The label of a line sits half way along it. */
export const labelPlace = (route: Points): Point => shortened(route, lengthOf(route) / 2)[0]!;
