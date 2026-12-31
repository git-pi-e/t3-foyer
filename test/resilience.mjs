// Builds Foyer for a copy of T3 Code that changed the way a later release might, and then uses the result.
// Most of the changes are in one copy, so that a few builds and one lab are enough. It takes a few minutes.
// node test/resilience.mjs
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { after, test } from "node:test";

import { CAPABILITIES } from "../engine/contract.mjs";
import { moduleFile } from "../engine/plugin.mjs";

const root = Path.resolve(import.meta.dirname, "..");
const work = FS.realpathSync(FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-resilience-")));
const t3 = Path.join(work, "t3code");
const web = Path.join(t3, "apps/web/src");
const target = Path.join(work, "build");
const labHome = Path.join(work, "lab");
Object.assign(process.env, { LAB_HOME: labHome, LAB_PORT: "4350", LAB_ORIGIN: "http://127.0.0.1:4350" });
// The lab reads its address as it loads.
const { openLab } = await import("./lab/browser.mjs");

let lab;
after(async () => {
  if (lab?.exitCode === null) {
    const ended = new Promise((resolve) => lab.on("exit", resolve));
    lab.kill();
    await ended;
  }
  FS.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
});

function edit(file, change) {
  const path = Path.join(web, file);
  const before = FS.readFileSync(path, "utf8");
  const changed = change(before);
  assert.notEqual(changed, before, `The edit to ${file} did nothing`);
  FS.writeFileSync(path, changed);
}

function renameEverywhere(from, to) {
  // Import paths keep the old file name, so a file that only has it in one stays as it is.
  const files = CP.execFileSync("git", ["grep", "-lP", `(?<![\\w.]/)\\b${from}\\b`, "--", "apps/web/src"], { cwd: t3, encoding: "utf8" });
  for (const file of files.trim().split("\n")) {
    edit(Path.relative("apps/web/src", file), (code) => code.replaceAll(new RegExp(`(?<![\\w.]/)\\b${from}\\b`, "g"), to));
  }
}

function build(foyer = root) {
  const env = { ...process.env, FOYER_UPSTREAM: t3, FOYER_STATE: Path.join(work, "state"), FOYER_TARGET: target };
  const { status, stdout, stderr } = CP.spawnSync(process.execPath, [Path.join(foyer, "bin/build.mjs")], { env, encoding: "utf8" });
  return { status, out: stdout + stderr };
}
const published = () => FS.readFileSync(Path.join(target, ".foyer-build.json"), "utf8");

/** T3's own work: a message typed in a new thread reaches the agent. */
async function sendMessage(page, text) {
  await page.locator('a[aria-label="T3 Code home"]').first().click();
  await page.waitForURL((url) => url.pathname.startsWith("/draft"));
  await page.locator("[data-chat-composer-form] [contenteditable=true]").first().click();
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  const log = Path.join(labHome, "prompts.log");
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (FS.existsSync(log) && FS.readFileSync(log, "utf8").includes(text)) return;
    await page.waitForTimeout(250);
  }
  assert.fail("The agent never received the message");
}

test("a release switches off what it changed, and nothing else", () => {
  CP.execFileSync("git", ["-c", "advice.detachedHead=false", "clone", "--quiet", "--no-hardlinks", Path.join(root, ".upstream/t3code"), t3]);
  // Two components get other names. The settings live beside the first one.
  renameEverywhere("AppSidebarLayout", "WindowLayout");
  renameEverywhere("DraftHeroHeadline", "NewThreadHeadline");
  // One moves to another file.
  FS.renameSync(Path.join(web, "components/chat/ChatHeader.tsx"), Path.join(web, "components/chat/ThreadHeader.tsx"));
  edit("components/ChatView.tsx", (code) => code.replaceAll("chat/ChatHeader", "chat/ThreadHeader"));
  // A prop gets another name.
  edit("components/chat/ComposerControlsBar.tsx", (code) => code.replaceAll("multipleModelSelections", "modelTeam"));
  edit("components/chat/ChatComposer.tsx", (code) =>
    code.replace("multipleModelSelections={multipleModelSelections}\n        onMultiple", "modelTeam={multipleModelSelections}\n        onMultiple"),
  );
  // One hook is gone, and another gives back less.
  renameEverywhere("useQuietThreadShells", "useCalmThreads");
  edit("hooks/useTheme.ts", (code) => code.replace("    setAppearanceMode,\n    setFollowSystem,", "    setFollowSystem,"));
  // An attribute that only the stylesheet uses is no reason to switch anything off.
  edit("components/ChatView.tsx", (code) => code.replace("            data-chat-header\n", ""));
  // This one still fits on paper, and fails when it is used.
  renameEverywhere("useSidebarProjectGroups", "useProjectGroups");
  edit("hooks/useSidebarProjectGroups.ts", (code) =>
    `${code}\nexport function useSidebarProjectGroups(): ReturnType<typeof useProjectGroups> {\n  throw new Error("Use useProjectGroups");\n}\n`,
  );

  const { status, out } = build();
  assert.equal(status, 0, out);
  const { offSlots, offCapabilities } = JSON.parse(published());
  assert.deepEqual(offSlots.map(({ id }) => id), ["layout", "hero", "header", "composerBar"]);
  assert.deepEqual(offCapabilities.map(({ id }) => id), ["threads", "appearance"]);
});

