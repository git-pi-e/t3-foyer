import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";

import { contrast, mix } from "../src/core/readable.ts";

// The app's imports leave out the file extension, which only its bundler fills in.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      /^\\.{1,2}\\//.test(name) && !/\\.\\w+$/.test(name) ? next(name + ".ts", context) : next(name, context);
  `)}`,
);
const { lookOf } = await import("../src/features/fleet/look.ts");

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
    const card = mix(colors.bg, colors.raised, Math.min(1, 0.088 * amounts.lift));
    const reads = (name, value, places) => {
      for (const [place, under] of Object.entries(places)) {
        const ratio = contrast(value, under);
        assert.ok(ratio >= 4.5, `${name} on ${place} is ${ratio.toFixed(2)} in ${JSON.stringify(sample)}`);
      }
    };
    const everywhere = { "the canvas": colors.bg, "a card": card };
    reads("accent", colors.hot, everywhere);
    for (const name of ["work", "wait", "bad", "good", "violet", "amber"]) {
      reads(name, colors[name], { ...everywhere, "a wash of itself": mix(card, colors[name], 0.2) });
    }
    // The light of a card with news lies behind its text.
    const lit = Object.fromEntries(["work", "wait", "bad", "good"].map((name) => [`the light of ${name}`, mix(card, colors[name], 0.18)]));
    reads("text", colors.fg, { ...everywhere, ...lit });
    reads("grey text", mix(colors.bg, colors.fg, amounts.faint), { ...everywhere, ...lit });
  }
});
