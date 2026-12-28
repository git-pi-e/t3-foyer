import assert from "node:assert/strict";
import * as FS from "node:fs";
import * as Path from "node:path";
import { register } from "node:module";
import { test } from "node:test";

import { contrast, mix } from "../src/core/readable.ts";
import { deepen, recipeOf, themed } from "../src/features/fleet/tint.ts";

// The app's imports leave out the file extension, which only its bundler fills in.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      /^\\.{1,2}\\//.test(name) && !/\\.\\w+$/.test(name) ? next(name + ".ts", context) : next(name, context);
  `)}`,
);
const { lookOf } = await import("../src/features/fleet/look.ts");

const board = Path.resolve(import.meta.dirname, "../src/features/fleet/board");
const read = (file) => FS.readFileSync(Path.join(board, file), "utf8");

test("greys and the accent follow the theme", () => {
  assert.equal(themed("background", "#101110"), "var(--fleet-bg)");
  assert.equal(themed("--hot", "#ff8359"), "var(--fleet-hot)");
  assert.match(themed("color", "#6f726e"), /var\(--fleet-fg\) max\([\d.]+%, var\(--fleet-faint\)\)/);
  assert.match(themed("background", "#ffffff14"), /^color-mix\(in srgb, var\(--fleet-fg\) 7\.8%, transparent\)$/);
});

test("a thread's state takes the colour that T3's sidebar gives it", () => {
  assert.equal(themed("--state", "#ff9974"), "var(--fleet-work)");
  assert.equal(themed("--state", "#f4ce79"), "var(--fleet-wait)");
  assert.equal(themed("--news", "#6fd39c"), "var(--fleet-good)");
  assert.equal(themed("--news", "#ff8284"), "var(--fleet-bad)");
  assert.equal(themed("background", "#6fd39c33"), "color-mix(in srgb, var(--fleet-good) 20%, transparent)");
  assert.match(read("fleet.css"), /\[data-state="Approval"\], \[data-state="Input"\]\) \{\s*--state: var\(--fleet-wait\)/);
  assert.equal(themed("color", "#0f1a14"), "var(--fleet-bg)", "Text on a badge takes the canvas colour");
});

test("text reads on the canvas and on cards in any theme", () => {
  let seed = 11;
  const channel = () => {
    seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return Math.floor((seed / 4_294_967_296) * 256);
  };
  const color = () => [channel(), channel(), channel()];
  for (let round = 0; round < 400; round += 1) {
    const light = round % 2 === 0;
    const names = ["page", "text", "card", "hot", "onHot", "work", "wait", "bad", "good"];
    const sample = Object.fromEntries(names.map((name) => [name, color()]));
    const { colors, amounts } = lookOf(sample, light);
    const card = mix(colors.bg, colors.raised, Math.min(1, 0.087 * amounts.lift));
    const texts = {
      text: colors.fg,
      "grey text": mix(colors.bg, colors.fg, amounts.faint),
      accent: colors.hot,
      working: colors.work,
      waiting: colors.wait,
      failed: colors.bad,
      done: colors.good,
      "a project's purple": mix(light ? deepen([192, 163, 255]) : [192, 163, 255], colors.fg, amounts.settle),
    };
    for (const [name, value] of Object.entries(texts)) {
      for (const [place, under] of Object.entries({ canvas: colors.bg, card })) {
        const ratio = contrast(value, under);
        assert.ok(ratio >= 4.5, `${name} on the ${place} is ${ratio.toFixed(2)} in ${JSON.stringify(sample)}`);
      }
    }
  }
});

test("the copied stylesheet names no grey of its own", () => {
  const css = read("fleet.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [color] of css.matchAll(/#[0-9a-f]{3,8}\b(?=[^{}]*[;}])/gi)) {
    assert.equal(recipeOf(color, "bg"), null, `${color} is not on the theme`);
  }
});

test("Fleet's own updater and its download script are not in the copy", () => {
  for (const file of FS.readdirSync(board).filter((name) => /\.(js|css)$/.test(name))) {
    assert.doesNotMatch(read(file), /install\.sh|curl |releases\/latest|runUpdate/, file);
  }
});

test("the copy keeps its licences", () => {
  assert.match(read("LICENSE"), /MIT License[\s\S]*Levi B/);
  assert.match(read("fonts/OFL.txt"), /Shantell Sans/);
  assert.match(read("rough.js"), /Preet Shihn/);
  assert.match(read("freehand.js"), /Stephen Ruiz/);
});
