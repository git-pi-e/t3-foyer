// Drives Foyer in a real browser against the test lab.
// Start the lab first: node test/lab/start.mjs <build folder>
import assert from "node:assert/strict";
import * as FS from "node:fs";
import * as Path from "node:path";

import { enlargeCard, labFolder, mine, openLab, shoot } from "./browser.mjs";

const BASE = { name: "Lab", vault: { path: `${labFolder}/vault` } };
const prompts = () =>
  FS.existsSync(`${labFolder}/prompts.log`)
    ? FS.readFileSync(`${labFolder}/prompts.log`, "utf8").trim().split("\n").map((line) => JSON.parse(line))
    : [];
const waitForPrompt = async (matches) => {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const found = prompts().find(matches);
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("The agent never received the message.");
};

if (prompts().some((text) => text.includes("Plain message alpha"))) {
  console.error("This lab was already checked. Restart test/lab/start.mjs for a fresh one.");
  process.exit(2);
}

let failures = 0;
let index = 0;
async function check(name, options, work, expected = []) {
  if (!mine(index++)) return;
  const { page, context, errors } = await openLab({ config: BASE, ...options });
  try {
    await work(page, context);
    const surprises = errors.filter((error) => !expected.some((pattern) => pattern.test(error)));
    assert.deepEqual(surprises, [], "The page reported errors");
    console.log(`ok    ${name}`);
  } catch (error) {
    failures += 1;
    await shoot(page, `failed-${name.replace(/\W+/g, "-")}`);
    console.log(`FAIL  ${name}\n      ${String(error.message).split("\n").slice(0, 4).join("\n      ")}`);
  } finally {
    await context.close();
  }
}

const composer = (page) => page.locator(".composer-tiptap, [contenteditable=true]").first();
const home = async (page) => {
  await page.getByRole("button", { name: "Home", exact: true }).first().click();
  await page.locator(".fy-hero").waitFor();
};
const clearDraft = async (page) => {
  await composer(page).click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
};
const send = async (page, text) => {
  await clearDraft(page);
  await page.keyboard.type(text);
};

// What each switch adds. With the switch off, none of it may stay on the page.
const SURFACES = {
  greeting: ".fy-hero > h1",
  dashboard: ".fy-cards",
  cardInbox: '[data-card="inbox"]',
  cardResume: '[data-card="resume"]',
  cardBars: '[data-card="bars"]',
  cardTrends: '[data-card="trends"]',
  cardLoops: '[data-card="loops"]',
  cardNotes: '[data-card="notes"]',
  askBar: ".fy-ask",
  insight: ".fy-insight",
  composerModes: ".fy-modes",
  composerGlass: ":root[data-foyer-composer-glass]",
  composerAccent: ":root[data-foyer-composer-accent]",
  hideDetails: ":root[data-foyer-hide-details]",
  wallpaper: "main .fy-wall",
  wallpaperSwitcher: ".fy-switcher",
  focusMode: '[aria-label="Focus mode"]',
  headerDecisions: '.fy-header-pill[title="Decisions"]',
  headerArtifacts: '.fy-header-pill[title="Artifacts"]',
  headerLoops: '.fy-header-pill[title="Loops"]',
  headerContext: '.fy-header-pill[title="Context"]',
  sidebarNav: ".fy-nav",
  sidebarCategories: ".fy-categories",
  sidebarRouted: ".fy-sidebar-top .fy-disclosure",
  sidebarAgents: ".fy-sidebar-bottom .fy-disclosure",
  sidebarStatus: ".fy-status > button:first-child:not([aria-label])",
  sidebarAppearance: '.fy-status [aria-label^="Switch to"]',
  sidebarAurora: ":root[data-foyer-aurora]",
  fleet: '.fy-nav-item:has-text("Fleet")',
};
const everything = Object.fromEntries(
  [...Object.keys(SURFACES), "sidebarProjects", "projectPage", "openLoopsPage", "vaultPage", "shortcuts", "fleetChats"].map(
    (id) => [id, true],
  ),
);

