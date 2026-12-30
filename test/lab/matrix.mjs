// Takes away every connection point in a real browser, one at a time, and then many at once.
// Each time, T3 Code must still send a message, and every part of Foyer that does not use it must stay.
// It needs a lab that serves the test build. The commands are in docs/develop.md.
import assert from "node:assert/strict";
import * as FS from "node:fs";

import { CAPABILITIES, SLOTS } from "../../engine/contract.mjs";
import { enlargeCard, labFolder, mine, openLab, shoot } from "./browser.mjs";

// Each part, and the connection points it may go away with. Anything else must leave it in place.
const PARTS = {
  "Customize button": [".fy-status [aria-label='Customize Foyer']", "sidebarBottom"],
  "status line": [".fy-status > button:first-child:not([aria-label])", "sidebarBottom threads projects navigation"],
  agents: [".fy-sidebar-bottom .fy-disclosure", "sidebarBottom providers schedules navigation"],
  "light and dark button": [".fy-status [aria-label^='Switch to']", "sidebarBottom appearance"],
  "sidebar items": [".fy-nav", "sidebarTop navigation"],
  categories: [".fy-categories", "sidebarTop threads projects projectFilter"],
  "sidebar glow": [":root[data-foyer-aurora]", ""],
  "theme guard": ["#foyer-theme-guard", ""],
  wallpaper: ["main .fy-wall", "hero"],
  greeting: [".fy-hero > h1", "hero"],
  "inbox card": ["[data-card=inbox]", "hero threads projects navigation"],
  "resume card": ["[data-card=resume]", "hero threads projects navigation"],
  "bars card": ["[data-card=bars]", "hero threads projects navigation files"],
  "trends card": ["[data-card=trends]", "hero threads projects files"],
  "loops card": ["[data-card=loops]", "hero schedules navigation"],
  "notes card": ["[data-card=notes]", "hero"],
  "ask bar": [".fy-ask", "hero"],
  insight: [".fy-insight", "hero threads projects schedules files"],
  "wallpaper switcher": ['.fy-header-pill[title="Wallpaper"]', "header hero"],
  "focus button": ["[aria-label='Focus mode']", "header hero"],
  decisions: [".fy-header-pill[title=Decisions]", "header threads projects navigation"],
  artifacts: [".fy-header-pill[title=Artifacts]", "header threads projects artifacts"],
  loops: [".fy-header-pill[title=Loops]", "header navigation threads projects"],
  context: [".fy-header-pill[title=Context]", "header threads projects"],
  "box button": ["[data-chat-header] [title^='Mark a place']", "header draft"],
  modes: [".fy-modes", "composerBar"],
  "Fleet item": ['.fy-nav-item:has-text("Fleet")', "sidebarTop navigation fleet"],
};
// The whole-window parts move to another slot when theirs goes, so they only leave with all of these.
const CARRIERS = ["layout", "sidebarBottom", "sidebarTop", "header", "composerBar"];

const slots = SLOTS.map(({ id }) => id);
const capabilities = CAPABILITIES.map(({ id }) => id);
const all = (ids, mode) => Object.fromEntries(ids.map((id) => [id, mode]));
const CASES = [
  ["nothing missing", {}],
  ...[...slots, ...capabilities].map((id) => [`${id} is gone`, { [id]: "off" }]),
  ...capabilities.map((id) => [`${id} crashes`, { [id]: "throw" }]),
  ["the layout and both sidebar slots are gone", all(["layout", "sidebarTop", "sidebarBottom"], "off")],
  ["every slot but the composer controls is gone", all(slots.filter((id) => id !== "composerBar"), "off")],
  ["every slot is gone", all(slots, "off")],
  ["every capability is gone", all(capabilities, "off")],
  ["every capability crashes", all(capabilities, "throw")],
  ["everything is gone", all([...slots, ...capabilities], "off")],
];

const features = Object.fromEntries(
  ["cardNotes", "cardTrends", "cardLoops", "sidebarAgents", "sidebarAurora", "composerAccent", "composerGlass", "insight", "askBar"].map((id) => [id, true]),
);
const log = `${labFolder}/prompts.log`;
const received = (text) => FS.existsSync(log) && FS.readFileSync(log, "utf8").includes(text);