test("T3 Code works in that build, and Foyer's settings say what is off and what crashed", async (t) => {
  lab = CP.spawn(process.execPath, [Path.join(root, "test/lab/start.mjs"), target]);
  await new Promise((resolve, reject) => {
    lab.stdout.on("data", (data) => String(data).includes("ready ") && resolve());
    lab.on("exit", () => reject(new Error("The lab did not start")));
  });
  const { page, context, errors } = await openLab();
  t.after(() => context.close());
  await sendMessage(page, "Sent from the changed release");
  // The crash takes the categories with it, and the rest of the sidebar stays.
  assert.ok(await page.locator(".fy-nav").isVisible());
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Health" }).click();
  const health = await page.getByRole("tabpanel").innerText();
  for (const text of ["App layout", "New thread headline", "Chat header", "Composer controls", "Threads", "Light and dark mode", "Use useProjectGroups"]) {
    assert.ok(health.includes(text), `Health does not name ${text}:\n${health}`);
  }
  assert.deepEqual(errors.filter((error) => !error.includes("Use useProjectGroups")), []);
});

test("T3 Code works when Foyer's own code does not arrive", async (t) => {
  const { page, context } = await openLab();
  t.after(() => context.close());
  const chunk = await page.evaluate(async () => {
    for (const { name } of performance.getEntriesByType("resource")) {
      if (name.endsWith(".js") && (await (await fetch(name)).text()).includes("fy-dashboard")) return name;
    }
  });
  assert.ok(chunk, "Foyer's code was not found");
  await page.route(chunk, (route) => route.abort());
  await page.reload();
  await page.waitForTimeout(3_000);
  assert.equal(await page.locator("[class^='fy-']").count(), 0);
  await sendMessage(page, "Sent without Foyer");
});

test("T3 Code and the rest of Foyer work when nothing that Foyer reads is there any more", async (t) => {
  CP.execFileSync("git", ["checkout", "--quiet", "--force", "HEAD"], { cwd: t3 });
  CP.execFileSync("git", ["clean", "-fdq", "apps/web/src"], { cwd: t3 });
  // Each file of the host layer asks T3 for something it does not have, so its stand-in takes over.
  const foyer = Path.join(work, "foyer");
  for (const name of ["bin", "engine", "src", "package.json"]) FS.cpSync(Path.join(root, name), Path.join(foyer, name), { recursive: true });
  for (const { id } of CAPABILITIES) FS.appendFileSync(moduleFile(Path.join(foyer, "src/host"), id), '\nexport { gone } from "~/gone";\n');
  const { status, out } = build(foyer);
  assert.equal(status, 0, out);
  const { offSlots, offCapabilities } = JSON.parse(published());
  assert.deepEqual([offSlots.length, offCapabilities.length], [0, CAPABILITIES.length]);

  const { page, context, errors } = await openLab({ config: { features: { cardLoops: true, cardNotes: true } } });
  t.after(() => context.close());
  await sendMessage(page, "Sent with nothing to read");
  for (const part of [".fy-nav", ".fy-status", ".fy-modes"]) assert.ok(await page.locator(part).first().isVisible(), `${part} went away as well`);
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Look", exact: true }).click();
  assert.deepEqual(errors, []);
});

test("a release that does not build, or does not start, leaves the last good build in place", () => {
  const before = published();
  for (const [program, reason] of [["this is not a program (", /vp build .* failed/], ['throw new Error("No start");', /smoke test failed/]]) {
    FS.writeFileSync(Path.join(web, "main.tsx"), program);
    const { status, out } = build();
    assert.notEqual(status, 0, "The broken release was published");
    assert.match(out, reason);
    assert.equal(published(), before);
  }
});