await check("each switch removes its own part and nothing else", { config: { ...BASE, features: everything } }, async (page) => {
  for (const [id, selector] of Object.entries(SURFACES)) {
    assert.ok((await page.locator(selector).count()) > 0, `${id} is missing while on`);
  }
  for (const [id, selector] of Object.entries(SURFACES)) {
    await page.evaluate(
      ([config]) => {
        localStorage.setItem("foyer:config:v1", JSON.stringify(config));
        dispatchEvent(new StorageEvent("storage", { key: "foyer:config:v1" }));
      },
      [{ ...BASE, features: { ...everything, [id]: false } }],
    );
    await page.waitForTimeout(120);
    assert.equal(await page.locator(selector).count(), 0, `${id} is still there while off`);
    const [other, otherSelector] = Object.entries(SURFACES).find(
      ([name]) => name !== id && !(id === "dashboard" && name.startsWith("card")) && !(id === "wallpaper" && name === "wallpaperSwitcher"),
    );
    assert.ok((await page.locator(otherSelector).count()) > 0, `${other} went away with ${id}`);
  }
});

await check("stock preset leaves only the Customize button", {}, async (page) => {
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("button", { name: /^Stock T3 Code/ }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".fy-cards, .fy-nav, .fy-wall, .fy-header-pill, .fy-modes, .fy-hero > h1").count(), 0);
  assert.equal(await page.getByRole("button", { name: "Customize Foyer" }).count(), 1);
  assert.ok(await page.locator("h1:visible", { hasText: "What should we build" }).first().isVisible());
  await shoot(page, "stock-preset");
});

await check("one sends the message as typed", {}, async (page) => {
  await home(page);
  await send(page, "Plain message alpha");
  await page.keyboard.press("Enter");
  const sent = await waitForPrompt((text) => text.includes("alpha"));
  // T3 puts its own instructions around the first message of a session.
  assert.ok(!sent.includes("as a swarm"));
});

await check("swarm wraps the message once, then goes back to one", {}, async (page) => {
  await home(page);
  await send(page, "Survey the harbor bravo");
  await page.getByRole("button", { name: "Swarm" }).click();
  await composer(page).click();
  await page.keyboard.press("Enter");
  const sent = await waitForPrompt((text) => text.includes("bravo"));
  assert.match(sent, /Work on this as a swarm\..*up to 4 at once.*into one answer\.\n\nSurvey the harbor bravo/s);
  assert.equal(sent.match(/as a swarm/g).length, 1);
  await page.locator(".fy-modes").waitFor();
  assert.equal(await page.locator('.fy-modes [aria-pressed="true"]').textContent(), "One");
});

await check("compare turns on T3's own model selection", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "Compare" }).click();
  await page.waitForTimeout(500);
  assert.equal(await page.locator('.fy-modes [aria-pressed="true"]').textContent(), "Compare");
  await shoot(page, "compare");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "One", exact: true }).click();
  assert.equal(await page.locator('.fy-modes [aria-pressed="true"]').textContent(), "One");
});

await check("a new note is written to the notes folder", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "New note" }).click();
  // Typing without a click proves that the field takes focus when the panel opens.
  await page.locator("#fy-note").waitFor();
  await page.keyboard.type("Remember the ferry times");
  await page.getByRole("button", { name: "Save to 00-inbox" }).click();
  await page.getByText(/^Saved to 00-inbox/).waitFor();
  const [name] = FS.readdirSync(`${labFolder}/vault/00-inbox`);
  assert.match(name, /^\d{4}-\d\d-\d\d-\d{4}-\d\d\.md$/);
  assert.equal(FS.readFileSync(Path.join(labFolder, "vault/00-inbox", name), "utf8"), "Remember the ferry times\n");
});

