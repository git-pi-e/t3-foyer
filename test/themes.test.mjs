import assert from "node:assert/strict";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";

import { installThemes, removeThemes, THEMES } from "../engine/themes.mjs";
import { contrast } from "../src/core/readable.ts";

const rgb = (hex) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));

// Text that T3 itself draws, and what it draws it on. Foyer's guard never sees these.
const PAIRS = [
  ["text", "canvas"],
  ["text", "surface"],
  ["text", "surfaceOverlay"],
  ["textMuted", "canvas"],
  ["textMuted", "surfaceOverlay"],
  ["mutedForeground", "muted"],
  ["placeholder", "surface"],
  ["accentForeground", "accent"],
  ["accent", "canvas"],
  ["secondaryForeground", "secondary"],
  ["toolbarControlForeground", "toolbarControlHover"],
  ["errorForeground", "errorSurface"],
  ["warningForeground", "warningSurface"],
  ["updateForeground", "updateSurface"],
  ["messageForeground", "messageSurface"],
  ["codeForeground", "codeBackground"],
  ["searchMatchForeground", "searchMatchBackground"],
  ["sidebarForeground", "sidebar"],
  ["sidebarMutedForeground", "sidebar"],
  ["sidebarMutedForeground", "sidebarRowSelected"],
  ["terminalForeground", "terminalBackground"],
  ["terminalForeground", "terminalSelection"],
];

const appearances = THEMES.flatMap(({ file, palettes }) => [
  [`${file.name} light`, file.colors, palettes.light],
  [`${file.name} dark`, file.variants.dark, palettes.dark],
]);

test("every Foyer theme is readable in T3's own interface, in both appearances", () => {
  for (const [name, colors, palette] of appearances) {
    for (const [text, surface] of PAIRS) {
      const ratio = contrast(rgb(colors[text]), rgb(colors[surface]));
      assert.ok(ratio >= 4.5, `${name}: ${text} on ${surface} is ${ratio.toFixed(2)}`);
    }
    for (const [index, glow] of palette.glow.entries()) {
      for (const text of ["sidebarForeground", "sidebarMutedForeground"]) {
        const ratio = contrast(rgb(colors[text]), rgb(glow));
        assert.ok(ratio >= 4.5, `${name}: ${text} on glow ${index + 1} is ${ratio.toFixed(2)}`);
      }
    }
  }
});

test("both appearances set the same colour roles, all of them as plain hex", () => {
  const [, first] = appearances[0];
  for (const [name, colors] of appearances) {
    assert.deepEqual(Object.keys(colors).sort(), Object.keys(first).sort(), name);
    for (const [role, color] of Object.entries(colors)) assert.match(color, /^#[0-9a-f]{6}$/, `${name} ${role}`);
  }
});

test("installing keeps other people's files and removing takes only Foyer's", () => {
  const folder = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-themes-"));
  const mine = Path.join(folder, "moonlight.json");
  const clash = Path.join(folder, "foyer-orbit.json");
  FS.writeFileSync(mine, '{"name":"Moonlight"}');
  FS.writeFileSync(clash, '{"name":"My own Orbit"}');
  const installed = installThemes(folder);
  assert.equal(installed.filter((theme) => theme.installed).length, THEMES.length - 1);
  assert.equal(FS.readFileSync(clash, "utf8"), '{"name":"My own Orbit"}');
  assert.ok(FS.readdirSync(folder).every((name) => name.endsWith(".json")));
  assert.equal(removeThemes(folder).length, THEMES.length - 1);
  assert.deepEqual(FS.readdirSync(folder).sort(), ["foyer-orbit.json", "moonlight.json"]);
  FS.rmSync(folder, { recursive: true });
});