/** Opens an empty thread with T3's own button, because T3 starts on the last thread. */
async function newThread(page) {
  // A plain click event, because the list opens over the button before Playwright is done with it.
  await page.getByRole("button", { name: "New thread", exact: true }).first().evaluate((button) => button.click());
  const list = page.getByRole("dialog").getByText("No project", { exact: true });
  await list.waitFor();
  // Enter picks the project that is first in T3's list. A busy page can miss the first press.
  for (let attempt = 0; attempt < 10 && (await list.isVisible()); attempt += 1) {
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
  }
  await list.waitFor({ state: "hidden", timeout: 5_000 });
  await page.locator("[data-chat-composer-overlay]").waitFor();
  await page.waitForTimeout(900);
}

/** T3's own work: write a message in a new thread, send it, and see that the agent gets it. */
async function sendMessage(page, text) {
  await newThread(page);
  const composer = page.locator(".composer-tiptap, [contenteditable=true]").first();
  await composer.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
  await page.waitForURL((url) => url.pathname.split("/").length > 2, { timeout: 15_000 });
  for (let attempt = 0; attempt < 60 && !received(text); attempt += 1) await page.waitForTimeout(250);
  assert.ok(received(text), "The agent never received the message");
}

const visible = (page, selector) => page.locator(selector).first().isVisible();

async function runCase(name, faults, index) {
  const { page, context, errors } = await openLab({
    config: { name: "Ada", features },
    storage: { "foyer:faults": JSON.stringify(faults), "foyer:activity:v1": "{}" },
  });
  const crashing = Object.values(faults).includes("throw");
  const rooted = CARRIERS.some((id) => faults[id] !== "off");
  try {
    await newThread(page);
    assert.ok(await visible(page, "[data-chat-composer-form]"), "T3's composer is missing");
    assert.ok(await visible(page, "[data-slot=sidebar-inner]"), "T3's sidebar is missing");
    const lost = [];
    for (const [part, [selector, needs]] of Object.entries(PARTS)) {
      const windowWide = ["sidebar glow", "theme guard", "wallpaper"].includes(part);
      const excused = needs.split(" ").some((id) => id in faults) || (windowWide && !rooted);
      if ((await page.locator(selector).count()) > 0) continue;
      lost.push(part);
      assert.ok(excused, `${part} went away, and it does not use what is missing`);
    }

    // The canvas needs only its own core. Every other part may be missing or crash.
    const fleet = page.locator('.fy-nav-item:has-text("Fleet")');
    if (rooted && (await fleet.count()) > 0) {
      await fleet.click();
      await page.locator("#t3-fleet .node").first().waitFor({ timeout: 10_000 });
      await page.locator('#t3-fleet header [data-action="usage"]').click();
      await page.waitForTimeout(300);
      assert.equal(await visible(page, "#t3-fleet .summary [data-action=retryBoard]"), false, "The canvas failed to draw");
      await page.locator('#t3-fleet header [data-action="usage"]').click();
      if ("fleetChat" in faults) {
        await enlargeCard(page, "Sync the route file");
        await page.locator("#t3-fleet .fleet-chat > p").waitFor({ timeout: 5_000 });
      }
      await page.locator('#t3-fleet header [data-action="back"]').click();
    }

    // The activity panel only exists in a thread that has started.
    // The list moves its rows around while agents finish, so a click can miss.
    const inThread = () => /^\/(?!draft\/)[^/]+\/[^/]+/.test(new URL(page.url()).pathname);
    for (let attempt = 0; attempt < 6 && (attempt === 0 || !inThread()); attempt += 1) {
      await page.locator("[data-thread-item]").first().click();
      await page.waitForTimeout(900);
    }
    const save = page.locator("[data-message-id] button[aria-label='Save as decision']");
    // Only a finished reply has T3's copy button, and with it Foyer's.
    const copies = page.locator("[data-message-id] button[aria-label='Copy message']");
    if ((await copies.count()) > 0 && (await save.count()) === 0) {
      assert.ok(["message", "messageTools"].some((id) => id in faults) || !rooted, "save button went away, and it does not use what is missing");
      lost.push("save button");
    }
    const activity = page.locator(".fy-header-pill[title=Activity]");
    if ((await activity.count()) > 0) {
      await activity.click();
      const panel = page.locator(".fy-activity");
      assert.notEqual(faults.activity, "off", "The panel opened without its data");
      const unlisted = ["files", "projects", "threads"].some((id) => id in faults);
      const expected = faults.files === "throw"
        ? panel.getByText("This view stopped working.")
        : unlisted
          ? panel.getByText(/can’t list this folder|changed how files are read|doesn’t say which folder/).or(panel.locator(".fy-tree button")).first()
          : panel.locator(".fy-tree button").first();
      await expected.waitFor({ timeout: 5_000 });
      if (faults.files === "throw") {
        // The other views do not list folders, so they have to go on working.
        await panel.locator(".fy-segmented button", { hasText: "Git" }).click();
        await panel.getByText(/No Git commands yet|doesn’t say which folder/).or(panel.locator("li")).first().waitFor({ timeout: 5_000 });
      }
      await activity.click();
      await panel.waitFor({ state: "detached" });
    } else {
      assert.ok(
        ["header", "threads", "projects", "activity", "files"].some((id) => id in faults),
        "activity went away, and it does not use what is missing",
      );
      lost.push("activity");
    }

    // The settings open from any Customize button, or from the keyboard when none is left.
    const button = page.locator("[aria-label='Customize Foyer']:visible").first();
    if (rooted) {
      if ((await button.count()) > 0) await button.click();
      else await page.keyboard.press("Meta+Alt+Comma");
      // This tab is the only place that reads the themes.
      await page.getByRole("tab", { name: "Look", exact: true }).click();
      await page.waitForTimeout(200);
      await page.getByRole("tab", { name: "Health" }).click();
      const health = await page.getByRole("tabpanel").textContent();
      for (const [id, mode] of Object.entries(faults)) {
        // A part that nothing on this screen uses has no crash to report yet.
        if (mode === "throw" && !["files", "markdown", "repository", "edits", "decisions"].includes(id) && !(Object.keys(faults).length > 1)) {
          assert.ok(health.includes(`T3 Code changed ${id}`), "Health does not name the crash");
        }
      }
      await page.keyboard.press("Escape");
    }

    // A Foyer page either shows or gives T3's own page back. The window is never blank.
    if (rooted && faults.navigation !== "throw") {
      await page.keyboard.press("Meta+Alt+KeyO");
      await page.waitForTimeout(500);
      const foyer = await visible(page, ".fy-page");
      assert.ok(foyer !== (await visible(page, "main[data-slot=sidebar-inset]")), "The window shows no page, or two");
      if (foyer) await page.goBack();
      await page.waitForTimeout(300);
    }

    await sendMessage(page, `Matrix case ${index} at ${Date.now()}`);
    const unexpected = errors.filter((error) => !(crashing && error.includes("T3 Code changed")));
    assert.deepEqual(unexpected, [], "The page reported errors");
    console.log(`ok    ${name}${lost.length > 0 ? `: lost ${lost.join(", ")}` : ""}`);
    return true;
  } catch (error) {
    await shoot(page, `matrix-${name.replace(/\W+/g, "-")}`);
    console.log(`FAIL  ${name}\n      ${String(error.message).split("\n").slice(0, 5).join("\n      ")}`);
    return false;
  } finally {
    await context.close();
  }
}