await check(
  "saving a note outside every project explains what to do",
  { config: { ...BASE, vault: { path: "/tmp" } } },
  async (page) => {
    await home(page);
    await page.getByRole("button", { name: "New note" }).click();
    await page.getByText("T3 Code only saves files inside its projects.").waitFor();
    await page.getByRole("button", { name: "Add a project" }).click();
    await page.locator('[data-slot="dialog-popup"], [data-slot="command-dialog-popup"], [role="dialog"]').first().waitFor();
  },
);

await check("ask my brain opens a thread where the notes live", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "Ask my brain" }).click();
  await page.getByLabel("Ask your notes").fill("When does the ferry leave?");
  await page.keyboard.press("Enter");
  await page.locator("[data-chat-header]", { hasText: "Vault" }).waitFor();
  assert.match(await composer(page).innerText(), /personal vault at .*vault.*When does the ferry leave\?/s);
  await clearDraft(page);
});

await check("new brief fills an empty draft and keeps typed text in its own draft", {}, async (page) => {
  await home(page);
  const row = page.locator(".fy-project-row", { hasText: "Trail Notes" });
  await row.getByRole("button", { name: "New brief" }).click();
  await page.getByText("Read this project and write a short brief").first().waitFor();
  await send(page, "My own words");
  await page.waitForTimeout(500);
  await page.locator(".fy-project-row", { hasText: "Trail Notes" }).getByRole("button", { name: "New brief" }).click();
  await page.waitForFunction(() =>
    document.querySelector("[data-chat-composer-form]")?.textContent?.includes("Read this project"),
  );
  assert.ok(await page.locator('[data-slot="sidebar-content"]').getByText("My own words").isVisible());
});

await check("a project page opens, survives reload and closes with Back", {}, async (page) => {
  await home(page);
  await page.locator(".fy-project-row", { hasText: "Gallery Guide" }).locator("button").first().click();
  await page.getByRole("heading", { name: "Gallery Guide" }).waitFor();
  assert.match(await page.locator(".fy-step").innerText(), /^Check this weekend’s exhibition dates/);
  assert.equal(await page.locator('main[data-slot="sidebar-inset"]').isVisible(), false);
  await page.reload();
  await page.getByRole("heading", { name: "Gallery Guide" }).waitFor();
  await page.goBack();
  await page.locator(".fy-hero").waitFor();
  assert.equal(await page.locator(".fy-page").count(), 0);
});

await check("draft a plan sends the next step to a new thread", {}, async (page) => {
  await home(page);
  await page.locator(".fy-project-row", { hasText: "Gallery Guide" }).locator("button").first().click();
  await page.getByRole("button", { name: "Draft a plan" }).click();
  await page.getByText("Draft a plan for this next step").first().waitFor();
  assert.match(await composer(page).innerText(), /exhibition dates/);
  await clearDraft(page);
});

await check("opening a thread closes Foyer's page", {}, async (page) => {
  await page.getByRole("button", { name: "Open Loops" }).click();
  await page.locator(".fy-loop-groups").waitFor();
  await page.locator(".fy-loop-groups li", { hasText: "Write the gallery guide" }).getByRole("button").click();
  await page.locator("[data-chat-header]").waitFor();
  assert.equal(await page.locator(".fy-page").count(), 0);
  await page.locator('.fy-header-pill[title="Artifacts"] em').waitFor();
  assert.equal(await page.locator('.fy-header-pill[title="Artifacts"] em').textContent(), "1");
  assert.ok(await page.getByRole("button", { name: "Compare" }).isDisabled());
  await page.locator('.fy-header-pill[title="Artifacts"]').click();
  await page.getByRole("button", { name: /guide\.md/ }).click();
  await page.getByText("Open Thursday to Sunday.").waitFor();
  await shoot(page, "thread-artifact");
});

