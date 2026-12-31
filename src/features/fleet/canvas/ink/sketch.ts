// The hand-drawn look: outlines with a little wobble, a pen line that swells and thins, and hatching.
// All chance comes from the seed of a drawing, so the same record gives the same picture everywhere.
import { clamp } from "../geometry";
import type { Point } from "../types";
import type { ImageRecord, PenRecord, ShapeRecord } from "./records";
import { between, cornersOf, distance, type Points } from "./shapes";

/** The most that a corner moves, as a share of the diagonal and in board units. */
const WOBBLE = { share: 0.004, most: 3 } as const;
/** The cosine of 60 degrees. A pen line that turns by more keeps a corner there. */
const SHARP_TURN = 0.5;

/** Numbers from -1 to 1, always the same ones for a seed. */
function dice(seed: number): () => number {
  let state = 1 + (Math.abs(Math.round(seed)) % 2_147_483_646);
  const roll = () => (state = (state * 48_271) % 2_147_483_647) / 1_073_741_823.5 - 1;
  // Small seeds start with small numbers.
  roll();
  return roll;
}

/** Curves through the middles between the points, which takes the shake out of a hand. */
function through(path: Path2D, points: Points) {
  points.slice(1, -1).forEach((point, index) => {
    const half = between(point, points[index + 2]!);
    path.quadraticCurveTo(point.x, point.y, half.x, half.y);
  });
  const { x, y } = points.at(-1)!;
  path.lineTo(x, y);
}

/** The outline of a shape inside its box, exact or by hand. `pass` 1 is the second, lighter line. */
export function outlinePath(record: ShapeRecord | ImageRecord, isRough: boolean, pass: 0 | 1 = 0): Path2D {
  const { kind, w, h } = record;
  const path = new Path2D();
  const roll = dice(record.seed + pass * 7_919);
  const reach = isRough ? Math.min(WOBBLE.most, Math.hypot(w, h) * WOBBLE.share) * (1 + pass) : 0;
  const off = ({ x, y }: Point, by = reach) => ({ x: x + roll() * by, y: y + roll() * by });

  if (kind === "ellipse") {
    // The lower half is not quite as high as the upper one.
    const half = { x: w / 2, y: h / 2 };
    const [middle, upper, lower] = [off(half), off(half), off(half)];
    path.ellipse(middle.x, middle.y, Math.abs(upper.x), Math.abs(upper.y), 0, Math.PI, 2 * Math.PI);
    path.ellipse(middle.x, middle.y, Math.abs(upper.x), Math.abs(lower.y), 0, 0, Math.PI);
    path.closePath();
    return path;
  }

  const corners = cornersOf(kind, record).map((corner) => off(corner));
  const radius = kind === "note" ? 3 : kind === "rect" && record.corners === "round" ? Math.min(24, w / 4, h / 4) : 0;
  /** Where a rounded corner starts, on its side towards another corner. */
  const cut = (corner: Point, to: Point) => (radius ? between(corner, to, radius / distance(corner, to)) : corner);
  corners.forEach((corner, index) => {
    const [before, after] = [corners.at(index - 1)!, corners[(index + 1) % corners.length]!];
    const [near, far, end] = [cut(corner, before), cut(corner, after), cut(after, corner)];
    const bow = off(between(corner, after), reach * 1.6);
    if (index === 0) path.moveTo(near.x, near.y);
    path.quadraticCurveTo(corner.x, corner.y, far.x, far.y);
    path.quadraticCurveTo(bow.x, bow.y, end.x, end.y);
  });
  path.closePath();
  return path;
}

/** Slanted lines across the whole box. The shape itself cuts them off. */
export function hatching({ w, h, seed, fill, stroke }: ShapeRecord): Path2D {
  const path = new Path2D();
  const roll = dice(seed + 31);
  const uneven = stroke === "rough" ? 1.3 : 0;
  // Seven units apart, counted across the lines.
  for (let along = 7; along < w + h; along += 7 * Math.SQRT2) {
    const [start, end] = [along + roll() * uneven, along - h + roll() * uneven];
    path.moveTo(start, 0);
    path.lineTo(end, h);
    if (fill !== "cross-hatch") continue;
    path.moveTo(end, 0);
    path.lineTo(start, h);
  }
  return path;
}

