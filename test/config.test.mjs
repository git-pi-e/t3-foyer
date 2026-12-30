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
const { DEFAULT_CONFIG, FEATURE_IDS, normalizeConfig, PRESETS } = await import("../src/core/config.ts");
const { FEATURE_GROUPS, whyOff } = await import("../src/core/features.ts");
const features = FEATURE_GROUPS.flatMap((group) => group.features);

test("anything can be read as settings", () => {
  for (const value of [null, 7, "x", [], { features: null, home: [], nav: [1], projects: { a: 1 } }]) {
    const config = normalizeConfig(value);
    assert.equal(config.version, 1);
    assert.deepEqual(Object.keys(config.features).sort(), [...FEATURE_IDS].sort());
  }
});

test("settings survive a round trip", () => {
  const changed = {
    ...DEFAULT_CONFIG,
    name: "Ada",
    projects: { a: { category: "fun", tags: ["Live"], link: "", nextStep: "Go", nextStepAt: 3 } },
  };
  assert.deepEqual(normalizeConfig(JSON.parse(JSON.stringify(changed))), changed);
});

test("every category has an id of its own", () => {
  const ids = (...given) => normalizeConfig({ categories: given.map((id) => ({ id, label: "Work" })) }).categories.map(({ id }) => id);
  assert.deepEqual(ids("a", "b"), ["a", "b"]);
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
  assert.deepEqual(columns.flat().sort(), DEFAULT_CONFIG.home.columns.flat().sort());
});

test("one wallpaper from before becomes a choice for each place", () => {
  const read = (wallpaper) => {
    const { home, pages, chats } = normalizeConfig({ wallpaper }).wallpaper;
    return [home, pages, chats];
  };
  assert.deepEqual(read({}), ["auto", "same", "none"]);
  assert.deepEqual(read({ active: "coast", order: ["coast"], show: "home" }), ["coast", "none", "none"]);
  assert.deepEqual(read({ active: "theme", show: "pages" }), ["auto", "same", "none"]);
  assert.deepEqual(read({ active: "custom:1", show: "everywhere" }), ["custom:1", "same", "same"]);
  assert.deepEqual(read({ home: "mist", pages: "none", chats: "harbor", active: "coast", show: "home" }), ["mist", "none", "harbor"]);
});

test("numbers stay inside their limits", () => {
  const { glass, swarm } = normalizeConfig({ glass: { blur: 900, opacity: -4 }, swarm: { count: 2.6 } });
  assert.deepEqual([glass.blur, glass.opacity, swarm.count], [60, 10, 3]);
});

test("every switch is described once and set by every preset", () => {
  assert.deepEqual(features.map(({ id }) => id).sort(), [...FEATURE_IDS].sort());
  for (const preset of PRESETS) {
    assert.deepEqual(Object.keys(preset.features).sort(), [...FEATURE_IDS].sort(), preset.id);
  }
});

test("features name real slots and capabilities", () => {
  const slots = SLOTS.map(({ id }) => id);
  const capabilities = CAPABILITIES.map(({ id }) => id);
  for (const { id, slots: usedSlots, needs } of features) {
    assert.ok(usedSlots.every((slot) => slots.includes(slot)), id);
    assert.ok(needs.every((need) => capabilities.includes(need)), id);
  }
});

test("a lost connection explains which features it takes down", () => {
  const hero = { id: "hero", label: "New thread headline", reason: "gone" };
  const greeting = features.find(({ id }) => id === "greeting");
  const nav = features.find(({ id }) => id === "sidebarNav");
  assert.match(whyOff(greeting, [hero], []), /New thread headline/);
  assert.equal(whyOff(nav, [hero], []), null);
});

test("only the host layer and the slot checks import T3 Code", () => {
  const root = Path.resolve(import.meta.dirname, "../src");
  const offenders = FS.readdirSync(root, { recursive: true })
    .filter((file) => /\.tsx?$/.test(file) && !/^(host\/[^/]+|slots\/checks\/[^/]+)$/.test(file))
    .filter((file) => /from "(~\/|@t3tools\/|@effect\/|@tanstack\/)/.test(FS.readFileSync(Path.join(root, file), "utf8")));
  assert.deepEqual(offenders, []);
});

test("the host layer takes its types from hooks, not from T3's type files", () => {
  // Those files move between releases while the hooks stay, which would switch parts off for nothing.
  const host = Path.resolve(import.meta.dirname, "../src/host");
  const offenders = FS.readdirSync(host)
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => /import (?:type\b|\{[^}]*\btype\b)[^;]*"@t3tools\//.test(FS.readFileSync(Path.join(host, file), "utf8")));
  assert.deepEqual(offenders, []);
});

test("a stub exports everything its capability does, or the build fails without that part", () => {
  const host = Path.resolve(import.meta.dirname, "../src/host");
  const exportsOf = (folder, id) => {
    const file = FS.readdirSync(folder).find((name) => name.replace(/\.tsx?$/, "") === id);
    const text = FS.readFileSync(Path.join(folder, file), "utf8");
    return [...text.matchAll(/^export (?:async )?(?:const|function) (\w+)/gm)].map(([, name]) => name).sort();
  };
  for (const { id } of CAPABILITIES) {
    assert.deepEqual(exportsOf(Path.join(host, "stubs"), id), exportsOf(host, id), id);
  }
});

test("each capability has a stub", () => {
  const host = Path.resolve(import.meta.dirname, "../src/host");
  const names = (folder) =>
    FS.readdirSync(folder).filter((file) => /\.tsx?$/.test(file)).map((file) => file.replace(/\.tsx?$/, ""));
  const capabilities = CAPABILITIES.map(({ id }) => id).sort();
  assert.deepEqual(names(Path.join(host, "stubs")).sort(), capabilities);
  assert.deepEqual(names(host).filter((name) => !/types$/i.test(name)).sort(), capabilities);
});
