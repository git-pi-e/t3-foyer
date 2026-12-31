import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

// The app's imports leave out the file extension, which only its bundler fills in.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      /^\\.{1,2}\\//.test(name) && !/\\.\\w+$/.test(name) ? next(name + ".ts", context) : next(name, context);
  `)}`,
);
const ink = "../src/features/fleet/canvas/ink";
const { boxCorners, isOn, outlineOf, reboxed, stepped, touches } = await import(`${ink}/shapes.ts`);
const { labelPlace, lengthOf, routeOf, trimmed } = await import(`${ink}/routes.ts`);
const { readRecord, UNSAVED_KEY } = await import(`${ink}/records.ts`);
const { broken } = await import(`${ink}/letters.ts`);
const { createSaving } = await import(`${ink}/saving.ts`);
const { pulled } = await import(`${ink}/selection.ts`);

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} is not ${b}`);
const at = (a, b) => (near(a.x, b.x), near(a.y, b.y));
const shape = (fields) => readRecord({ id: "a", kind: "rect", order: 1, x: 0, y: 0, w: 100, h: 60, ...fields });
const line = (fields) => readRecord({ id: "l", kind: "arrow", order: 2, a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, ...fields });
const targets = { left: boxCorners({ x: -50, y: -50, w: 100, h: 100 }), right: boxCorners({ x: 250, y: -50, w: 100, h: 100 }) };
const outline = (id) => targets[id] ?? null;

test("an empty shape is only its line, and a filled one is all of it", () => {
  const [empty, full] = [shape({}), shape({ fill: "solid" })];
  assert.equal(isOn(empty, outlineOf(empty), { x: 50, y: 30 }, 6), false);
  assert.equal(isOn(empty, outlineOf(empty), { x: 50, y: 5 }, 6), true);
  assert.equal(isOn(full, outlineOf(full), { x: 50, y: 30 }, 6), true);
});

test("a selection box takes what it touches and not what only its box overlaps", () => {
  const round = shape({ kind: "ellipse", w: 200, h: 200 });
  assert.equal(touches(round, outlineOf(round), { x: -5, y: -5, w: 25, h: 25 }), false);
  assert.equal(touches(round, outlineOf(round), { x: -5, y: 90, w: 25, h: 25 }), true);
  // Inside of it, an empty shape stays alone and a filled one does not.
  const inside = { x: 90, y: 90, w: 10, h: 10 };
  assert.equal(touches(round, outlineOf(round), inside), false);
  assert.equal(touches({ ...round, fill: "solid" }, outlineOf(round), inside), true);
});

test("a turned shape keeps the corner that was not dragged", () => {
  const turned = shape({ angle: Math.PI / 5 });
  const wider = reboxed(turned, { x: 0, y: 0, w: 180, h: 90 });
  at(outlineOf(turned)[0], outlineOf(wider)[0]);
});

test("an attached arrow stops short of the edge and points at the middle", () => {
  const route = routeOf(line({ start: "left", end: "right" }), outline);
  at(route[0], { x: 56, y: 0 });
  at(route.at(-1), { x: 244, y: 0 });
  // Without its card it stays where it last ended.
  at(routeOf(line({ end: "gone" }), outline).at(-1), { x: 300, y: 0 });
  // With a bend it aims at the bend.
  at(routeOf(line({ end: "right", bends: [{ x: 300, y: 200 }] }), outline).at(-1), { x: 300, y: 56 });
});

test("an elbow has only level and upright pieces between its round corners", () => {
  const route = routeOf(line({ route: "elbow", b: { x: 300, y: 100 } }), outline);
  at(route[1], { x: 132, y: 0 });
  at(route.at(-2), { x: 168, y: 100 });
  assert.deepEqual(routeOf(line({ route: "elbow" }), outline).at(-1), { x: 300, y: 0 });
  // The way out goes by the middles, also when the way between the edges is steeper than it is wide.
  const low = (id) => (id === "low" ? boxCorners({ x: 100, y: 90, w: 100, h: 100 }) : outline(id));
  const attached = routeOf(line({ route: "elbow", start: "left", end: "low" }), low);
  at(attached[0], { x: 56, y: 0 });
  near(attached[1].y, 0);
});

test("a curve goes through its bends, and a line can be cut at both ends", () => {
  const bend = { x: 150, y: 80 };
  const route = routeOf(line({ route: "round", bends: [bend] }), outline);
  assert.ok(route.some(({ x, y }) => Math.hypot(x - bend.x, y - bend.y) < 0.01));
  const cut = trimmed(route, 20, 30);
  near(lengthOf(cut), lengthOf(route) - 50);
  at(labelPlace(line({}).bends.concat([{ x: 0, y: 0 }, { x: 300, y: 0 }])), { x: 150, y: 0 });
});

test("a line held to steps of 15 degrees keeps its length", () => {
  const end = stepped({ x: 0, y: 0 }, { x: 100, y: 4 });
  near(end.y, 0);
  near(end.x, Math.hypot(100, 4));
});

test("a drawing without width grows evenly, and its other side stays", () => {
  const upright = { x: 5, y: 10, w: 0, h: 100 };
  const box = pulled(upright, { side: { x: 1, y: -1 }, at: { x: 40, y: -90 }, fromMiddle: false, keepsShape: true, least: 8 });
  assert.deepEqual(box, { x: 5, y: -90, w: 0, h: 200 });
});

test("a word of thousands of letters breaks after a few looks at each line, and never inside a letter", () => {
  let looks = 0;
  const fits = (text) => {
    looks += 1;
    return [...text].length <= 80;
  };
  const lines = broken(`short ${"🎉".repeat(8_000)}`, fits);
  assert.deepEqual([lines.length, lines[0], lines[1]], [101, "short", "🎉".repeat(80)]);
  assert.ok(looks < 101 * 16, `${looks} looks`);
});

test("drawings that the last visit could not store survive a visit without the database", async (context) => {
  // It tries again for as long as it runs.
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const stored = new Map([[UNSAVED_KEY, '[["old",{"id":"old"}]]']]);
  const storage = { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value) };
  const database = { open: () => assert.fail("no database") };
  for (const [name, value] of Object.entries({ localStorage: storage, indexedDB: database })) Object.defineProperty(globalThis, name, { value, configurable: true });
  const saving = createSaving({ onLoad: () => assert.fail("It loaded"), onTrouble: () => {}, onSaved: () => {}, onUnread: () => {} });
  saving.load();
  saving.save(new Map([["new", { id: "new", kind: "rect" }]]));
  saving.leave();
  assert.deepEqual(JSON.parse(stored.get(UNSAVED_KEY)).map(([id]) => id), ["old", "new"]);
  await new Promise(setImmediate);
});
