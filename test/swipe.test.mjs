// Plays wheel events through the swipe, shaped like those of a Mac trackpad: the fingers, then a run-out that only gets slower.
import assert from "node:assert/strict";
import { test } from "node:test";

import { IDLE, QUIET, swipe } from "../src/core/swipe.ts";

/** One push: the speeds while the fingers move, then the run-out, one event for each frame. */
function push(peak, { rampUp = 6, runOut = 0.93, sign = 1 } = {}) {
  const fingers = Array.from({ length: rampUp }, (_, index) => Math.max(1, Math.round((peak * (index + 1)) / rampUp)));
  const after = [];
  for (let speed = peak * runOut; speed >= 1; speed *= runOut) after.push(Math.round(speed));
  return [...fingers, ...after].map((dx) => ({ dx: dx * sign, dy: 0, gap: 16 }));
}

/**
 * Plays events as the sidebar does, and returns the steps with the offsets the list was shown at.
 * `drawFor` is how long the page is busy after a step. Events of that time are marked `late`: they waited, and no silence was measured.
 */
function play(events, { canGo = () => true, drawFor = 0, restFor = 250 } = {}) {
  let state = IDLE;
  let at = 1_000;
  let stepAt = Number.NEGATIVE_INFINITY;
  const steps = [];
  const shown = [];
  const moves = [];
  for (const { dx, dy = 0, gap = 16, held = false, late = false } of events) {
    at += gap;
    const busy = at - stepAt < Math.max(drawFor, restFor);
    // The timer for silence only runs out on a page that is free and has drawn its step.
    if (gap > QUIET && !late && !(at - gap - stepAt < drawFor)) state = IDLE;
    const result = swipe(state, { dx, dy, at, held, busy }, { canGo, scrollsItself: () => false });
    state = result.state;
    moves.push(result.move.kind);
    if (result.move.kind === "step") {
      steps.push(result.move.direction);
      stepAt = at;
    }
    if (result.move.kind === "follow") shown.push(result.move.shown);
  }
  return { steps, shown, moves };
}

const sum = (events) => events.reduce((total, { dx }) => total + dx, 0);

test("one push is one step, however hard, and however it speeds up", () => {
  for (const peak of [12, 30, 60, 120, 240]) {
    for (const rampUp of [2, 6, 14, 30]) {
      assert.deepEqual(play(push(peak, { rampUp })).steps, [1], `peak ${peak}, ramp ${rampUp}`);
    }
  }
  // A slow start that crosses the line, and then ten times the speed. This used to count as a second push.
  const slowThenFast = [3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 20, 35, 55, 80, 110, 130].map((dx) => ({ dx }));
  assert.deepEqual(play([...slowThenFast, ...push(130, { rampUp: 1 }).slice(1)]).steps, [1]);
});

test("events that waited for a busy page and arrive as one large one are no new push", () => {
  for (const peak of [45, 90, 200]) {
    const events = push(peak);
    for (const [from, frames] of [[3, 6], [4, 10], [6, 14], [10, 20]]) {
      // Many frames of the push in one event, as the browser hands them over once the next list is drawn.
      const merged = { dx: sum(events.slice(from, from + frames)), gap: frames * 16, late: true };
      const late = [...events.slice(0, from), merged, ...events.slice(from + frames)];
      for (const drawFor of [0, 60, 200]) assert.deepEqual(play(late, { drawFor }).steps, [1], `peak ${peak}, ${frames} frames from ${from}, drawn in ${drawFor}`);
      // Two such events, one after the other.
      const twice = [...events.slice(0, from), { ...merged, dx: Math.ceil(merged.dx / 2), gap: frames * 8 }, { ...merged, dx: Math.floor(merged.dx / 2), gap: frames * 8 }, ...events.slice(from + frames)];
      assert.deepEqual(play(twice, { drawFor: 120 }).steps, [1], `peak ${peak}, twice`);
    }
  }
});

test("events that come unevenly are no new push", () => {
  // One comes late and the next ones close behind it, as on a page that has other work. The fingers did nothing new.
  for (const peak of [45, 80, 110, 200]) {
    for (const every of [3, 5, 7]) {
      const uneven = push(peak).map((event, index) => ({ ...event, gap: index % every === 0 ? 34 : index % every === 1 ? 4 : index % every === 2 ? 10 : 16 }));
      assert.deepEqual(play(uneven).steps, [1], `peak ${peak}, every ${every}`);
    }
  }
});

test("a second push steps again, also while the first still runs out, and the other way goes back", () => {
  const first = push(80);
  // The fingers come down again after a third of a second. That stops the run-out, and the next push starts from nothing.
  const again = [...first.slice(0, 22), ...push(80).map((event, index) => (index === 0 ? { ...event, gap: 60 } : event))];
  assert.deepEqual(play(again).steps, [1, 1]);
  const back = [...first.slice(0, 22), ...push(80, { sign: -1 }).map((event, index) => (index === 0 ? { ...event, gap: 60 } : event))];
  assert.deepEqual(play(back).steps, [1, -1]);
  // After a pause it is a new gesture anyway.
  assert.deepEqual(play([...first, { dx: 1, gap: 400 }, ...push(40)]).steps, [1, 1]);
  // Three pushes in a row, each as soon as a hand can.
  const quick = () => push(100, { rampUp: 4 }).slice(0, 16).map((event, index) => (index === 0 ? { ...event, gap: 50 } : event));
  assert.deepEqual(play([...quick(), ...quick(), ...quick()]).steps, [1, 1, 1]);
});

test("a short pull follows the fingers and makes no step, and an end only gives way a little", () => {
  const short = play([4, 8, 12, 10, 6, 3].map((dx) => ({ dx })));
  assert.deepEqual(short.steps, []);
  // The list is where the fingers are.
  assert.deepEqual(short.shown, [12, 24, 34, 40, 43]);
  const atEnd = play(push(200), { canGo: () => false });
  assert.deepEqual(atEnd.steps, []);
  assert.ok(Math.max(...atEnd.shown.map(Math.abs)) <= 12);
});

test("a scroll up or down is left to the browser, also when it drifts sideways or starts the wrong way", () => {
  const scroll = play([{ dx: 2 }, ...Array.from({ length: 30 }, () => ({ dx: 9, dy: 40 }))]);
  assert.deepEqual(scroll.steps, []);
  assert.ok(scroll.moves.slice(1).every((kind) => kind === "none"));
  // With Shift or Control it is the browser's own sideways scroll or zoom.
  assert.deepEqual(play(push(90).map((event) => ({ ...event, held: true }))).steps, []);
  // After a step and its rest, up and down scrolls again.
  const after = play([...push(90).slice(0, 24), ...Array.from({ length: 5 }, () => ({ dx: 1, dy: 30 }))]);
  assert.deepEqual(after.moves.slice(-4), ["none", "none", "none", "none"]);
});
