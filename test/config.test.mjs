import assert from "node:assert/strict";
import * as FS from "node:fs";
import * as Path from "node:path";
import { register } from "node:module";
import { test } from "node:test";

import { CAPABILITIES, SLOTS } from "../engine/contract.mjs";

// The settings module imports React only for its hook, which these tests never call.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      name === "react" ? { url: "data:text/javascript,export const useSyncExternalStore = () => {}", shortCircuit: true } : next(name, context);
  `)}`,
);
const { defaultConfig, FEATURE_IDS, normalizeConfig, PRESETS } = await import("../src/core/config.ts");
const { FEATURE_GROUPS, whyOff } = await import("../src/core/features.ts");
const features = FEATURE_GROUPS.flatMap((group) => group.features);
const defaults = defaultConfig();

test("damaged settings take the defaults, and numbers stay inside their limits", () => {
  for (const value of [null, 7, "x", [], { features: null, home: [], nav: 1, projects: { a: 1 }, glass: { blur: "9" } }]) {
    assert.deepEqual(normalizeConfig(value), defaults);
  }
  const { glass, swarm } = normalizeConfig({ glass: { blur: 900, opacity: -4 }, swarm: { count: 2.6 } });
  assert.deepEqual([glass.blur, glass.opacity, swarm.count], [60, 10, 3]);
});

test("settings survive a round trip", () => {
  const changed = {
    ...defaults,
    name: "Ada",
    projects: { a: { category: "fun", tags: ["Live"], link: "", nextStep: "Go", nextStepAt: 3 } },
  };
  assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(changed))), changed);
});

test("every category has an id of its own", () => {
  const ids = (...given) => normalizeConfig({ categories: given.map((id) => ({ id, label: "Work" })) }).categories.map(({ id }) => id);
  assert.deepEqual(ids("a", "a", "", undefined), ["a", "category-1", "category-2", "category-3"]);
  assert.equal(new Set(ids("category-1", "category-1", "category-0", "x", "x", "category-4")).size, 6);
});

test("a sidebar saved before Fleet existed gets it once, and removing it lasts", () => {
  const item = (target, more) => ({ id: target, label: target, icon: "circle", target, value: "", more });
  const old = { features: { greeting: true }, nav: [item("home", false), item("usage", true)] };
  const upgraded = normalizeConfig(old);
  assert.deepEqual(upgraded.nav.map(({ target }) => target), ["home", "fleet", "usage"]);
  assert.equal(upgraded.features.fleet, true);
  const removed = { ...upgraded, nav: upgraded.nav.filter(({ target }) => target !== "fleet") };
  assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(removed))).nav, removed.nav);
});

test("a switch that came later starts the way the saved starting point has it", () => {
  const saved = (id, change = {}) => {
    const { headerActivity: _later, ...rest } = PRESETS.find((preset) => preset.id === id).features;
    return normalizeConfig({ features: { ...rest, ...change } }).features.headerActivity;
  };
  assert.deepEqual(["foyer", "calm", "stock"].map((id) => saved(id)), [true, false, false]);
  assert.equal(saved("foyer", { greeting: false }), true, "A set of switches of one's own takes the default");
  assert.equal(normalizeConfig({ features: { greeting: false } }).features.dashboard, true);
});

test("a saved layout keeps every card exactly once", () => {
  const { columns } = normalizeConfig({ home: { columns: [["bars", "bars", "gone"], ["inbox"]] } }).home;
  assert.equal(columns.length, 3);
  assert.deepEqual(columns.flat().sort(), defaults.home.columns.flat().sort());
});

test("one wallpaper from before becomes a choice for each place", () => {
  const read = (wallpaper) => {
    const { home, pages, chats } = normalizeConfig({ wallpaper }).wallpaper;
    return [home, pages, chats];
  };
  assert.deepEqual(read({ active: "coast", order: ["coast"], show: "home" }), ["coast", "none", "none"]);
  assert.deepEqual(read({ active: "theme", show: "pages" }), ["auto", "same", "none"]);
  assert.deepEqual(read({ active: "custom:1", show: "everywhere" }), ["custom:1", "same", "same"]);
  assert.deepEqual(read({ home: "mist", pages: "none", chats: "harbor", active: "coast", show: "home" }), ["mist", "none", "harbor"]);
});

test("every switch is in the settings once, and names parts of T3 that are checked", () => {
  assert.deepEqual(features.map(({ id }) => id).sort(), [...FEATURE_IDS].sort());
  const [slots, capabilities] = [SLOTS, CAPABILITIES].map((parts) => parts.map(({ id }) => id));
  for (const { id, slots: used, needs } of features) {
    assert.deepEqual([...used.filter((slot) => !slots.includes(slot)), ...needs.filter((need) => !capabilities.includes(need))], [], id);
  }
});

test("a lost connection explains which features it takes down", () => {
  const hero = { id: "hero", label: "New thread headline", reason: "gone" };
  const [greeting, nav] = ["greeting", "sidebarNav"].map((wanted) => features.find(({ id }) => id === wanted));
  assert.match(whyOff(greeting, [hero], []), /New thread headline/);
  assert.equal(whyOff(nav, [hero], []), null);
});

const src = Path.resolve(import.meta.dirname, "../src");

test("only the host layer and the slot checks import T3 Code, so a release that changes it switches off one part", () => {
  const importing = (files, pattern) => files.filter((file) => pattern.test(FS.readFileSync(Path.join(src, file), "utf8")));
  const code = FS.readdirSync(src, { recursive: true }).map((file) => file.replaceAll("\\", "/")).filter((file) => /\.tsx?$/.test(file));
  assert.deepEqual(importing(code.filter((file) => !/^(host|slots\/checks)\/[^/]+$/.test(file)), /from "(~\/|@t3tools\/|@effect\/|@tanstack\/)/), []);
  // T3's type files move between releases while its hooks stay, so types come from the hooks.
  assert.deepEqual(importing(code.filter((file) => /^host\/[^/]+$/.test(file)), /import (?:type\b|\{[^}]*\btype\b)[^;]*"@t3tools\//), []);
});

test("every file of the host layer is checked, and has a stub with the same exports to take its place", () => {
  const exportsIn = (folder) =>
    Object.fromEntries(
      FS.readdirSync(Path.join(src, folder))
        .filter((file) => /\.tsx?$/.test(file) && !/types\.ts$/i.test(file))
        .map((file) => {
          const text = FS.readFileSync(Path.join(src, folder, file), "utf8");
          return [file.replace(/\.tsx?$/, ""), [...text.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(([, name]) => name).sort()];
        }),
    );
  const host = exportsIn("host");
  assert.deepEqual(Object.keys(host).sort(), CAPABILITIES.map(({ id }) => id).sort());
  assert.deepEqual(exportsIn("host/stubs"), host);
});