await check("a panel closes on a second click, on Escape and on a click outside", {}, async (page) => {
  await home(page);
  const button = page.locator('.fy-header-pill[title="Loops"]');
  const panel = page.locator(".fy-popover:popover-open");
  await button.click();
  await panel.waitFor();
  await button.click();
  await page.waitForTimeout(200);
  assert.equal(await panel.count(), 0, "second click");
  await button.click();
  await panel.waitFor();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(200);
  assert.equal(await panel.count(), 0, "Escape");
  await button.click();
  await panel.waitFor();
  await page.mouse.click(300, 150);
  await page.waitForTimeout(200);
  assert.equal(await panel.count(), 0, "outside");
});

await check("a scheduled task shows in Loops and can run now", {}, async (page) => {
  await page.goto(new URL("/settings/scheduled-tasks", page.url()).href);
  await page.getByRole("button", { name: "New task" }).first().click();
  await page.locator("#scheduled-task-title").fill("Water the plants");
  await page.locator("#scheduled-task-prompt").fill("Water the plants charlie");
  await page.getByRole("combobox").filter({ hasText: "Create a new worktree" }).click();
  await page.getByRole("option").filter({ hasNotText: "worktree" }).first().click();
  await page.getByRole("button", { name: "Create task" }).click();
  await page.locator("#scheduled-task-title").waitFor({ state: "detached" });
  await page.goto(new URL("/", page.url()).href);
  await page.locator(".fy-hero").waitFor();
  await page.locator('.fy-header-pill[title="Loops"]').click();
  const row = page.locator(".fy-popover li", { hasText: "Water the plants" });
  await row.waitFor();
  assert.match(await row.innerText(), /At set times · next (at|\w+ \d+)/);
  await shoot(page, "loops");
  await row.getByRole("button", { name: "Run now" }).click();
  await page.getByText("Started Water the plants.").waitFor();
  await waitForPrompt((text) => text.includes("charlie"));
});

await check("shortcuts open each page and the settings", {}, async (page) => {
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  await page.locator(".fy-loop-groups").waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+KeyL");
  await page.locator(".fy-tree").waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+KeyG");
  await page.locator(".fy-hero").waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+Comma");
  await page.locator(".fy-settings").waitFor();
});

await check("focus mode hides the dashboard and brings it back", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "Focus mode" }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".fy-dashboard").count(), 0);
  await shoot(page, "focus");
  await page.getByRole("button", { name: "Show the dashboard" }).click();
  await page.locator(".fy-dashboard").waitFor();
});

await check("categories sort projects and stay after a reload", {}, async (page) => {
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Projects" }).click();
  await page.getByLabel("Category for Gallery Guide").selectOption({ label: "Builds" });
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator(".fy-categories").getByRole("button", { name: "Builds" }).click();
  const names = await page.locator(".fy-category-projects > button").allInnerTexts();
  assert.deepEqual(names.map((name) => name.split("\n").at(-1).trim()), ["Gallery Guide"]);
  assert.equal(await page.locator('[data-slot="sidebar-content"]').isVisible(), false);
  await page.locator(".fy-categories").getByRole("button", { name: "All" }).click();
  assert.equal(await page.locator('[data-slot="sidebar-content"]').isVisible(), true);
});

await check("an added wallpaper shows, stays after a reload and can be deleted", {}, async (page) => {
  await home(page);
  const image = Path.resolve(import.meta.dirname, "../../src/assets/wallpapers/orbit.jpg");
  await page.locator(".fy-switcher input[type=file]").setInputFiles(image);
  await page.waitForFunction(() => document.querySelector(".fy-wall img")?.src.startsWith("blob:"));
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".fy-wall img")?.src.startsWith("blob:"));
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Look", exact: true }).click();
  await page.getByRole("button", { name: "Delete orbit" }).click();
  await page.waitForFunction(() => !document.querySelector(".fy-wall"));
});