/** Foyer's whole chunk fails to load, as after a bad copy. T3 must not notice. */
async function withoutChunk() {
  const { page, context } = await openLab({ storage: { "foyer:faults": "{}" } });
  try {
    const chunk = await page.evaluate(async () => {
      for (const { name } of performance.getEntriesByType("resource")) {
        if (name.endsWith(".js") && (await (await fetch(name)).text()).includes("fy-dashboard")) return name;
      }
      return null;
    });
    assert.ok(chunk, "Foyer's chunk was not found");
    await page.route(chunk, (route) => route.abort());
    await page.reload();
    await page.waitForTimeout(3_000);
    assert.equal(await page.evaluate(() => globalThis.__foyer), undefined);
    assert.equal(await page.locator("[class^='fy-']").count(), 0);
    await sendMessage(page, `Matrix without Foyer at ${Date.now()}`);
    console.log("ok    Foyer's own code fails to load: stock T3 Code");
    return true;
  } catch (error) {
    console.log(`FAIL  Foyer's own code fails to load\n      ${error.message}`);
    return false;
  } finally {
    await context.close();
  }
}

const only = process.argv[2];
const results = [];
for (const [index, [name, faults]] of CASES.entries()) {
  if (mine(index) && (!only || name.includes(only))) results.push(await runCase(name, faults, index));
}
if (!only && mine(CASES.length)) results.push(await withoutChunk());
const failed = results.filter((ok) => !ok).length;
console.log(failed === 0 ? `\nAll ${results.length} cases held.` : `\n${failed} of ${results.length} failed.`);
process.exitCode = failed === 0 ? 0 : 1;
