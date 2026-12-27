import assert from "node:assert/strict";
import * as FS from "node:fs";
import { test } from "node:test";

import { BLACK, contrast, limit, mix, readable, safeTheme, WHITE } from "../src/core/readable.ts";

const css = FS.readFileSync(new URL("../src/foyer.css", import.meta.url), "utf8");

// A fixed sequence, so a failure can be repeated.
function random(seed) {
  let state = seed;
  return () => {
    state = (state * 1_664_525 + 1_013_904_223) % 4_294_967_296;
    return state / 4_294_967_296;
  };
}

const NAMES = [
  "background",
  "foreground",
  "muted",
  "card",
  "composer",
  "composerOnPage",
  "popover",
  "popoverForeground",
  "primary",
  "primaryForeground",
  "good",
  "warn",
  "bad",
  "glow1",
  "glow2",
  "glow3",
  "glow4",
  "glow5",
  "ribbon1",
  "ribbon2",
  "ribbon3",
  "goodWord",
  "warnWord",
  "badWord",
  "infoWord",
  "sidebar",
  "sidebarForeground",
  "sidebarMuted",
  "sidebarHover",
  "toolbarControl",
  "toolbarControlHover",
  "toolbarControlForeground",
];

/** Every text on every surface that Foyer can put behind it. */
function* pairs(theme, { colors, shares }) {
  const hues = [theme.good, theme.primary, theme.warn, theme.bad];
  const names = ["good", "ask", "warn", "bad"];
  const pictures = [WHITE, BLACK];
  const { card, popover, sidebar, composer, background } = theme;

  const cards = [
    card,
    mix(card, colors.fg, shares.soft),
    ...pictures.map((picture) => mix(card, picture, 1 - shares.solid)),
  ];
  for (const surface of cards) for (const name of ["fg", "muted", "good"]) yield [name, surface];
  yield ["fg", mix(card, colors.fg, shares.hover)];
  for (const [index, hue] of hues.entries()) yield [`tag-${names[index]}`, mix(card, hue, shares.tint)];

  for (const picture of [background, ...pictures.map((color) => mix(background, color, 1 - shares.scrim))]) {
    yield ["page-fg", picture];
    yield ["page-muted", picture];
  }

  // Each surface also counts without its effect, because every effect can be switched off.
  for (const glow of [sidebar, theme.glow1, theme.glow2, theme.glow3, theme.glow4, theme.glow5]) {
    const wash = mix(sidebar, glow, shares.glow);
    for (const name of ["fg", "muted", "accent", "good", "warn", "bad", "info"]) yield [`side-${name}`, wash];
    for (const name of ["side-fg", "side-muted"]) {
      yield [name, mix(wash, colors["side-fg"], shares["side-soft"])];
      for (const ribbon of [theme.ribbon1, theme.ribbon2, theme.ribbon3]) {
        yield [name, mix(wash, ribbon, shares["side-current"])];
      }
    }
  }
  for (const name of ["side-fg", "side-muted"]) yield [name, colors["side-hover"]];

  for (const name of ["pop-fg", "pop-muted"]) {
    yield [name, popover];
    yield [name, mix(popover, colors["pop-fg"], shares["pop-soft"])];
    yield [name, mix(popover, theme.primary, shares["pop-chosen"])];
  }
  yield ["pop-fg", mix(popover, colors["pop-fg"], shares["pop-hover"])];
  for (const hue of hues) yield ["pop-fg", mix(popover, hue, shares["pop-tint"])];

  for (const hue of [composer, ...hues]) {
    const accent = mix(composer, hue, 0.13 * shares["accent-fade"]);
    yield ["composer-fg", accent];
    yield ["composer-muted", accent];
    yield ["composer-fg", mix(accent, colors["composer-fg"], shares.track)];
  }
  for (const hue of [theme.composerOnPage, ...hues]) {
    const accent = mix(theme.composerOnPage, hue, 0.13 * shares["accent-fade"]);
    yield ["mode-fg", accent];
    yield ["mode-fg", mix(accent, colors["mode-fg"], shares["mode-track"])];
  }
  for (const name of ["composer-fg", "composer-muted"]) {
    for (const picture of pictures) {
      const glass = mix(composer, picture, 1 - shares["composer-solid"]);
      yield [name, glass];
      if (name === "composer-fg") yield [name, mix(glass, colors["composer-fg"], shares.track)];
    }
  }

  yield ["on-primary", theme.primary];
  yield ["selected-fg", colors.selected];
  yield ["head-fg", theme.toolbarControl];
  yield ["head-fg", colors["head-hover"]];
  yield ["head-fg", mix(theme.toolbarControl, colors["head-fg"], shares["head-count"])];
}

test("a colour that already reads stays exactly as the theme set it", () => {
  const color = [20, 30, 60];
  assert.equal(readable(color, [WHITE]), color);
});

test("any pair of colours can be made readable", () => {
  const next = random(7);
  const color = () => [next() * 255, next() * 255, next() * 255];
  for (let round = 0; round < 5_000; round += 1) {
    const background = color();
    assert.ok(contrast(readable(color(), [background]), background) >= 4.5);
  }
});

test("a tint shrinks until the text on it reads", () => {
  assert.equal(limit([BLACK], WHITE, [BLACK], 0.1), 0.1);
  const share = limit([BLACK], WHITE, [BLACK], 0.9);
  assert.ok(share > 0 && share < 0.9);
  assert.ok(contrast(BLACK, mix(WHITE, BLACK, share)) >= 4.5);
});

test("every text reads on every surface in thousands of random themes", () => {
  const next = random(42);
  let checked = 0;
  for (let round = 0; round < 6_000; round += 1) {
    // Even rounds use any colours, and odd rounds use the near-greys that real themes are made of.
    const near = next() * 255;
    const value = () => (round % 2 === 0 ? next() * 255 : Math.min(255, Math.max(0, near + (next() - 0.5) * 90)));
    const theme = Object.fromEntries(NAMES.map((name) => [name, [value(), value(), value()]]));
    for (const art of [false, true]) {
      const safe = safeTheme(theme, art);
      for (const [name, surface] of pairs(theme, safe)) {
        const ratio = contrast(safe.colors[name], surface);
        assert.ok(ratio >= 4.499, `${name} reads at ${ratio.toFixed(2)} in round ${round}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked > 500_000);
});

test("the stylesheet uses every value the guard publishes, and no other", () => {
  const theme = Object.fromEntries(NAMES.map((name) => [name, WHITE]));
  const { colors, shares } = safeTheme(theme, false);
  const published = [
    ...Object.keys(colors).map((name) => `--fy-safe-${name}`),
    ...Object.keys(shares).map((name) => `--fy-share-${name}`),
  ];
  const used = new Set([...css.matchAll(/var\((--fy-(?:safe|share)-[a-z-]+)/g)].map((match) => match[1]));
  assert.deepEqual([...used].sort(), published.sort());
});

test("mixing follows the share", () => {
  assert.deepEqual(mix([0, 0, 0], [100, 200, 50], 0.5), [50, 100, 25]);
});