await check("wallpapers outlive the server that sent them, and hills stand in for a lost one", {}, async (page, context) => {
  await home(page);
  await page.waitForTimeout(1_500);
  // The app keeps running in the page while every photo address stops answering.
  await context.route((url) => url.pathname.endsWith(".jpg"), (route) => route.abort());
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await page.evaluate(() => {
    for (const image of document.images) if (image.src.includes("valley")) image.src = `${image.src}?gone`;
  });
  await page.getByRole("button", { name: "Valley", exact: true }).click();
  await page.waitForFunction(() => {
    const image = document.querySelector("main .fy-wall img");
    return image?.src.startsWith("blob:") && image.naturalWidth > 0;
  });
  // With no copy either, which is a reload after the files are gone, something is still drawn.
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await home(page);
  await page.locator("main .fy-wall .fy-ridgeline").waitFor();
}, [/hills stand in/]);

await check("each of Foyer's looks sets T3's theme and the wallpaper", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Look", exact: true }).click();
  for (const [theme, wallpaper] of [["foyer-coast", "coast"], ["foyer-valley", "valley"], ["foyer-orbit", "orbit"], ["foyer", "harbor"]]) {
    const index = ["foyer", "foyer-coast", "foyer-valley", "foyer-orbit"].indexOf(theme);
    await page.locator(".fy-presets button").nth(index).click();
    await page.waitForFunction((id) => document.documentElement.dataset.themeId === id, theme);
    await page.waitForFunction((id) => document.querySelector("main .fy-wall img")?.src.includes(id), wallpaper);
  }
});

await check("panels in the header show their buttons in the theme's own colours", {}, async (page) => {
  await home(page);
  await page.locator(".fy-header-pill[title='Loops']").click();
  const button = page.getByRole("button", { name: "Manage scheduled tasks" });
  const [text, panel] = await button.evaluate((node) => [getComputedStyle(node).color, getComputedStyle(node.closest(".fy-popover")).backgroundColor]);
  assert.notEqual(text, panel);
});

await check("T3's settings menu stays while a category is chosen", {}, async (page) => {
  await page.locator(".fy-categories").getByRole("button", { name: "Builds" }).click();
  await page.waitForFunction(() => !document.querySelector("[data-thread-item]")?.checkVisibility());
  await page.locator(".fy-nav-item", { hasText: "More tools" }).click();
  await page.locator(".fy-nav-item", { hasText: "Scheduled tasks" }).click();
  for (const name of ["General", "Appearance", "Providers"]) {
    await page.getByRole("dialog").getByText(name, { exact: true }).first().waitFor();
  }
});

await check("project icons in a sidebar category keep their size", {}, async (page) => {
  await page.locator(".fy-categories").getByRole("button", { name: "Builds" }).click();
  await page.getByRole("button", { name: "Sort your projects" }).click();
  await page.locator(".fy-dialog select[aria-label^='Category for']").first().selectOption({ label: "Builds" });
  await page.keyboard.press("Escape");
  const size = await page.locator(".fy-category-projects .foyer-project-icon").first().evaluate((node) => [node.offsetWidth, node.offsetHeight]);
  assert.deepEqual(size, [22, 22]);
});

await check("a metrics file fills the cards, and a broken one says so", { config: { ...BASE, data: { metricsFile: `${labFolder}/metrics.json` } } }, async (page) => {
  await home(page);
  await page.getByText("gallery.example.com", { exact: true }).waitFor();
  assert.ok(await page.getByText("16,301").isVisible());
  FS.writeFileSync(`${labFolder}/broken.json`, "{ nope");
  await page.evaluate(
    ([config]) => localStorage.setItem("foyer:config:v1", JSON.stringify(config)),
    [{ ...BASE, data: { metricsFile: `${labFolder}/broken.json` } }],
  );
  await page.reload();
  await page.getByText("The metrics file is not valid JSON.").first().waitFor();
});

await check("damaged settings fall back to the defaults", {}, async (page) => {
  for (const damaged of ["{", "null", "[]", '{"features":7,"home":{"columns":[["nope"]]},"nav":"x","glass":{"blur":"9"}}']) {
    await page.evaluate((value) => localStorage.setItem("foyer:config:v1", value), damaged);
    await page.reload();
    await page.locator(".fy-hero > h1").waitFor();
    assert.equal(await page.locator(".fy-card").count(), 4, damaged);
  }
});