/** A point of a pen line, with half the width of the line there. */
interface Knot extends Point {
  readonly r: number;
}

/** Fewer points without the small shakes. */
function knotsOf({ points, size }: PenRecord): ReadonlyArray<Knot> {
  const least = Math.max(1, size / 2);
  let r = size / 2;
  const kept: Knot[] = [];
  points.forEach((point, index) => {
    // The pointer reports at a steady pace, so the way between two reports is the speed.
    const speed = index ? distance(points[index - 1]!, point) : 0;
    r += ((size / 2) * (1 - 0.33 * clamp(speed / 24, 0, 1)) - r) * 0.2;
    const isFar = kept.length === 0 || distance(kept.at(-1)!, point) >= least;
    // The line ends where the pen did, so the last point takes the place of one too close to it.
    if (!isFar && index === points.length - 1 && kept.length > 1) kept.pop();
    else if (!isFar) return;
    kept.push({ x: point.x, y: point.y, r });
  });
  return kept;
}

/** The pieces of a pen line between its sharp corners. */
function runsOf(knots: ReadonlyArray<Knot>): ReadonlyArray<ReadonlyArray<Knot>> {
  const isCorner = (index: number) => {
    const [a, b, c] = [knots[index - 1], knots[index]!, knots[index + 1]];
    if (!a || !c) return false;
    return ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (distance(a, b) * distance(b, c)) < SHARP_TURN;
  };
  const runs: Knot[][] = [[]];
  knots.forEach((knot, index) => {
    runs.at(-1)!.push(knot);
    if (isCorner(index)) runs.push([knot]);
  });
  return runs.map((run) =>
    run.map((knot, index) => {
      const [a, c] = [run[index - 1], run[index + 1]];
      return a && c ? { x: (a.x + 2 * knot.x + c.x) / 4, y: (a.y + 2 * knot.y + c.y) / 4, r: knot.r } : knot;
    }),
  );
}

/** One closed ribbon with round ends for each piece. They overlap at the corners, which rounds those too. */
function ribbon(path: Path2D, run: ReadonlyArray<Knot>) {
  const angles = run.map((knot, index) => {
    const [a, b] = [run[index - 1] ?? knot, run[index + 1] ?? knot];
    return Math.atan2(b.y - a.y, b.x - a.x);
  });
  const side = (turn: 1 | -1) => run.map(({ x, y, r }, index) => ({ x: x - turn * Math.sin(angles[index]!) * r, y: y + turn * Math.cos(angles[index]!) * r }));
  const cap = ({ x, y, r }: Knot, from: number) => path.arc(x, y, r, from, from + Math.PI);
  const [left, right] = [side(-1), side(1).reverse()];
  path.moveTo(left[0]!.x, left[0]!.y);
  through(path, left);
  cap(run.at(-1)!, angles.at(-1)! - Math.PI / 2);
  through(path, right);
  cap(run[0]!, angles[0]! + Math.PI / 2);
  path.closePath();
}

/** A stroke to be filled, or with `line` its middle to be drawn along. */
export function penPath(record: PenRecord, line: boolean): Path2D {
  const path = new Path2D();
  if (isDot(record)) {
    path.arc(record.x + record.w / 2, record.y + record.h / 2, record.size * 0.7, 0, 2 * Math.PI);
    return path;
  }
  for (const run of runsOf(knotsOf(record))) {
    if (!line) ribbon(path, run);
    else {
      path.moveTo(run[0]!.x, run[0]!.y);
      through(path, run);
    }
  }
  return path;
}

/** A tap that hardly moved. */
export const isDot = ({ w, h, size }: PenRecord) => Math.hypot(w, h) < Math.max(1, size / 2);