await check("the off switch in the address gives stock T3 Code", {}, async (page) => {
  await page.goto(`${page.url().split("#")[0]}?foyer=off`);
  await page.locator("h1:visible", { hasText: "What should we build" }).first().waitFor();
  await page.waitForTimeout(800);
  assert.equal(await page.evaluate(() => globalThis.__foyer === undefined), true);
  assert.equal(await page.locator('[class^="fy-"], [class*=" fy-"]').count(), 0);
  await page.goto(`${page.url().split("?")[0]}?foyer=on`);
  await page.locator(".fy-hero").waitFor();
});

const openFleet = async (page) => {
  await page.locator(".fy-nav-item", { hasText: "Fleet" }).click();
  await page.locator("#t3-fleet .node").first().waitFor();
  await page.waitForTimeout(500);
};
const fleetCard = (page, title) => page.locator("#t3-fleet .node", { hasText: title }).first();

await check("fleet shows a card for every thread, and Escape closes it", {}, async (page) => {
  await openFleet(page);
  const titles = await page.locator("#t3-fleet .node > strong").allInnerTexts();
  for (const title of ["Publish the price list", "Sync the route file", "Packing list", "Museum map filters"]) {
    assert.ok(titles.includes(title), `${title} has no card`);
  }
  assert.equal(await page.locator("#t3-fleet .hub").count(), 1);
  await shoot(page, "fleet");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#t3-fleet").isVisible(), false);
});

await check("fleet's quick view gives Foyer's page back", {}, async (page) => {
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  await page.locator(".fy-loop-groups").waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+KeyK");
  await fleetCard(page, "Packing list").waitFor();
  await fleetCard(page, "Packing list").locator("strong").first().click();
  await page.locator("[data-chat-header]", { hasText: "Packing list" }).waitFor();
  await page.waitForTimeout(700);
  const [frame, crumbs] = await page.evaluate(() => [
    document.querySelector("#t3-fleet .peek-frame").getBoundingClientRect().toJSON(),
    document.querySelector("[data-chat-header] h2, [data-chat-header] h1, [data-chat-header] nav")?.getBoundingClientRect().toJSON(),
  ]);
  if (crumbs) assert.ok(crumbs.left >= frame.left && crumbs.right <= frame.right, "The header runs out of the quick view");
  await page.locator('#t3-fleet [data-action="peekClose"]').click();
  await page.locator("#t3-fleet .peek-frame").waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await page.locator(".fy-loop-groups").waitFor();
});

await check("a chat in a fleet card sends, and stays unread until someone uses it", {}, async (page) => {
  await openFleet(page);
  const bell = fleetCard(page, "Weekend exhibitions").locator(".notice");
  assert.equal(await bell.isVisible(), true, "The thread was already read");
  await enlargeCard(page,"Weekend exhibitions");
  const chat = page.locator("#t3-fleet .fleet-chat");
  await chat.locator("[data-chat-composer-form]").waitFor();
  await page.waitForTimeout(2_500);
  assert.equal(await bell.isVisible(), true, "Showing the chat marked the thread as read");
  await chat.locator(".composer-tiptap, [contenteditable=true]").first().click();
  await page.keyboard.type("Message from a card delta");
  await page.keyboard.press("Enter");
  await waitForPrompt((text) => text.includes("Message from a card delta"));
  // The reply lands at once and is news for a moment, until T3 records that the chat is in use.
  await bell.waitFor({ state: "hidden", timeout: 4_000 });
  // T3 keeps the room for its composer free, and the canvas is zoomed, so both must use the same size.
  const covered = await chat.evaluate((node) => {
    const composer = node.querySelector("[data-chat-composer-overlay]");
    return Math.abs(composer.getBoundingClientRect().height - composer.offsetHeight) < 1;
  });
  assert.ok(covered, "The composer reports its zoomed height");
});

await check("a terminal on the fleet canvas runs a command in its project", {}, async (page) => {
  await openFleet(page);
  await fleetCard(page, "Write the gallery guide").click({ button: "right" });
  await page.locator("#t3-fleet .ctx button", { hasText: "Terminal here" }).click();
  await page.locator("#t3-fleet .shell-view canvas").first().waitFor();
  await page.waitForTimeout(1_500);
  await page.keyboard.type("echo from-fleet > fleet.txt\n");
  const file = `${labFolder}/gallery-guide/fleet.txt`;
  for (let attempt = 0; attempt < 40 && !FS.existsSync(file); attempt += 1) await page.waitForTimeout(250);
  assert.equal(FS.readFileSync(file, "utf8").trim(), "from-fleet");
  await shoot(page, "fleet-terminal");
});

await check("notes and drawings on the fleet canvas come back", {}, async (page) => {
  await openFleet(page);
  await page.mouse.click(1_330, 480, { button: "right" });
  await page.locator("#t3-fleet .ctx button", { hasText: "Note" }).first().click();
  await page.locator("#t3-fleet .tile textarea").first().fill("Ask about the ferry");
  await page.locator('#t3-fleet [data-action="ink"]').click();
  await page.mouse.move(60, 200);
  await page.mouse.down();
  await page.mouse.move(150, 300, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(800);
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await openFleet(page);
  assert.equal(await page.locator("#t3-fleet .tile textarea").first().inputValue(), "Ask about the ferry");
  const inked = await page.locator("#t3-fleet").evaluate(async () => {
    const names = (await indexedDB.databases()).map(({ name }) => name);
    return names.some((name) => /fleet/i.test(name));
  });
  assert.ok(inked, "The drawing was not stored");
});

await check("a new session starts from the fleet canvas", {}, async (page) => {
  await openFleet(page);
  await page.keyboard.press("ControlOrMeta+n");
  await page.locator("[data-chat-composer-form]").first().waitFor();
  await page.waitForTimeout(1_200);
  assert.equal(await page.locator(".fy-dashboard").isVisible(), false, "The dashboard is squeezed into quick view");
  await shoot(page, "fleet-session");
  await send(page, "Session from the canvas echo");
  await page.keyboard.press("Enter");
  await waitForPrompt((text) => text.includes("Session from the canvas echo"));
});

const quiet = Object.fromEntries(["fleetChats", "fleetDrawing", "fleetTerminals", "fleetScreens"].map((id) => [id, false]));
await check("fleet's switches take away their own part", { config: { ...BASE, features: quiet } }, async (page) => {
  await openFleet(page);
  assert.equal(await page.locator('#t3-fleet [data-action="ink"]').isVisible(), false, "Draw is still there");
  await enlargeCard(page,"Museum map filters");
  await page.waitForTimeout(1_000);
  assert.equal(await page.locator("#t3-fleet .fleet-chat").count(), 0, "The chat is still there");
  await page.mouse.click(1_330, 480, { button: "right" });
  const terminal = page.locator("#t3-fleet .ctx button", { hasText: "Terminal" }).first();
  assert.ok((await terminal.count()) === 0 || (await terminal.getAttribute("aria-disabled")) === "true", "Terminal still works");
});

for (const width of [1100, 860, 620, 400]) {
  await check(`nothing runs off the side at ${width}px`, { width }, async (page) => {
    const wide = await page.evaluate(() => {
      const limit = document.documentElement.clientWidth + 1;
      return [...document.querySelectorAll('[class^="fy-"], [class*=" fy-"]')]
        .filter((element) => {
          const box = element.getBoundingClientRect();
          return box.width > 0 && box.right > limit && getComputedStyle(element).visibility !== "hidden";
        })
        .map((element) => `${element.className} ends at ${Math.round(element.getBoundingClientRect().right)}`)
        .slice(0, 5);
    });
    await shoot(page, `width-${width}`);
    assert.deepEqual(wide, []);
  });
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
