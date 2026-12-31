// Drives Foyer in a real browser against the test lab.
// Start the lab first: node test/lab/start.mjs <build folder>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as FS from "node:fs";
import { createServer } from "node:http";
import * as Path from "node:path";

import { enlargeCard, labFolder, mine, openLab, openThread, shoot } from "./browser.mjs";
import { startThread } from "./cli.mjs";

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
  // LAB_ONLY="a note|a box" runs only the checks with that in their name.
  if (process.env.LAB_ONLY && !new RegExp(process.env.LAB_ONLY).test(name)) return;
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
  wallpaperSwitcher: '.fy-header-pill[title="Wallpaper"]',
  focusMode: '[aria-label="Focus mode"]',
  headerDecisions: '.fy-header-pill[title="Decisions"]',
  headerArtifacts: '.fy-header-pill[title="Artifacts"]',
  headerLoops: '.fy-header-pill[title="Loops"]',
  headerContext: '.fy-header-pill[title="Context"]',
  boxComments: '[data-chat-header] [title^="Mark a place"]',
  sidebarNav: ".fy-nav",
  sidebarCategories: ".fy-categories",
  sidebarRouted: ".fy-sidebar-top .fy-disclosure",
  sidebarAgents: ".fy-sidebar-bottom .fy-disclosure",
  t3Icons: '[data-slot="sidebar-inner"] svg.lucide[viewBox="0 0 256 256"]:not(.fy-icon)',
  nextWaiting: '.fy-status [aria-label^="Next waiting thread"]',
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

const mode = (page) => page.locator('.fy-modes [aria-pressed="true"]').textContent();

await check("compare adds models with plain clicks, and each one gets the message", {}, async (page) => {
  await home(page);
  await clearDraft(page);
  await page.locator(".fy-modes").getByRole("button", { name: "Compare" }).click();
  const picker = page.locator("[data-model-picker-content]");
  await picker.locator("[data-model-picker-sidebar] button", { hasText: "OA" }).first().click();
  await picker.getByRole("option").first().click();
  await page.locator('.fy-modes [aria-pressed="true"]', { hasText: "Compare 2" }).waitFor();
  assert.ok(await picker.isVisible(), "The list closed after the first model");
  await shoot(page, "compare");
  await page.keyboard.press("Escape");
  await send(page, "Weigh this up echo");
  await page.keyboard.press("Enter");
  const got = () => prompts().filter((text) => text.includes("Weigh this up echo")).length;
  for (let attempt = 0; attempt < 60 && got() < 2; attempt += 1) await page.waitForTimeout(250);
  assert.equal(got(), 2);
});

await check("compare goes back to one with a single model, and says what a plain folder lacks", {}, async (page) => {
  await home(page);
  await page.locator(".fy-modes").getByRole("button", { name: "One", exact: true }).click();
  await page.locator(".fy-modes").getByRole("button", { name: "Compare" }).click();
  await page.locator("[data-model-picker-content]").waitFor();
  await page.keyboard.press("Escape");
  await page.getByText("Compare needs at least two models").waitFor();
  assert.equal(await mode(page), "One");
  // The notes folder is no Git project.
  await page.getByRole("button", { name: "Ask my brain" }).click();
  await page.getByLabel("Ask your notes").fill("Anything?");
  await page.keyboard.press("Enter");
  await page.locator("[data-chat-header]", { hasText: "Vault" }).waitFor();
  await page.waitForTimeout(1_500);
  await page.locator(".fy-modes").getByRole("button", { name: "Compare" }).click();
  await page.getByText("Compare needs a Git project").waitFor();
  assert.equal(await mode(page), "One");
  await clearDraft(page);
});

await check("home stays balanced in every combination of its switches", {}, async (page) => {
  await home(page);
  const CARDS = ["cardInbox", "cardResume", "cardBars", "cardTrends", "cardLoops", "cardNotes"];
  const wrong = [];
  for (const cards of [[], ["cardInbox"], ["cardInbox", "cardResume"], ["cardInbox", "cardResume", "cardBars"], CARDS]) {
    for (const askBar of [true, false]) {
      for (const insight of [true, false]) {
        for (const greeting of [true, false]) {
          const features = { askBar, insight, greeting, ...Object.fromEntries(CARDS.map((id) => [id, cards.includes(id)])) };
          await page.evaluate(
            ([config]) => {
              localStorage.setItem("foyer:config:v1", JSON.stringify(config));
              dispatchEvent(new StorageEvent("storage", { key: "foyer:config:v1" }));
            },
            [{ ...BASE, features }],
          );
          await page.waitForTimeout(130);
          const found = await page.evaluate(() => {
            const around = (elements) => {
              const boxes = elements.map((element) => element.getBoundingClientRect()).filter(({ width }) => width > 0);
              if (boxes.length === 0) return null;
              const [left, top] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top))];
              const [right, bottom] = [Math.max(...boxes.map((box) => box.right)), Math.max(...boxes.map((box) => box.bottom))];
              return { middle: (left + right) / 2, top, bottom, width: right - left };
            };
            const all = (selector) => [...document.querySelectorAll(selector)];
            const overlay = document.querySelector("[data-chat-composer-overlay]");
            return {
              area: around([overlay]),
              composer: around(all("[data-chat-composer-form]").slice(0, 1)),
              row: around(all(".fy-strip > *")),
              cards: around(all(".fy-column")),
              hero: around(all(".fy-hero > *")),
              spills: overlay.scrollWidth > overlay.clientWidth + 1,
            };
          });
          const { area, composer, row, hero } = found;
          const problems = [];
          for (const part of ["row", "cards", "hero"]) {
            if (found[part] && Math.abs(found[part].middle - composer.middle) > 6) problems.push(`${part} is off centre`);
          }
          if (cards.length === 0) {
            const middle = (hero.top + (row ?? composer).bottom) / 2;
            const place = (middle - area.top) / (area.bottom - area.top);
            if (place < 0.36 || place > 0.58) problems.push(`the group sits at ${Math.round(place * 100)}% of the height`);
            if (row && row.top - composer.bottom > 110) problems.push("the row is far from the composer");
          }
          if (found.spills) problems.push("something runs off the side");
          if (problems.length > 0) wrong.push(`${JSON.stringify({ cards: cards.length, askBar, insight, greeting })}: ${problems.join(", ")}`);
        }
      }
    }
  }
  assert.deepEqual(wrong, []);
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
  // The note it comes from is read from the disk, and until then a suggestion stands there.
  await page.locator(".fy-step", { hasText: /^Check this weekend’s exhibition dates/ }).waitFor();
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
  await page.locator(".fy-step", { hasText: "exhibition dates" }).waitFor();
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
  assert.ok(await page.getByRole("button", { name: "Compare" }).isDisabled());
});

await check("artifacts are the pages a thread made, and never the files it edited", {}, async (page) => {
  await openThread(page, "Write the gallery guide");
  const button = page.locator('.fy-header-pill[title="Artifacts"]');
  const panel = page.locator(".fy-popover:popover-open");
  await button.locator("em").waitFor();
  await button.click();
  // The thread also wrote guide.md and notes.md.
  await panel.locator("li").first().waitFor();
  assert.deepEqual(await panel.locator("li strong").allTextContents(), ["report.html", "Opening hours"]);
  await panel.getByRole("button", { name: /Opening hours/ }).click();
  const viewer = page.getByRole("dialog").locator("iframe").contentFrame();
  await viewer.getByText("Thursday to Sunday").waitFor();
  await shoot(page, "artifact-page");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await button.click();
  await panel.getByRole("button", { name: /report\.html/ }).click();
  await page.locator("iframe:visible").last().contentFrame().getByText("Visitor report").waitFor();
  await shoot(page, "artifact-file");
});

const activity = (page) => page.locator(".fy-activity");
const activityTab = (page, name) => activity(page).locator(".fy-segmented button", { hasText: name }).click();
const opened = (tab) => ({ storage: { "foyer:activity:v1": JSON.stringify({ open: true, tab, follow: true }) } });
const logRows = async (page) =>
  (await activity(page).locator("li").allInnerTexts()).map((text) =>
    text.split("\n").filter((line) => line && !line.includes(" · ")).join(" "),
  );

const answers = () => prompts().filter((text) => text.startsWith("ANSWER "));
const waitForAnswer = async (seen) => {
  for (let attempt = 0; attempt < 60 && answers().length <= seen; attempt += 1) await new Promise((resolve) => setTimeout(resolve, 250));
  assert.equal(answers().length, seen + 1, "The agent never got its answer.");
  return JSON.parse(answers().at(-1).slice(7)).content;
};

await check("a note goes along with the answer that is picked, and only then", {}, async (page) => {
  let seen = answers().length;
  startThread("paper-shop", "Pick a paper", "[ask] Pick a paper");
  await openThread(page, "Pick a paper");
  await page.locator(".fy-note button", { hasText: "Add a note" }).click();
  const note = page.getByLabel("Note to send with your answer");
  // The digits pick an answer everywhere but in here.
  await note.fill("only 2 sheets, 1 per visitor");
  await note.press("3");
  await shoot(page, "answer-note");
  assert.equal(answers().length, seen);
  await page.getByRole("button", { name: /^Bamboo/ }).click();
  const { paper, paper_other: other } = await waitForAnswer(seen);
  assert.equal(`${paper ?? ""}|${other}`, "|Bamboo\n\nonly 2 sheets, 1 per visitor3");

  seen += 1;
  await page.locator(".fy-note").waitFor({ state: "detached" });
  await send(page, "[ask] Ask once more");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Hemp/ }).click();
  assert.equal((await waitForAnswer(seen)).paper, "Hemp");

  // This agent takes no text beside several answers, so there is no note to lose.
  seen += 1;
  await page.locator(".fy-note").waitFor({ state: "detached" });
  await send(page, "[several] Ask for more than one");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Cotton/ }).click();
  assert.equal(await page.locator(".fy-note").count(), 0);
  await page.getByRole("button", { name: /^Hemp/ }).click();
  for (const label of ["Next", "Submit"]) {
    await page.locator("[data-chat-composer-form]").getByRole("button", { name: label }).click();
  }
  assert.deepEqual((await waitForAnswer(seen)).paper, ["Cotton", "Hemp"]);

  // Text typed before the pick is no answer any more, and T3 keeps it for later.
  seen += 1;
  await page.locator(".fy-note").waitFor({ state: "detached" });
  await send(page, "[ask] Ask a last time");
  await page.keyboard.press("Enter");
  await page.locator(".fy-note button", { hasText: "Add a note" }).waitFor();
  await send(page, "Something else I typed");
  await page.locator(".fy-note button", { hasText: "Add a note" }).click();
  await note.fill("matte");
  await page.getByRole("button", { name: /^Bamboo/ }).click();
  assert.equal((await waitForAnswer(seen)).paper_other, "Bamboo\n\nmatte");
  await composer(page).getByText("Something else I typed").waitFor();
  await clearDraft(page);
});

await check("a question in plain text is listed until it is answered or put aside", {}, async (page) => {
  startThread("trail-notes", "Route colours", "[written] Choose the route colours");
  startThread("trail-notes", "Bench list", "[written] List the benches");
  const waiting = async () => {
    await home(page);
    const card = page.locator('[data-card="inbox"]');
    const all = card.getByRole("button", { name: /^Show all/ });
    if (await all.isVisible()) await all.click();
    return card;
  };
  const row = (panel, title) => panel.locator("li", { hasText: title });
  await page.waitForTimeout(3_000);
  let panel = await waiting();
  await row(panel, "Route colours").getByText("Should the short route be blue or green?").waitFor();
  assert.match(await row(panel, "Route colours").innerText(), /Question/);
  await row(panel, "Bench list").waitFor();
  await shoot(page, "written-question");
  await row(panel, "Bench list").getByRole("button", { name: "Not a question for me" }).click();
  await row(panel, "Bench list").waitFor({ state: "detached" });
  await row(panel, "Route colours").getByRole("button", { name: "Reply" }).click();
  await send(page, "Blue, please");
  await page.keyboard.press("Enter");
  await waitForPrompt((text) => text.includes("Blue, please"));
  await page.waitForTimeout(1_500);
  panel = await waiting();
  assert.equal(await row(panel, "Route colours").count(), 0);
  // Put aside means put aside, after a reload too.
  await page.reload();
  await page.waitForTimeout(3_000);
  panel = await waiting();
  assert.equal(await row(panel, "Bench list").count(), 0);
  // No thread that ended with a plain statement is on the list.
  assert.equal(await row(panel, "Museum map filters").count(), 0);
});

await check("decisions are what was answered in this project, and nothing of another", {}, async (page) => {
  const panel = page.locator(".fy-popover:popover-open");
  const pill = page.locator('.fy-header-pill[title="Decisions"]');
  const reopen = async () => {
    if (await panel.isVisible()) await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await pill.click();
    await panel.waitFor();
  };
  const answer = async (folder, title, label) => {
    const seen = answers().length;
    startThread(folder, title, "[ask] Choose the paper");
    await openThread(page, title);
    await page.getByRole("button", { name: new RegExp(`^${label}`) }).click();
    await waitForAnswer(seen);
  };
  await answer("trail-notes", "Trail signs", "Hemp");
  await answer("trail-notes", "Trail map", "Cotton");
  await answer("gallery-guide", "Gallery cards", "Bamboo");
  startThread("gallery-guide", "Gallery flyer", "[ask] Choose the paper");
  startThread("gallery-guide", "Gallery sign", "[written] Choose the colours");

  // The thread on screen shows its answer at once, and what is open comes first.
  await page.locator('.fy-header-pill[title="Decisions"] em', { hasText: "1" }).waitFor();
  await reopen();
  const rows = panel.locator(".fy-decisions li");
  await rows.filter({ hasText: "Bamboo" }).waitFor();
  await page.waitForTimeout(1_500);
  await shoot(page, "decisions");
  assert.match(await panel.locator("h2").innerText(), /Gallery Guide/);
  assert.match(await panel.locator(".fy-rows li").first().innerText(), /Gallery flyer[\s\S]*Open · Answer/);
  let text = await panel.innerText();
  assert.ok(!/Hemp|Cotton|Trail|Publish the price list|Gallery sign/.test(text), text);

  // Threads that were never opened in this window are read as well, and one click goes to the source.
  await page.evaluate(() => localStorage.removeItem("foyer:decisions:v2"));
  await page.keyboard.press("Escape");
  await openThread(page, "Packing list");
  await page.reload();
  await page.waitForTimeout(1_500);
  await reopen();
  await rows.filter({ hasText: "Hemp" }).waitFor({ timeout: 30_000 });
  await rows.filter({ hasText: "Cotton" }).waitFor();
  await panel.getByText(/^Reading/).waitFor({ state: "detached", timeout: 30_000 });
  text = await panel.innerText();
  assert.ok(!/Bamboo|Gallery|may be missing/.test(text), text);
  await rows.filter({ hasText: "Hemp" }).getByRole("button").click();
  await page.locator("[data-chat-header]", { hasText: "Trail signs" }).waitFor();
  // Reading a thread for this must not count as the person having read it.
  assert.equal(await panel.count(), 0);
});

await check("a decision can be saved from a message, and stays until it is removed", {}, async (page) => {
  startThread("gallery-guide", "Frame the prints", "Look at the frames");
  await openThread(page, "Frame the prints");
  // T3 folds a message from the command line as an agent's, so this one is typed.
  await send(page, "We frame every print in oak.");
  await page.keyboard.press("Enter");
  await waitForPrompt((prompt) => prompt.includes("every print in oak"));
  await page.waitForTimeout(2_500);
  const panel = page.locator(".fy-popover:popover-open");
  const mine = page.locator('[data-message-role="user"]').last();
  const reply = page.locator('[data-message-id]:not([data-message-role="user"])', { has: page.getByRole("button", { name: "Copy message" }) }).last();
  await reply.waitFor({ state: "attached", timeout: 20_000 });

  // A short message of your own is taken as it is.
  await mine.hover();
  await mine.getByRole("button", { name: "Save as decision" }).click();
  const text = panel.getByLabel("What was decided?");
  assert.equal(await text.inputValue(), "We frame every print in oak.");
  await shoot(page, "save-decision");
  await text.press("Enter");
  await panel.waitFor({ state: "detached" }).catch(() => {});
  assert.equal(await panel.count(), 0);
  const again = mine.getByRole("button", { name: "Saved decision" });
  await again.waitFor({ state: "attached" });
  // A second press closes it, by mouse and by keyboard, and leaves nothing open that would take the next Escape.
  await again.click();
  await text.waitFor();
  await again.click();
  await text.waitFor({ state: "detached" });
  await again.press("Enter");
  await text.waitFor();
  await again.focus();
  await page.keyboard.press("Enter");
  await text.waitFor({ state: "detached" });
  assert.equal(await panel.count(), 0);

  // From a reply, the selected words count. Typing survives a click elsewhere.
  await reply.evaluate((row) => {
    const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && !node.textContent.includes("checked the project")) node = walker.nextNode();
    const range = document.createRange();
    const from = node.textContent.indexOf("checked the project");
    range.setStart(node, from);
    range.setEnd(node, from + "checked the project".length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  // T3's bar for selected words lies over the buttons under a last line, so it has the button too.
  const bar = page.getByRole("toolbar", { name: "Selection actions" });
  await bar.getByRole("button", { name: "Save as decision" }).waitFor();
  await shoot(page, "save-selection");
  await bar.getByRole("button", { name: "Save as decision" }).click();
  assert.equal(await text.inputValue(), "checked the project");
  assert.equal(await bar.count(), 0);
  await text.fill("The project is checked before each print");
  await page.mouse.click(700, 700);
  await reply.hover();
  await reply.getByRole("button", { name: "Save as decision" }).click();
  assert.equal(await text.inputValue(), "The project is checked before each print");
  await panel.getByRole("button", { name: "Save", exact: true }).click();

  // Both are in the panel, also after a reload and in no other project.
  await page.reload();
  await page.waitForTimeout(1_500);
  await page.locator('.fy-header-pill[title="Decisions"]').click();
  const rows = panel.locator(".fy-decisions li");
  const oak = rows.filter({ hasText: "oak" });
  await oak.filter({ hasText: "Saved from your message" }).waitFor();
  await rows.filter({ hasText: "checked before each print" }).filter({ hasText: "Saved from an agent’s message" }).waitFor();
  await page.waitForTimeout(800);
  await shoot(page, "saved-decisions");
  const wide = await oak.evaluate((row) => row.firstElementChild.clientWidth / row.clientWidth);
  assert.ok(wide > 0.8, `The text only gets ${Math.round(wide * 100)}% of its row`);
  await oak.getByRole("button", { name: "Remove this decision" }).dblclick();
  await page.waitForTimeout(200);
  assert.equal(await oak.count(), 1, "A double click must not remove it");
  await shoot(page, "remove-decision");
  await oak.getByRole("button", { name: "Remove", exact: true }).click();
  await oak.waitFor({ state: "detached" });
  await page.keyboard.press("Escape");
  await openThread(page, "Packing list");
  await page.locator('.fy-header-pill[title="Decisions"]').click();
  await page.waitForTimeout(500);
  assert.equal(await rows.filter({ hasText: "each print" }).count(), 0);
  await page.keyboard.press("Escape");

  // Its own backup, apart from the settings.
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Backup" }).click();
  const row = page.locator(".fy-setting, .fy-settings-panel > *", { hasText: "Decisions you saved from messages" }).first();
  const [file] = await Promise.all([page.waitForEvent("download"), row.getByRole("button", { name: "Export" }).click()]);
  const kept = JSON.parse(FS.readFileSync(await file.path(), "utf8"));
  assert.deepEqual(kept.map(({ text: words, by }) => [words, by]), [["The project is checked before each print", "agent"]]);
  // The wrong one of the two imports must not reset the settings.
  await page.getByRole("tabpanel").locator('input[type="file"]').first().setInputFiles({ name: "d.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(kept)) });
  await page.locator(".fy-toasts", { hasText: "no Foyer settings in it" }).waitFor();
  const layer = await page.locator(".fy-toasts").evaluate((node) => node.matches(":popover-open"));
  assert.ok(layer, "The message lies behind the dialog");
  // A decision whose project is gone is still listed here, and can go to another one.
  await page.evaluate(() => {
    const [entry] = JSON.parse(localStorage.getItem("foyer:decisions:saved:v1"));
    const lost = { ...entry, key: "x:y:z", projectRef: "x:gone", project: "x:gone", projectTitle: "Old shop", environmentId: "x", threadId: "y", text: "Close on Mondays" };
    localStorage.setItem("foyer:decisions:saved:v1", JSON.stringify([entry, lost, { from: "a later version" }]));
    dispatchEvent(new StorageEvent("storage", { key: "foyer:decisions:saved:v1" }));
  });
  const lost = page.locator(".fy-lost");
  await lost.locator("summary").click();
  await lost.getByText("Close on Mondays").waitFor();
  await shoot(page, "lost-decision");
  await lost.locator("select").selectOption({ label: "Paper Shop" });
  await lost.waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("foyer:decisions:saved:v1")).map(({ projectTitle, from }) => projectTitle ?? from)), ["Gallery Guide", "Paper Shop", "a later version"]);
  await page.evaluate(() => localStorage.removeItem("foyer:decisions:saved:v1"));
  await page.reload();
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Backup" }).click();
  await row.locator('input[type="file"]').setInputFiles({ name: "d.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(kept)) });
  await page.locator(".fy-toasts", { hasText: "Read 1 decision" }).waitFor();
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("foyer:decisions:saved:v1")).length), 1);
});

await check("context finds the guides in every folder of the project", {}, async (page) => {
  const root = `${labFolder}/paper-shop`;
  const files = ["web/README.md", "web/AGENTS.md", "api/docs/README.md", "api/CLAUDE.md", "GEMINI.md", "web/node_modules/left-pad/README.md", "web/src/readme-parser.ts"];
  for (const file of files) {
    FS.mkdirSync(Path.dirname(`${root}/${file}`), { recursive: true });
    FS.writeFileSync(`${root}/${file}`, `# Guide of ${file}\n`);
  }
  await openThread(page, "Publish the price list");
  await page.locator('.fy-header-pill[title="Context"]').click();
  const panel = page.locator(".fy-popover:popover-open");
  await panel.locator(".fy-guides", { hasText: "web" }).locator("li", { hasText: "AGENTS.md" }).waitFor({ timeout: 20_000 });
  await panel.getByText("Looking for guides").waitFor({ state: "detached" });
  await shoot(page, "context");
  // The notes from the notes folder are listed as well, and have no path here.
  const listed = () => panel.locator(".fy-files button").evaluateAll((all) => all.map((button) => button.title).filter(Boolean));
  assert.deepEqual(await listed(),["AGENTS.md", "GEMINI.md", "README.md", "api/CLAUDE.md", "api/docs/README.md", "web/AGENTS.md", "web/README.md"]);
  await panel.locator('button[title="api/docs/README.md"]').click();
  await page.getByRole("dialog").getByText("Guide of api/docs/README.md").waitFor();
  await page.keyboard.press("Escape");

  // T3 gives 200 files for a search. With more than that, the guides at the top of each repository must not be the ones left out.
  const repositories = Array.from({ length: 45 }, (_, index) => `repo-${String(index).padStart(2, "0")}`);
  for (const name of repositories) {
    const folder = `${labFolder}/trail-notes/${name}`;
    FS.mkdirSync(`${folder}/.git`, { recursive: true });
    FS.writeFileSync(`${folder}/README.md`, `# ${name}\n`);
    for (let part = 0; part < 6; part += 1) {
      FS.mkdirSync(`${folder}/a/part-${part}`, { recursive: true });
      FS.writeFileSync(`${folder}/a/part-${part}/README.md`, "# Part\n");
    }
  }
  await openThread(page, "Packing list");
  await page.reload();
  await page.locator('.fy-header-pill[title="Context"]').click();
  await panel.getByPlaceholder(/^Search \d+ guides/).waitFor({ timeout: 20_000 });
  await panel.getByText("Looking for guides").waitFor({ state: "detached" });
  await page.waitForTimeout(1_000);
  await shoot(page, "context-many");
  const all = await listed();
  assert.deepEqual(repositories.filter((name) => !all.includes(`${name}/README.md`)), []);
  await panel.getByLabel("Search guides").fill("repo-07/readme");
  assert.deepEqual(await listed(), ["repo-07/README.md"]);
});

await check("a guide shows its pictures, tables and links as T3 draws the file", {}, async (page) => {
  // A thread of its own, because another check opens a file beside the chat and that leaves less room in the header.
  startThread("gallery-guide", "Visiting hours", "Read the visiting guide");
  await openThread(page, "Visiting hours");
  await page.locator('.fy-header-pill[title="Context"]').click();
  await page.locator(".fy-popover:popover-open").locator('button[title="docs/README.md"]').click({ timeout: 20_000 });
  const guide = page.locator("dialog.fy-dialog");
  // A placeholder has the same alt text, so the size of the picture itself is what counts.
  const loaded = () => guide.locator("img").evaluateAll((all) => all.map((picture) => `${picture.alt} ${picture.naturalWidth}`));
  await page.waitForFunction(() => [...document.querySelectorAll("dialog.fy-dialog img")].filter((picture) => picture.naturalWidth === 640).length === 2, undefined, { timeout: 20_000 });
  assert.deepEqual(await loaded(), ["Map of the ground floor 640", "Small map 640"]);
  await shoot(page, "guide");
  const text = await guide.innerText();
  assert.ok(!/unavailable|owner: Ada|<table|<kbd/.test(text), text);
  assert.equal(await guide.locator("table").count(), 2);
  assert.equal(await guide.locator("kbd").count(), 1);
  assert.deepEqual(await guide.locator('input[type="checkbox"]').evaluateAll((all) => all.map((box) => box.checked)), [true, false]);

  // A link to a heading scrolls there and leaves the address alone, where the desktop app keeps its page.
  const address = page.url();
  await guide.getByRole("link", { name: "the rooms" }).click();
  await page.waitForFunction(() => document.querySelector("dialog.fy-dialog .fy-dialog-body").scrollTop > 100);
  assert.ok(await guide.getByRole("heading", { name: "Rooms" }).evaluate((heading) => heading.getBoundingClientRect().top < innerHeight / 2));
  assert.equal(page.url(), address);
  await guide.locator(".fy-dialog-body").evaluate((body) => body.scrollTo(0, 0));

  // A link to another document opens it in the same place, and Back returns.
  await guide.getByRole("link", { name: "the project's own page" }).click();
  await guide.getByText("A demo project.").waitFor();
  assert.match(await guide.locator(".fy-document-top").innerText(), /gallery-guide\/README\.md$/);
  await guide.getByRole("button", { name: "Back" }).click();
  await guide.getByRole("heading", { name: "Visiting guide" }).waitFor();

  // T3 makes a picture large in a layer of its own. Escape closes that first, and the guide with the next press.
  await page.waitForFunction(() => document.querySelector('dialog.fy-dialog img[alt="Map of the ground floor"]')?.naturalWidth === 640);
  await guide.locator('img[alt="Map of the ground floor"]').first().click();
  const large = guide.locator('[role="dialog"]');
  await large.waitFor();
  assert.ok((await large.boundingBox()).width > 600, "The large picture is not on screen");
  await page.keyboard.press("Escape");
  await large.waitFor({ state: "detached" });
  assert.ok(await guide.isVisible(), "Escape closed the guide with the picture");
  await page.keyboard.press("Escape");
  await guide.waitFor({ state: "detached" });
});

await check("two agents on one file are named, and a file of one agent is not", {}, async (page) => {
  startThread("gallery-guide", "Festival programme", "Read the programme");
  await openThread(page, "Festival programme");
  await send(page, "[team] Write the programme");
  await page.keyboard.press("Enter");
  const pill = page.locator(".fy-clash");
  await pill.waitFor({ timeout: 30_000 });
  await page.locator(".fy-toasts", { hasText: "programme.md" }).waitFor();
  await pill.click();
  const panel = page.locator(".fy-popover:popover-open");
  await panel.getByText("The first half, then The second half").waitFor();
  assert.equal(await panel.locator("li").count(), 1);
  await shoot(page, "same-file");
  await page.keyboard.press("Escape");
  await openThread(page, "Packing list");
  await pill.waitFor({ state: "detached" });
});

await check("a box on a picture adds the cut-out and the note to the message", {}, async (page) => {
  startThread("gallery-guide", "Floor plan", "[picture] Draw the floor plan");
  await openThread(page, "Floor plan");
  const picture = page.locator('img[alt="Floor plan"]').first();
  await picture.waitFor();
  await page.waitForTimeout(500);
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark[open]").waitFor();
  const { x, y, width, height } = await picture.boundingBox();
  await page.mouse.move(x + width * 0.7, y + height * 0.3);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.9, y + height * 0.7, { steps: 6 });
  await page.mouse.up();
  await page.getByLabel("What should change here?").fill("Make this wall red");
  await shoot(page, "mark-note");
  await page.getByRole("button", { name: "Add to message" }).click();
  await page.locator(".fy-mark").waitFor({ state: "detached" });
  await page.waitForTimeout(800);
  await shoot(page, "mark-added");
  await page.keyboard.press("Enter");
  const got = await waitForPrompt((text) => text.includes("Make this wall red"));
  assert.match(got, /Floor plan, box at 28\d, 7\d, size 8\d × 9\d in 400 × 240/);

  // The picture has the box in the middle, with a little of what is around it.
  const cut = await waitForPrompt((text) => text.startsWith("PICTURE "));
  const [size, middle] = await page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const pen = canvas.getContext("2d");
    pen.drawImage(image, 0, 0);
    return [[image.width, image.height], [...pen.getImageData(image.width >> 1, image.height >> 1, 1, 1).data]];
  }, cut.slice(8));
  assert.ok(size[0] > 130 && size[0] < 200 && size[1] > 150 && size[1] < 220, `The cut-out is ${size}`);
  assert.ok(middle[0] > 200 && middle[2] < 90, `The middle of the cut-out is ${middle}`);

  // T3 closes an enlarged picture on a press outside it, and a box over it must not count as one.
  await picture.click();
  const enlarged = page.getByRole("dialog").locator("img").first();
  await enlarged.waitFor();
  await page.waitForTimeout(500);
  // The desktop app keeps the address behind a #, and this browser does not.
  const address = await page.evaluate(() => {
    const path = location.pathname;
    // Straight from the prototype, because T3's router listens to the usual call and would leave the thread.
    History.prototype.replaceState.call(history, history.state, "", `/#${path}`);
    return path;
  });
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark[open]").waitFor();
  await page.evaluate((path) => History.prototype.replaceState.call(history, history.state, "", path), address);
  const large = await enlarged.boundingBox();
  // Where the small picture lies behind the large one, the large one is meant.
  await page.mouse.move(large.x + large.width * 0.1, large.y + large.height * 0.02);
  await page.mouse.down();
  await page.mouse.move(large.x + large.width * 0.3, large.y + large.height * 0.1, { steps: 6 });
  await page.mouse.up();
  await page.getByLabel("What should change here?").fill("Paint this one green");
  await shoot(page, "mark-enlarged");
  await page.getByRole("button", { name: "Add to message" }).click();
  await page.locator(".fy-mark").waitFor({ state: "detached" });
  assert.ok(await enlarged.isVisible(), "The box closed the picture under it");
  await page.keyboard.press("Escape");
  await enlarged.waitFor({ state: "detached" });
  await composer(page).getByText("Paint this one green").waitFor();
  await composer(page).click();
  await page.keyboard.press("Enter");
  assert.match(await waitForPrompt((text) => text.includes("Paint this one green")), /box at (39|40|41), [3-7], size (79|80|81) × (18|19|20)/);

  // Escape leaves without a trace, and the agent behind it goes on.
  await send(page, "[slow] Go on with the plan");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /^Stop/ }).first().waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark[open]").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".fy-mark").waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^Stop/ }).first().waitFor();
});

/** One page with a red half and a green half, as small as a PDF can be. */
const twoHalves = () => {
  const drawing = "1 0 0 rg 0 0 200 300 re f 0 0.6 0 rg 200 0 200 300 re f";
  const parts = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 4 0 R >>",
    `<< /Length ${drawing.length} >>\nstream\n${drawing}\nendstream`,
  ];
  let text = "%PDF-1.4\n";
  const places = parts.map((part, index) => {
    const at = text.length;
    text += `${index + 1} 0 obj\n${part}\nendobj\n`;
    return `${String(at).padStart(10, "0")} 00000 n \n`;
  });
  return `${text}xref\n0 5\n0000000000 65535 f \n${places.join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${text.length}\n%%EOF\n`;
};

await check("a box on a PDF sends that part of its page", { width: 1_700, ...opened("tree") }, async (page) => {
  FS.writeFileSync(`${labFolder}/gallery-guide/halves.pdf`, twoHalves());
  startThread("gallery-guide", "Look at the halves", "Look at the halves");
  await openThread(page, "Look at the halves");
  await activity(page).locator('button[data-path="halves.pdf"]').click();
  const sheet = page.locator("[data-workspace-area='panel'] canvas").first();
  await sheet.waitFor();
  await page.waitForTimeout(1_500);
  const { x, y, width, height } = await sheet.boundingBox();
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark[open]").waitFor();
  await page.mouse.move(x + width * 0.7, y + height * 0.3);
  await page.mouse.down();
  await page.mouse.move(x + width * 0.9, y + height * 0.6, { steps: 6 });
  await page.mouse.up();
  await page.getByLabel("What should change here?").fill("Print this half in blue");
  await shoot(page, "mark-pdf");
  await page.getByRole("button", { name: "Add to message" }).click();
  await page.locator(".fy-mark").waitFor({ state: "detached" });
  await page.waitForTimeout(800);
  const before = prompts().length;
  await composer(page).click();
  await page.keyboard.press("Enter");
  const text = await waitForPrompt((line) => line.includes("Print this half in blue"));
  assert.match(text, /halves\.pdf/);
  await waitForPrompt((line) => prompts().length > before && line.startsWith("PICTURE "));
  const [red, green] = await page.evaluate(async (address) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const pen = canvas.getContext("2d");
    pen.drawImage(image, 0, 0);
    return pen.getImageData(image.width >> 1, image.height >> 1, 1, 1).data;
  }, prompts().findLast((line) => line.startsWith("PICTURE ")).slice(8)).then((data) => [data[0], data[1]]);
  assert.ok(green > 100 && red < 90, `The middle of the cut-out is ${red}, ${green}`);
});

await check("changes in a document can be kept or undone one at a time", { width: 1_700, storage: { "t3code.renderMarkdown": "true" } }, async (page) => {
  const file = `${labFolder}/gallery-guide/leaflet.md`;
  startThread("gallery-guide", "Print the leaflet", "[leaflet] Update the leaflet");
  await openThread(page, "Print the leaflet");
  await page.waitForTimeout(2_500);
  await page.keyboard.press("ControlOrMeta+Alt+KeyY");
  await activityTab(page, "Touched");
  await activity(page).locator(".fy-act-row", { hasText: "leaflet.md" }).getByText("leaflet.md").first().click();
  await activity(page).locator("li button", { hasText: "leaflet.md" }).first().click();
  const bar = page.locator(".fy-changes");
  await bar.getByText("1 of 2").waitFor({ timeout: 15_000 });
  assert.equal(await bar.locator("ins").innerText(), "Bring a hat and water.");
  await shoot(page, "document-changes");
  await bar.getByRole("button", { name: "Next change" }).click();
  assert.equal(await bar.locator("del").innerText(), "Open Monday to Friday.");
  await bar.getByRole("button", { name: "Undo" }).click();
  await bar.getByText("Undone").waitFor();
  const text = () => FS.readFileSync(file, "utf8");
  assert.match(text(), /Open Monday to Friday\.[\s\S]*Bring a hat and water\./);
  await bar.getByRole("button", { name: "Put it back" }).click();
  await bar.getByRole("button", { name: "Undo" }).waitFor();
  assert.match(text(), /Open \*\*Thursday\*\* to Sunday\./);
  await bar.getByRole("button", { name: "Keep", exact: true }).click();
  await bar.getByText("Bring a hat and water.").first().waitFor();
  // Someone else saves the file. T3 may not have noticed yet, and nothing may be lost.
  FS.writeFileSync(file, `${text()}A line from another agent.\n`);
  await bar.getByRole("button", { name: "Undo" }).click();
  await page.waitForTimeout(1_500);
  assert.match(text(), /A line from another agent\./);
});

await check(
  "the parts for agents' work go away with their switches",
  {
    width: 1_700,
    storage: { "t3code.renderMarkdown": "true" },
    config: {
      ...BASE,
      features: Object.fromEntries(
        ["answerNotes", "boxComments", "headerUsage", "clashWarnings", "writtenQuestions", "documentChanges"].map((id) => [id, false]),
      ),
    },
  },
  async (page) => {
    startThread("paper-shop", "Quiet question", "[ask] Pick a paper");
    startThread("trail-notes", "Quiet colours", "[written] Choose the route colours");
    await openThread(page, "Quiet question");
    await page.getByRole("button", { name: /^Hemp/ }).waitFor();
    assert.equal(await page.locator(".fy-note, .fy-header-pill[title='Cache and tokens'], [title^='Mark a place']").count(), 0);
    await page.getByRole("button", { name: /^Hemp/ }).click();
    await page.keyboard.press("ControlOrMeta+Alt+KeyX");
    await page.waitForTimeout(300);
    assert.equal(await page.locator(".fy-mark").count(), 0);

    startThread("gallery-guide", "Quiet team", "Read the programme");
    await openThread(page, "Quiet team");
    await send(page, "[team] Write the programme");
    await page.keyboard.press("Enter");
    await waitForPrompt((text) => text.includes("[half second]"));
    await send(page, "[leaflet] Update the leaflet");
    // T3 does not take the key while the message before is still on its way.
    for (let attempt = 0; attempt < 5 && (await composer(page).innerText()).includes("leaflet"); attempt += 1) {
      await page.keyboard.press("Enter");
      await page.waitForTimeout(800);
    }
    await page.waitForTimeout(4_500);
    assert.equal(await page.locator(".fy-clash").count(), 0);
    await page.keyboard.press("ControlOrMeta+Alt+KeyY");
    await activityTab(page, "Log");
    await activity(page).locator("li button", { hasText: "leaflet.md" }).first().click();
    await page.locator("[data-workspace-area='panel']", { hasText: "Stop 1 has a bench." }).waitFor();
    await page.waitForTimeout(1_000);
    assert.equal(await page.locator(".fy-changes").count(), 0);

    await home(page);
    await page.waitForTimeout(3_000);
    assert.equal(await page.locator('[data-card="inbox"] li', { hasText: "Quiet colours" }).count(), 0);
  },
);

await check("the header keeps to one line with every button on", {}, async (page) => {
  startThread("gallery-guide", "A long title for the summer festival programme", "Read the programme");
  await openThread(page, "A long title for the summer");
  await send(page, "[team] Write the programme");
  await page.keyboard.press("Enter");
  await page.locator(".fy-clash").waitFor({ timeout: 30_000 });
  for (const width of [1_440, 1_180, 960, 700, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(500);
    await shoot(page, `header-${width}`);
    const problems = await page.evaluate(() => {
      const header = document.querySelector("[data-chat-header]").getBoundingClientRect();
      const shown = [...document.querySelectorAll("[data-chat-header] :is(.fy-header-pill, .fy-button, h2)")]
        .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 0)
        .map((element) => [element.getAttribute("title") ?? element.ariaLabel ?? "title", element.getBoundingClientRect()]);
      const out = shown.filter(([, box]) => box.top < header.top - 1 || box.bottom > header.bottom + 1 || box.right > innerWidth);
      const over = shown.filter(([, a], index) => shown.some(([, b], other) => other > index && a.left < b.right - 1 && b.left < a.right - 1));
      // The title gives way last. A narrow window only has T3's own buttons beside it.
      const title = document.querySelector("[data-chat-header] h2").getBoundingClientRect().width;
      const squeezed = innerWidth > 700 && title < 90 ? [[`title of ${Math.round(title)} pixels`]] : [];
      return [...out, ...over, ...squeezed].map(([name]) => name);
    });
    assert.deepEqual(problems, [], `At ${width} pixels`);
  }
});

await check("the lists in the header are one group, and the pointer goes from one to the next", {}, async (page) => {
  await openThread(page, "Weekend exhibitions");
  // A number to read, the lists, an action, and last the switch beside T3's own.
  assert.deepEqual(
    await page.locator("[data-chat-header] .fy-header-pill").evaluateAll((pills) => pills.map((pill) => pill.title.split(" ")[0])),
    ["Cache", "Decisions", "Context", "Loops", "Artifacts", "Mark", "Activity"],
  );
  const pill = (name) => page.locator(`.fy-header-pill[title="${name}"]`);
  const heading = () => page.locator(".fy-popover:popover-open h2").first().innerText();
  await pill("Artifacts").hover();
  await page.waitForTimeout(200);
  assert.equal(await page.locator(".fy-popover:popover-open").count(), 0, "A list opened without a click");
  await pill("Artifacts").click();
  assert.match(await heading(), /Artifacts\s*Weekend exhibitions/);
  // A click right after the pointer has opened the next one is no second press.
  await pill("Loops").click();
  await page.waitForTimeout(200);
  assert.match(await heading(), /Loops\s*Gallery Guide/);
  await page.waitForTimeout(400);
  await pill("Loops").click();
  assert.equal(await page.locator(".fy-popover:popover-open").count(), 0);
  // What is typed in one list is not lost to a pointer that passes by.
  await pill("Decisions").click();
  await page.locator(".fy-popover:popover-open").evaluate((panel) => {
    panel.append(document.createElement("textarea"));
    panel.querySelector("textarea").focus();
  });
  await pill("Context").hover();
  await page.waitForTimeout(300);
  assert.match(await heading(), /^Decisions/);
});

await check("cache and tokens show what a thread used", {}, async (page) => {
  await openThread(page, "Weekend exhibitions");
  await page.locator('.fy-header-pill[title="Cache and tokens"]').click();
  const panel = page.locator(".fy-popover:popover-open");
  await panel.getByText("This agent does not say how long its cache lasts.").waitFor();
  assert.deepEqual(await panel.locator("tbody td").allInnerTexts(), ["7k", "41k", "600"]);
  await shoot(page, "usage");
});

await check("activity shows an agent's files and Git commands while it works", opened("tree"), async (page) => {
  startThread("gallery-guide", "Plan the season", "Plan the season");
  await openThread(page, "Plan the season");
  await activity(page).waitFor();
  await send(page, "[tools] Work on the plans");
  await page.keyboard.press("Enter");
  const row = (path) => activity(page).locator(`button[data-path="${path}"]`);
  await row("README.md").locator(".fy-act", { hasText: "Read" }).waitFor();
  await row("README.md").locator(".fy-act", { hasText: "Edit" }).waitFor();
  // The folders did not exist when the tree was drawn, and they open for the new file by themselves.
  await row("plans/spring/opening.md").locator(".fy-act", { hasText: "Create" }).waitFor();
  assert.equal(await row("plans/spring/opening.md").getAttribute("data-lit"), "");
  await shoot(page, "activity-live");
  await activityTab(page, "Git");
  await activity(page).getByText("git status").waitFor();
  await activityTab(page, "Files");
  await row("plans/spring/opening.md").waitFor({ state: "detached", timeout: 15_000 });
  assert.equal(await row("plans").getAttribute("aria-expanded"), "false");
  // A folder opened by hand stays open.
  await row("plans").click();
  await row("plans/spring").waitFor();
  await activityTab(page, "Log");
  assert.deepEqual(await logRows(page), ["git status", "opening.md Create", "README.md Edit", "README.md Read"]);
  await activityTab(page, "Touched");
  await activity(page).locator(".fy-act-row", { hasText: "README.md" }).locator("button").first().click();
  assert.deepEqual(await logRows(page), ["README.md Edit", "README.md Read"]);
  // Another thread brings its own activity and nothing of this one.
  await openThread(page, "Museum map filters");
  await activity(page).getByText("Nothing yet.").waitFor();
  assert.deepEqual(await logRows(page), []);
});

await check("activity shows work in other folders, under the repository it belongs to", opened("tree"), async (page) => {
  startThread("trail-notes", "Two places at once", "Look around");
  await openThread(page, "Two places at once");
  await activity(page).locator('button[data-path="README.md"]').first().waitFor();
  assert.equal(await activity(page).locator(".fy-act-folder h3").count(), 0, "A title with nothing to tell apart");
  await send(page, "[elsewhere] Draw the poster");
  await page.keyboard.press("Enter");
  const section = (name) => activity(page).locator(".fy-act-folder", { has: page.locator("h3", { hasText: name }) });
  await section("poster-shop").locator('button[data-path="designs/spring/poster.md"]').waitFor({ timeout: 20_000 });
  await section("today").locator('button[data-path="idea.md"]').waitFor();
  await shoot(page, "activity-elsewhere");
  assert.deepEqual(
    await activity(page).locator(".fy-act-folder h3").evaluateAll((titles) => titles.map((title) => title.firstChild.textContent)),
    ["poster-shop", "today", "trail-notes"],
  );
  await activityTab(page, "Log");
  assert.deepEqual(await logRows(page), ["idea.md Create", "poster.md Create", "git status", "README.md Read?"]);
  await activityTab(page, "Files");
  // Followed folders close again, so the file is one click further down by then.
  const file = section("poster-shop").locator('button[data-path="designs/spring/poster.md"]');
  for (const folder of ["designs", "designs/spring"]) {
    const row = section("poster-shop").locator(`button[data-path="${folder}"]`);
    if (!(await file.isVisible())) await row.click();
  }
  await file.click();
  await page.locator("[data-workspace-area='panel']", { hasText: "Spring poster" }).waitFor();
});

await check("activity follows an agent that only looks around, into any folder", opened("tree"), async (page) => {
  startThread("trail-notes", "Look at the runs", "Look around");
  await openThread(page, "Look at the runs");
  await activity(page).locator('button[data-path="README.md"]').first().waitFor();
  await send(page, "[roam] Compare the runs");
  await page.keyboard.press("Enter");
  // A cd inside the project opens that folder.
  await activity(page).locator('button[data-path="maps/old"]').waitFor({ timeout: 20_000 });
  assert.equal(await activity(page).locator('button[data-path="maps"]').getAttribute("data-lit"), "");
  // One that leaves it brings the other folder in, before any file there was named.
  const lab = activity(page).locator(".fy-act-folder", { has: page.locator("h3", { hasText: "arena-lab" }) });
  await lab.locator('button[data-path="runs"]').waitFor({ timeout: 20_000 });
  const file = lab.locator('button[data-path="runs/one/notes.md"]');
  await file.locator(".fy-act", { hasText: "Read?" }).waitFor({ timeout: 20_000 });
  assert.equal(await file.getAttribute("data-lit"), "");
  assert.ok(
    await file.evaluate((row) => {
      const place = row.getBoundingClientRect();
      const view = row.closest(".fy-activity-body").getBoundingClientRect();
      return place.top >= view.top - 1 && place.bottom <= view.bottom + 1;
    }),
    "The file the agent is on is out of sight",
  );
  assert.equal(await activity(page).locator(".fy-act-folder h3", { hasText: "one" }).count(), 0, "A folder inside another got a section");
  await shoot(page, "activity-roam");
  await activityTab(page, "Log");
  assert.deepEqual(await logRows(page), ["notes.md Read?"]);
});

await check("activity marks the file at work, and finds what a script changed", opened("tree"), async (page) => {
  startThread("paper-shop", "Tidy the shop", "Look around");
  await openThread(page, "Tidy the shop");
  const row = (path) => activity(page).locator(`button[data-path="${path}"]`).first();
  await row("README.md").waitFor();
  await send(page, "[tidy] Tidy up");
  await page.keyboard.press("Enter");
  // While the edit runs, its file moves and says so.
  await activity(page).locator('button[data-path="README.md"][data-now]').waitFor({ timeout: 20_000 });
  assert.match(await row("README.md").innerText(), /Editing|Writing/);
  assert.equal(await row("README.md").evaluate((button) => getComputedStyle(button, "::before").animationName), "fy-sweep");
  assert.equal(await activity(page).locator("[data-now]").count(), 1, "More than one file is marked as current");
  await shoot(page, "activity-now");
  // Afterwards it is only lit.
  await row("README.md").locator(".fy-act", { hasText: /^(Edit|Write)$/ }).waitFor({ timeout: 20_000 });
  assert.equal(await row("README.md").getAttribute("data-now"), null);
  assert.equal(await row("README.md").getAttribute("data-lit"), "");
  // Nothing named these two, so Git has to tell.
  await row("AGENTS.md").locator(".fy-act", { hasText: "Changed" }).waitFor({ timeout: 20_000 });
  assert.equal(await row("AGENTS.md").getAttribute("data-lit"), "");
  // Git names a folder of new files as a whole, and it opens to show them.
  await row("made").locator(".fy-act", { hasText: "Changed" }).waitFor();
  await row("made/by-script.md").waitFor();
  await shoot(page, "activity-changed");
  await activityTab(page, "Touched");
  const others = activity(page).locator(".fy-act-others ~ ul li");
  assert.deepEqual((await others.locator("strong").allInnerTexts()).toSorted(), ["AGENTS.md", "made"]);
  assert.match(await others.filter({ hasText: "AGENTS.md" }).innerText(), /Project folder · \+2 −0/);
  await shoot(page, "activity-touched-changed");
  await activityTab(page, "Log");
  assert.ok(!(await logRows(page)).some((line) => /made|AGENTS/.test(line)), "The log names a step that never was");
});

await check("activity reads shell commands, and leaves out what it cannot be sure of", opened("log"), async (page) => {
  await openThread(page, "Museum map filters");
  await send(page, "[shell] Work on the drafts");
  await page.keyboard.press("Enter");
  await activity(page).getByText("git commit").waitFor();
  assert.deepEqual(await logRows(page), [
    "git commit",
    "AGENTS.md Delete?",
    "README.md Read?",
    "final.md Move?",
    "list.md Delete?",
    "list.md Write?",
    "AGENTS.md Read?",
  ]);
  const text = await activity(page).innerText();
  assert.ok(!/private|PRIVATE|no-such-file/.test(text), "Private text or a failed command is on screen");
  await activity(page).locator("button", { hasText: "final.md" }).click();
  await page.locator("[data-workspace-area='panel']", { hasText: "tent" }).waitFor();
  assert.ok(await activity(page).isVisible());
});

await check("activity follows the shortcut and the switch, and fits a narrow window", { storage: { "foyer:activity:v1": "{}" } }, async (page) => {
  await openThread(page, "Packing list");
  assert.equal(await activity(page).count(), 0);
  await page.keyboard.press("ControlOrMeta+Alt+KeyY");
  await activity(page).waitFor();
  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  const button = page.locator('.fy-header-pill[title="Activity"]');
  await button.waitFor();
  await page.waitForTimeout(500);
  assert.equal(await activity(page).count(), 0, "It covers a narrow chat that was just opened");
  await button.click();
  await activity(page).waitFor();
  const form = page.locator("[data-chat-composer-form]:visible").first();
  const [panel, field] = await Promise.all([activity(page).boundingBox(), form.boundingBox()]);
  assert.ok(panel.x >= 0 && panel.x + panel.width <= 390 && panel.y + panel.height <= field.y, "It lies over the composer");
  await shoot(page, "activity-narrow");
  await page.evaluate(
    ([config]) => {
      localStorage.setItem("foyer:config:v1", JSON.stringify(config));
      dispatchEvent(new StorageEvent("storage", { key: "foyer:config:v1" }));
    },
    [{ ...BASE, features: { headerActivity: false } }],
  );
  await activity(page).waitFor({ state: "detached" });
  assert.equal(await button.count(), 0);
  await page.keyboard.press("ControlOrMeta+Alt+KeyY");
  await page.waitForTimeout(300);
  assert.equal(await activity(page).count(), 0);
});

await check("the shortcut and the button go from one waiting thread to the next", {}, async (page) => {
  startThread("trail-notes", "Trail lamp", "[ask] Choose the paper");
  await openThread(page, "Trail lamp");
  await page.getByRole("button", { name: /^Hemp/ }).waitFor();
  const title = () => page.locator("[data-chat-header]").innerText();
  const seen = new Set();
  const button = page.locator('.fy-status [aria-label^="Next waiting thread"]');
  for (let step = 0; step < 2; step += 1) {
    const before = await title();
    if (step === 0) await page.keyboard.press("ControlOrMeta+Alt+KeyJ");
    else await button.click();
    await page.waitForFunction((text) => !document.querySelector("[data-chat-header]").innerText.startsWith(text), before.slice(0, 40));
    await page.waitForTimeout(400);
    seen.add((await title()).replace(/\s+/g, " ").slice(0, 60));
  }
  assert.equal(seen.size, 2, [...seen].join(" | "));
});

await check("a narrow composer has a menu in the app's own style, and Escape in it leaves the agent alone", { width: 1_000 }, async (page) => {
  await openThread(page, "Weekend exhibitions");
  await page.keyboard.press("ControlOrMeta+Alt+KeyY");
  await activity(page).waitFor();
  const menu = page.locator("select.fy-modes");
  await menu.waitFor();
  assert.equal(await menu.evaluate((element) => getComputedStyle(element).appearance), "base-select");
  await send(page, "[slow] Go on for a while");
  await page.keyboard.press("Enter");
  const stop = page.getByRole("button", { name: /^Stop/ }).first();
  await stop.waitFor();
  await menu.click();
  await page.waitForTimeout(300);
  assert.equal(await menu.evaluate((element) => element.matches(":open")), true);
  await shoot(page, "narrow-menu");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1_000);
  assert.equal(await menu.evaluate((element) => element.matches(":open")), false);
  assert.ok(await stop.isVisible(), "Closing the menu stopped the agent");
  await menu.selectOption("swarm");
  assert.equal(await menu.inputValue(), "swarm");

  // In the settings, the same key closes the menu first and the settings after it.
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Projects", exact: true }).click();
  const category = page.locator(".fy-settings select").first();
  await category.click();
  await page.waitForTimeout(300);
  await shoot(page, "settings-menu");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  assert.equal(await category.evaluate((element) => element.matches(":open")), false);
  assert.equal(await page.locator(".fy-settings").count(), 1);
  await page.keyboard.press("Escape");
  await page.locator(".fy-settings").waitFor({ state: "detached" });
});

await check("Escape closes Foyer's layers and never stops the agent behind them", {}, async (page) => {
  await page.locator(".fy-running button", { hasText: "Index new stock" }).click();
  const stop = page.locator("[data-chat-composer-form] button[aria-label*='top' i]").first();
  await stop.waitFor();
  const escape = async () => {
    await page.waitForTimeout(400);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1_200);
  };
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.locator(".fy-settings").waitFor();
  await escape();
  assert.equal(await page.locator(".fy-settings").count(), 0);
  assert.ok(await stop.isVisible(), "Closing the settings stopped the agent");
  await page.locator('.fy-header-pill[title="Loops"]').click();
  await escape();
  assert.equal(await page.locator(".fy-popover:popover-open").count(), 0);
  assert.ok(await stop.isVisible(), "Closing a header panel stopped the agent");
  await page.getByRole("button", { name: "Open Loops" }).click();
  await page.locator(".fy-page").waitFor();
  await escape();
  await page.goBack();
  assert.ok(await stop.isVisible(), "Escape on a Foyer page stopped the agent");
  // In Fleet's quick view the same press goes back to the canvas.
  await page.locator(".fy-nav-item", { hasText: "Fleet" }).click();
  await page.locator("#t3-fleet .node", { hasText: "Index new stock" }).first().click();
  const chat = page.locator("[data-chat-header]", { hasText: "Index new stock" });
  await chat.waitFor();
  await page.waitForTimeout(900);
  await page.evaluate(() => document.activeElement?.blur());
  await escape();
  assert.equal(await page.locator("#t3-fleet .peek-frame:visible").count(), 0);
  assert.equal(await page.locator("#t3-fleet[open]").count(), 1, "The canvas closed as well");
  await escape();
  assert.equal(await page.locator("#t3-fleet[open]").count(), 0);
  assert.ok(await stop.isVisible(), "Closing the quick view stopped the agent");
  // With nothing of Foyer's open, the key belongs to T3 again.
  await composer(page).click();
  await escape();
  await stop.waitFor({ state: "detached", timeout: 5_000 });
});

await check("Escape still cancels a rename in T3's sidebar beside a Foyer page", {}, async (page) => {
  await page.getByRole("button", { name: "Open Loops" }).click();
  await page.locator(".fy-page").waitFor();
  await page.locator("[data-thread-item]", { hasText: "Weekend exhibitions" }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Rename/ }).first().click();
  const field = page.locator("[data-thread-item] input").first();
  await field.waitFor();
  await field.fill("Wrong name");
  await page.keyboard.press("Escape");
  await field.waitFor({ state: "detached", timeout: 3_000 });
  await page.waitForTimeout(500);
  assert.equal(await page.locator("[data-thread-item]", { hasText: "Wrong name" }).count(), 0);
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
  const row = page.locator(".fy-popover:popover-open li", { hasText: "Water the plants" });
  // It belongs to one project, and only that one lists it.
  const listed = [];
  for (const [title, project] of [["Packing list", "Trail Notes"], ["Weekend exhibitions", "Gallery Guide"], ["Publish the price list", "Paper Shop"]]) {
    await openThread(page, title);
    await page.locator('.fy-header-pill[title="Loops"]').click();
    await page.locator(".fy-popover:popover-open").getByText(/At set times|Nothing is scheduled in/).first().waitFor();
    if ((await row.count()) > 0) listed.push(project);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
  }
  assert.equal(listed.length, 1, `Listed in ${listed}`);
  // A page of no project shows all of them, and says where each belongs.
  await page.getByRole("button", { name: "Open Loops" }).click();
  await page.locator('.fy-page .fy-header-pill[title="Loops"]').click();
  await row.waitFor();
  assert.match(await row.innerText(), /At set times · next (at|\w+ \d+)/);
  assert.match(await row.innerText(), new RegExp(listed[0]));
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

await check("a category lists the threads of its projects, and says when another one waits", {}, async (page) => {
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Projects" }).click();
  await page.getByLabel("Category for Gallery Guide").selectOption({ label: "Builds" });
  await page.keyboard.press("Escape");
  await page.reload();
  const category = (name) => page.locator(".fy-categories").getByRole("button", { name, exact: true });
  const rows = page.locator("[data-thread-item]:visible");
  const pressed = (name) => category(name).getAttribute("aria-pressed");
  await rows.filter({ hasText: "Trail Notes" }).first().waitFor();
  const all = await rows.allInnerTexts();
  assert.ok(all.some((row) => row.includes("Trail Notes")) && all.some((row) => row.includes("Gallery Guide")));
  await category("Builds").click();
  await page.waitForTimeout(600);
  const listed = await rows.allInnerTexts();
  assert.ok(listed.length > 0 && listed.every((row) => row.includes("Gallery Guide")), listed.join("\n---\n"));
  // T3 would repeat the filter in a chip of its own.
  assert.equal(await page.getByRole("button", { name: "Show all projects" }).isVisible(), false);
  await page.locator(".fy-category summary", { hasText: "1 project" }).click();
  assert.deepEqual((await page.locator(".fy-category-projects > button").allInnerTexts()).map((name) => name.split("\n").at(-1).trim()), ["Gallery Guide"]);
  await shoot(page, "category");

  // T3 keeps the filter after a reload, and the category has to say so.
  await page.reload();
  await page.locator('.fy-category-dots [aria-label="Builds"][aria-pressed="true"]').waitFor();
  assert.equal(await pressed("All"), "false");

  // The approval in Paper Shop is outside, where T3 stays silent.
  const outside = page.locator(".fy-outside");
  assert.match(await outside.getAttribute("aria-label"), /^\d+ waiting elsewhere$/);
  // Once its project has a category, it says which one, and leads there.
  await category("Fun").click();
  await page.getByRole("button", { name: "Add projects" }).click();
  // All the others, because earlier checks in this lab leave questions behind in any of them.
  const others = page.locator(".fy-picks label", { hasNotText: "Gallery Guide" }).getByRole("checkbox");
  await others.first().waitFor();
  for (let at = 0; at < (await others.count()); at += 1) await others.nth(at).check();
  await page.keyboard.press("Escape");
  await category("Builds").click();
  assert.match(await outside.getAttribute("aria-label"), /^\d+ waiting in Fun$/);
  assert.equal(await category("Fun").getAttribute("data-waiting"), "");
  await outside.click();
  await page.waitForTimeout(600);
  assert.equal(await pressed("Fun"), "true");
  await page.getByRole("button", { name: "Add projects to Fun" }).click();
  await others.first().waitFor();
  for (let at = 0; at < (await others.count()); at += 1) await others.nth(at).uncheck();
  await page.keyboard.press("Escape");
  await category("Builds").click();
  await page.waitForTimeout(600);
  await outside.click();
  await page.waitForTimeout(600);
  assert.equal(await pressed("All"), "true");
  assert.ok((await rows.allInnerTexts()).some((row) => row.includes("Paper Shop")));

  // A thread opened from elsewhere joins the list, and the category stays on. T3's chip says what was added.
  await category("Builds").click();
  await page.locator('[data-card="inbox"] li', { hasText: "Publish the price list" }).getByRole("button").click();
  await page.waitForTimeout(900);
  assert.equal(await pressed("Builds"), "true");
  assert.ok((await rows.allInnerTexts()).some((row) => row.includes("Paper Shop")));
  assert.equal(await page.getByRole("button", { name: "Show all projects" }).isVisible(), true);
  await category("Builds").click();
  await page.waitForTimeout(600);
  assert.ok((await rows.allInnerTexts()).every((row) => row.includes("Gallery Guide")));

  // The same from a category without projects, where T3 cannot show the row of the thread.
  await category("Fun").click();
  await home(page);
  await page.locator('[data-card="inbox"] li', { hasText: "Publish the price list" }).getByRole("button").click();
  await page.waitForTimeout(900);
  await category("Builds").click();
  await page.waitForTimeout(600);
  assert.equal(await pressed("Builds"), "true");
  assert.ok((await rows.allInnerTexts()).every((row) => row.includes("Gallery Guide")));

  // The cross on T3's own chip ends the category as well.
  await home(page);
  await page.locator('[data-card="inbox"] li', { hasText: "Publish the price list" }).getByRole("button").click();
  await page.waitForTimeout(900);
  await page.getByRole("button", { name: "Show all projects" }).click();
  await page.waitForTimeout(600);
  assert.equal(await pressed("All"), "true");
  await category("Builds").click();

  // A project that joins while the category is on brings its threads, and takes them along when it leaves.
  // Both also work while a thread from elsewhere is in the list, which stays there.
  await home(page);
  await page.locator('[data-card="inbox"] li', { hasText: "Publish the price list" }).getByRole("button").click();
  await page.waitForTimeout(900);
  const sort = async (name) => {
    await page.getByRole("button", { name: "Customize Foyer" }).last().click();
    await page.getByRole("tab", { name: "Projects" }).click();
    await page.getByLabel("Category for Trail Notes").selectOption({ label: name });
    await page.keyboard.press("Escape");
    await page.waitForTimeout(600);
    const texts = await rows.allInnerTexts();
    return ["Gallery Guide", "Trail Notes", "Paper Shop"].filter((project) => texts.some((row) => row.includes(project)));
  };
  assert.deepEqual(await sort("Builds"), ["Gallery Guide", "Trail Notes", "Paper Shop"]);
  assert.deepEqual(await sort("Brand"), ["Gallery Guide", "Paper Shop"]);
  assert.equal(await pressed("Builds"), "true");

  // A category without projects shows no threads, and not all of them.
  await category("Fun").click();
  await page.getByText("No projects here yet.").waitFor();
  await shoot(page, "category-empty");
  assert.equal(await rows.count(), 0);
  await category("All").click();
  await page.waitForTimeout(400);
  assert.ok((await rows.count()) > 0);
});

await check("an added wallpaper shows, stays after a reload and can be deleted", {}, async (page) => {
  await home(page);
  const image = Path.resolve(import.meta.dirname, "../../src/assets/wallpapers/orbit.jpg");
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  await page.locator(".fy-wall-picker input[type=file]").setInputFiles(image);
  await page.waitForFunction(() => document.querySelector(".fy-wall img")?.src.startsWith("blob:"));
  await page.reload();
  await page.waitForFunction(() => document.querySelector(".fy-wall img")?.src.startsWith("blob:"));
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Look", exact: true }).click();
  await page.getByRole("button", { name: "Delete orbit" }).click();
  await page.waitForFunction(() => document.querySelector(".fy-wall img")?.src.includes("harbor"));
});

await check("home, pages and chats each have a wallpaper of their own, and Automatic is the theme's", { storage: { "t3code:theme": "foyer-coast" } }, async (page) => {
  const behind = (inside) => page.waitForFunction(([where, name]) => {
    const image = document.querySelector(`${where} .fy-wall img`);
    return name === "" ? !image : image?.src.includes(name);
  }, inside);
  const list = page.locator(".fy-popover:popover-open");
  const choose = async (place, name) => {
    await list.getByRole("group", { name: "Where to show it" }).getByRole("button", { name: place }).click();
    await list.getByRole("button", { name, exact: true }).click();
  };
  await home(page);
  await behind(["main", "coast"]);
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  // Every one there is, and not a few of them.
  for (const name of ["Automatic", "None", "Harbor", "Valley", "Coast", "Orbit", "Mist", "Ridgeline", "Contour"]) await list.getByRole("button", { name, exact: true }).waitFor();
  await choose("Chats", "Harbor");
  await choose("Pages", "Orbit");
  await page.keyboard.press("Escape");
  await behind(["main", "coast"]);
  await openThread(page, "Packing list");
  await behind(["main", "harbor"]);
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  await behind([".fy-page", "orbit"]);
  // Turned off from the list of a chat, the list stays open for another choice.
  await openThread(page, "Packing list");
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  await list.getByRole("button", { name: "None", exact: true }).click();
  await behind(["main", ""]);
  await choose("Chats", "Same as Home");
  await behind(["main", "coast"]);
  await page.reload();
  await behind(["main", "coast"]);
  // A chat that lost its wallpaper keeps the button, and the next one does without it.
  const button = page.locator('[data-chat-header] .fy-header-pill[title="Wallpaper"]');
  await button.click();
  await list.getByRole("button", { name: "None", exact: true }).click();
  await list.waitFor();
  await page.keyboard.press("Escape");
  await openThread(page, "Museum map filters");
  assert.equal(await button.count(), 0);
  // In a small window it is behind the three dots.
  await home(page);
  await page.setViewportSize({ width: 800, height: 800 });
  await page.waitForTimeout(500);
  assert.equal(await button.isVisible(), false);
  await page.locator('[data-chat-header] [aria-label="More"]').click();
  await list.getByRole("button", { name: "Wallpaper" }).click();
  await list.getByRole("button", { name: "Orbit", exact: true }).click();
  await behind(["main", "orbit"]);
});

await check("wallpapers outlive the server that sent them, and hills stand in for a lost one", {}, async (page, context) => {
  await home(page);
  // The photo on screen is copied into the page once the browser has a quiet moment.
  const copied = page.waitForResponse((response) => response.url().includes("valley") && response.request().resourceType() === "fetch");
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  await page.getByRole("button", { name: "Valley", exact: true }).click();
  await copied;
  await page.waitForTimeout(300);
  // The app keeps running in the page while every photo address stops answering.
  await context.route((url) => url.pathname.endsWith(".jpg"), (route) => route.abort());
  await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
  await page.evaluate(() => {
    for (const image of document.querySelectorAll("main .fy-wall img")) image.src = `${image.src}?gone`;
  });
  await page.waitForFunction(() => {
    const image = document.querySelector("main .fy-wall img");
    return image?.src.startsWith("blob:") && image.naturalWidth > 0;
  });
  // A photo that was never on screen has no copy in a published build, and hills stand in for it.
  await page.getByRole("button", { name: "Coast", exact: true }).click();
  await page.locator("main .fy-wall .fy-ridgeline").waitFor();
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

await check("T3's settings menu stays while a category is chosen", {}, async (page) => {
  await page.locator(".fy-categories").getByRole("button", { name: "Builds" }).click();
  await page.waitForFunction(() => !document.querySelector("[data-thread-item]")?.checkVisibility({ visibilityProperty: true }));
  await page.locator(".fy-nav-item", { hasText: "More tools" }).click();
  await page.locator(".fy-nav-item", { hasText: "Scheduled tasks" }).click();
  for (const name of ["General", "Appearance", "Providers"]) {
    await page.getByRole("dialog").getByText(name, { exact: true }).first().waitFor();
  }
});

await check("a category is made, filled and given a new project without leaving the sidebar", {}, async (page) => {
  const category = (name) => page.locator(".fy-categories").getByRole("button", { name, exact: true });
  const panel = page.locator(".fy-popover:popover-open");
  const rows = page.locator("[data-thread-item]:visible");
  await rows.filter({ hasText: "Trail Notes" }).first().waitFor();

  // A name that is taken makes no second one.
  await page.locator(".fy-category-title").click();
  await page.getByRole("menuitem", { name: "New category" }).click();
  await panel.getByLabel("Category name").fill("builds");
  await panel.getByText("There is one with this name already.").waitFor();
  assert.equal(await panel.getByRole("button", { name: "Create" }).isDisabled(), true);
  await panel.getByLabel("Category name").fill("Shops");
  await shoot(page, "category-new");
  await page.keyboard.press("Enter");
  await page.locator('.fy-category-dots [aria-label="Shops"][aria-pressed="true"]').waitFor();
  assert.equal(await rows.count(), 0);

  // Ticking a project brings its threads at once, and the list stays open for the next one.
  await page.getByRole("button", { name: "Add projects" }).click();
  await panel.getByRole("checkbox", { name: "Paper Shop" }).check();
  await rows.filter({ hasText: "Paper Shop" }).first().waitFor();
  await panel.getByRole("checkbox", { name: "Trail Notes" }).check();
  await rows.filter({ hasText: "Trail Notes" }).first().waitFor();
  await shoot(page, "category-picker");
  await panel.getByRole("checkbox", { name: "Trail Notes" }).uncheck();
  await page.waitForTimeout(500);
  assert.equal(await rows.filter({ hasText: "Trail Notes" }).count(), 0);

  // T3's own dialog adds the project, and it comes back to this category.
  const folder = `${labFolder}/corner-shop`;
  FS.mkdirSync(folder, { recursive: true });
  await panel.getByRole("button", { name: "New project" }).click();
  const dialog = page.locator("[data-command-palette]");
  await dialog.waitFor();
  await page.waitForTimeout(600);
  await shoot(page, "category-dialog");
  await dialog.locator("input").first().fill(folder);
  await page.waitForTimeout(800);
  await shoot(page, "category-dialog-path");
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.locator(".fy-toasts", { hasText: "corner-shop is in Shops now." }).waitFor({ timeout: 20_000 });
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();
  await shoot(page, "category-filled");
  // Git names the repository later, and the project must not fall out of its category then.
  execFileSync("git", ["-C", folder, "init", "-q"]);
  execFileSync("git", ["-C", folder, "remote", "add", "origin", "https://github.com/example/corner-shop.git"]);
  await page.reload();
  await page.waitForTimeout(3_000);
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();

  // Leaving the dialog changes nothing, and neither does a thread that is opened next.
  await page.getByRole("button", { name: "Add projects to Shops" }).click();
  await panel.getByRole("button", { name: "New project" }).click();
  await dialog.waitFor();
  // The first press only goes back a step in T3's dialog.
  for (let attempt = 0; attempt < 4 && (await dialog.count()) > 0; attempt += 1) {
    await page.keyboard.press("Escape");
    await page.waitForTimeout(500);
  }
  assert.equal(await dialog.count(), 0);
  await home(page);
  await page.locator('[data-card="inbox"] li', { hasText: "Sync the route file" }).getByRole("button").first().click();
  await page.waitForTimeout(1_500);
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();

  // Going back a step in the dialog and opening something else from there is no answer either.
  await page.getByRole("button", { name: "Add projects to Shops" }).click();
  await panel.getByRole("button", { name: "New project" }).click();
  await dialog.waitFor();
  await page.waitForTimeout(600);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(500);
  await dialog.locator("input").first().fill("Museum map filters");
  await page.waitForTimeout(900);
  await page.keyboard.press("Enter");
  await page.locator("[data-chat-header]", { hasText: "Museum map filters" }).waitFor();
  await page.waitForTimeout(1_500);
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();

  // A folder that is a project already joins as well, when it has no category yet.
  await page.getByRole("button", { name: "Add projects to Shops" }).click();
  await panel.getByRole("button", { name: "New project" }).click();
  await dialog.waitFor();
  await page.waitForTimeout(600);
  await dialog.locator("input").first().fill(`${labFolder}/trail-notes`);
  await page.waitForTimeout(800);
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.locator(".fy-toasts", { hasText: "is in Shops now." }).waitFor({ timeout: 20_000 });
  await page.locator(".fy-category summary", { hasText: "3 projects" }).waitFor();
});

await check("categories can be moved, changed and swiped between", {}, async (page) => {
  const bar = page.locator(".fy-categories");
  const category = (name) => bar.getByRole("button", { name, exact: true });
  const names = () => bar.locator(".fy-category-dots button").evaluateAll((dots) => dots.map((dot) => dot.ariaLabel));
  const on = async () => {
    const name = await bar.locator('[aria-pressed="true"]').getAttribute("aria-label");
    assert.equal((await title.innerText()).trim(), name, "The title and the dots differ");
    return name;
  };
  // The old title slides out as a copy.
  const title = bar.locator(".fy-category-head:not([data-foyer-copy]) .fy-category-title");
  const row = (name) => page.locator(`.fy-category-names [data-name="${name}"]`);
  const focused = () => page.evaluate(() => document.activeElement.dataset.name);
  const panel = page.locator(".fy-popover:popover-open");
  await page.locator("[data-thread-item]:visible").first().waitFor();
  assert.deepEqual(await names(), ["All", "Builds", "Brand", "Work", "Fun", "Setup"]);

  // By mouse and by keyboard, and it is still so after a reload.
  await title.click();
  await row("Fun").dragTo(row("Builds"));
  assert.deepEqual(await names(), ["All", "Fun", "Builds", "Brand", "Work", "Setup"]);
  await page.keyboard.press("End");
  await page.keyboard.press("ArrowUp");
  assert.equal(await focused(), "Setup");
  await page.keyboard.press("Alt+ArrowUp");
  assert.deepEqual(await names(), ["All", "Fun", "Builds", "Brand", "Setup", "Work"]);
  assert.equal(await focused(), "Setup");
  // The first letters lead to a name, and Escape leaves everything as it is.
  await page.keyboard.type("bra");
  assert.equal(await focused(), "Brand");
  await shoot(page, "category-menu");
  await page.keyboard.press("Escape");
  assert.equal(await on(), "All");
  await title.focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement.dataset.name === "All");
  await page.keyboard.type("w");
  await page.keyboard.press("Enter");
  await page.locator(".fy-category-menu").waitFor({ state: "detached" });
  assert.equal(await on(), "Work");
  assert.equal(await page.evaluate(() => document.activeElement.className), "fy-category-title");

  // As in a menu on the Mac, one press can open it, go to a name and let go there. A plain click leaves it open.
  const middle = async (locator) => {
    const { x, y, width, height } = await locator.boundingBox();
    return [x + width / 2, y + height / 2];
  };
  await page.mouse.move(...(await middle(title)));
  await page.mouse.down();
  await row("All").waitFor();
  await page.waitForTimeout(250);
  await page.mouse.move(...(await middle(row("All"))), { steps: 4 });
  await page.mouse.up();
  await page.locator(".fy-category-menu").waitFor({ state: "detached" });
  assert.equal(await on(), "All");
  await title.click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".fy-category-menu").count(), 1);
  await title.click();
  await page.locator(".fy-category-menu").waitFor({ state: "detached" });

  // The pointer on a dot shows its name, and gives the old one back when it leaves.
  await category("Brand").hover();
  await page.waitForTimeout(300);
  assert.equal((await title.innerText()).trim(), "Brand");
  await page.mouse.move(700, 500);
  await page.waitForTimeout(200);
  assert.equal(await on(), "All");
  await page.reload();
  await page.locator("[data-thread-item]:visible").first().waitFor();
  assert.deepEqual(await names(), ["All", "Fun", "Builds", "Brand", "Setup", "Work"]);

  // Two fingers sideways. One long swipe with its run-out goes one step, and there is an end on either side.
  const swipe = async (push) => {
    for (const part of [0.4, 1, 1, 0.8, 0.5, 0.3, 0.2, 0.1, 0.05]) {
      await page.mouse.wheel(push * part, 1);
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(700);
  };
  await page.mouse.move(120, 600);
  await swipe(50);
  assert.equal(await on(), "Fun");
  await swipe(50);
  assert.equal(await on(), "Builds");
  await swipe(-50);
  await swipe(-50);
  assert.equal(await on(), "All");
  await swipe(-50);
  assert.equal(await on(), "All");
  // A short one comes back, and up and down still scrolls.
  await page.locator('[data-slot="sidebar-content"]').evaluate((node) => {
    new MutationObserver(() => { globalThis.swiped ||= node.style.translate; }).observe(node, { attributes: true });
  });
  await page.mouse.wheel(30, 0);
  await page.waitForFunction(() => globalThis.swiped);
  await page.waitForTimeout(500);
  assert.equal(await page.locator('[data-slot="sidebar-content"]').evaluate((node) => node.style.translate), "");
  // A first event can point the wrong way, and a long scroll drifts. Neither is a swipe, and the list must move.
  const down = await page.locator('[data-slot="sidebar-content"]').evaluate((node) => {
    let seen = 0;
    node.addEventListener("wheel", (event) => { if (!event.defaultPrevented && event.deltaY !== 0) seen += 1; });
    globalThis.scrolled = () => seen;
  }).then(async () => {
    await page.mouse.wheel(2, 0);
    for (let turn = 0; turn < 12; turn += 1) {
      await page.mouse.wheel(12, 40);
      await page.waitForTimeout(16);
    }
    return page.evaluate(() => globalThis.scrolled());
  });
  assert.ok(down >= 11, `${down} of 12 scrolls came through`);
  await page.waitForTimeout(400);
  assert.equal(await on(), "All");
  // A hard push at the end gives way a little and no more.
  await page.locator('[data-slot="sidebar-content"]').evaluate((node) => {
    globalThis.furthest = 0;
    new MutationObserver(() => {
      globalThis.furthest = Math.max(globalThis.furthest, Math.abs(Number.parseFloat(node.style.translate) || 0));
    }).observe(node, { attributes: true });
  });
  for (let turn = 0; turn < 10; turn += 1) await page.mouse.wheel(-200, 0);
  await page.waitForTimeout(400);
  assert.ok((await page.evaluate(() => globalThis.furthest)) <= 20);
  assert.equal(await on(), "All");
  // T3's desktop app reads the same two fingers as back and forward, and leaves elements with this mark alone.
  assert.equal(await page.locator('[data-slot="sidebar-inner"]').getAttribute("data-server-browser-surface"), "foyer");
  await page.keyboard.press("ControlOrMeta+Alt+BracketRight");
  await page.waitForTimeout(300);
  assert.equal(await on(), "Fun");
  // Two steps in a row end at the second, with one list on screen.
  await page.keyboard.press("ControlOrMeta+Alt+BracketRight");
  await page.waitForTimeout(90);
  await page.keyboard.press("ControlOrMeta+Alt+BracketLeft");
  await page.waitForTimeout(600);
  assert.equal(await on(), "Fun");
  // The copies that slid out are gone, and nothing of the slide stays behind.
  await page.waitForTimeout(600);
  assert.equal(await page.locator("[data-foyer-copy], [data-foyer-sliding]").count(), 0);

  // The dots change it where it is used. Escape keeps the old name.
  await page.getByRole("button", { name: "Change Fun" }).click();
  await panel.getByLabel("Category name").fill("Half a na");
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "detached" }).catch(() => {});
  await page.waitForTimeout(200);
  assert.ok((await names()).includes("Fun"), "Escape renamed the category");
  await page.getByRole("button", { name: "Change Fun" }).click();
  await panel.getByLabel("Category name").fill("Client projects");
  await panel.getByRole("button", { name: "briefcase" }).click();
  await page.keyboard.press("Escape");
  assert.equal(await title.locator("span").last().evaluate((node) => node.scrollWidth > node.clientWidth), false, "A name is cut short");
  // One held still over another stays where it went, and does not swap back and forth.
  await title.click();
  const target = await middle(row("Client projects"));
  await row("Builds").hover();
  await page.mouse.down();
  await page.mouse.move(target[0], target[1], { steps: 4 });
  await page.mouse.move(target[0] - 30, target[1] + 4, { steps: 4 });
  const seen = new Set();
  for (let turn = 0; turn < 8; turn += 1) {
    seen.add((await page.locator(".fy-category-names button").evaluateAll((all) => all.map((one) => one.dataset.name))).join());
    await page.waitForTimeout(60);
  }
  await page.mouse.up();
  assert.equal(seen.size, 1, "The row flickers under a still pointer");
  await row("Builds").focus();
  while ((await names())[2] !== "Builds") await page.keyboard.press((await names()).indexOf("Builds") > 2 ? "Alt+ArrowUp" : "Alt+ArrowDown");
  // The right button on a name changes that one, also when another one is on.
  await row("Brand").click({ button: "right" });
  assert.equal(await panel.getByLabel("Category name").inputValue(), "Brand");
  await page.keyboard.press("Escape");
  await category("Client projects").click();
  await page.getByRole("button", { name: "Change Client projects" }).click();
  await panel.getByLabel("Category name").fill("Fun");
  await page.keyboard.press("Enter");
  await panel.waitFor({ state: "detached" }).catch(() => {});
  await page.waitForTimeout(200);
  await page.getByRole("button", { name: "Change Fun" }).click();
  await panel.getByLabel("Category name").fill("Games");
  await panel.getByRole("button", { name: "rocket" }).click();
  await panel.getByRole("button", { name: "violet" }).click();
  await panel.getByRole("button", { name: "Move down" }).click();
  await page.waitForTimeout(200);
  await shoot(page, "category-change");
  assert.deepEqual(await names(), ["All", "Builds", "Games", "Brand", "Setup", "Work"]);
  assert.equal(await title.locator(".fy-category-sign").getAttribute("data-colour"), "violet");
  await panel.getByRole("button", { name: "Remove", exact: true }).click();
  await panel.getByRole("button", { name: "Remove category" }).click();
  await page.waitForTimeout(400);
  assert.deepEqual(await names(), ["All", "Builds", "Brand", "Setup", "Work"]);
  assert.equal(await on(), "All");
  assert.ok((await page.locator("[data-thread-item]:visible").count()) > 0);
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
  const redrawn = page.locator('svg.lucide[viewBox="0 0 256 256"]');
  assert.equal(await redrawn.count(), 0);
  await page.goto(`${page.url().split("?")[0]}?foyer=on`);
  await page.locator(".fy-hero").waitFor();
  await page.locator(`svg.lucide[viewBox="0 0 256 256"]:visible`).first().waitFor();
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
  await page.locator("#t3-fleet").waitFor({ state: "hidden", timeout: 2_000 });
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

await check("a chat in a fleet card sends, and stays unread until someone uses it", { width: 1_900, height: 2_400 }, async (page) => {
  // A thread of its own, because other checks open the ones the lab starts with.
  startThread("gallery-guide", "Evening tour", "Read the programme");
  await openFleet(page);
  const bell = fleetCard(page, "Evening tour").locator(".notice");
  await bell.waitFor({ timeout: 20_000 });
  await page.waitForTimeout(500);
  await enlargeCard(page, "Evening tour");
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
  const drawn = () => page.evaluate(() => Object.values(document.querySelector("#t3-fleet").canvas.ink.bounds() ?? {}).map(Math.round));
  const stroke = await drawn();
  assert.equal(stroke.length, 4, "Nothing was drawn");
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await openFleet(page);
  assert.equal(await page.locator("#t3-fleet .tile textarea").first().inputValue(), "Ask about the ferry");
  assert.deepEqual(await drawn(), stroke);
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

await check("panning the fleet canvas draws no component", {}, async (page) => {
  await page.addInitScript(() => {
    globalThis.canvasDraws = 0;
    globalThis.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
      supportsFiber: true,
      renderers: new Map(),
      inject: () => 1,
      onCommitFiberUnmount: () => {},
      onPostCommitFiberRoot: () => {},
      onCommitFiberRoot: (_, { containerInfo }) => (globalThis.canvasDraws += Number(containerInfo?.id === "t3-fleet")),
    };
  });
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await openFleet(page);
  await page.waitForTimeout(3_000);
  const place = () => page.evaluate(() => document.querySelector("#t3-fleet .node").getBoundingClientRect().toJSON());
  const before = await place();
  await page.mouse.move(1_330, 480);
  await page.evaluate(() => (globalThis.canvasDraws = 0));
  for (let step = 0; step < 40; step += 1) await page.mouse.wheel(3, 5);
  await page.waitForTimeout(100);
  const after = await place();
  assert.ok(Math.abs(before.x - after.x - 120) < 2 && Math.abs(before.y - after.y - 200) < 2, "The board did not follow the fingers");
  // An age or a machine's load can change meanwhile, and each draws once.
  const draws = await page.evaluate(() => globalThis.canvasDraws);
  assert.ok(draws <= 3, `${draws} draws for 40 steps`);
});

await check("a click on the fleet canvas counts while the view still runs on", {}, async (page) => {
  await openFleet(page);
  const at = async () => {
    const { x, y, width, height } = await fleetCard(page, "Packing list").boundingBox();
    return { x: x + width / 2, y: y + height * 0.55 };
  };
  const start = await at();
  await page.mouse.move(start.x, start.y);
  await page.mouse.wheel(0, 20);
  // A step of the wheel, and a press before the view has come to rest.
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await page.locator("#t3-fleet").getAttribute("data-moving"), "hand");
  await page.mouse.down();
  await page.mouse.up();
  await page.locator("#t3-fleet .peek-frame:visible").waitFor({ timeout: 2_000 });
});

await check("a fleet panel keeps its page while it is pinned and enlarged", {}, async (page) => {
  let visits = 0;
  const server = createServer(({ method }, response) => {
    visits += Number(method === "GET");
    response.setHeader("Content-Type", "text/html").end("<h1>Ferry times</h1>");
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    await openFleet(page);
    await fleetCard(page, "Packing list").locator('button[aria-label="Web preview"]').click();
    const tile = page.locator("#t3-fleet .tile.preview");
    await tile.getByLabel("Address", { exact: true }).fill(`http://127.0.0.1:${server.address().port}/`);
    await page.keyboard.press("Enter");
    await page.frameLocator("#t3-fleet .tile iframe").getByText("Ferry times").waitFor();
    await page.waitForTimeout(500);
    for (const label of ["Leave it on the canvas", "Larger", "Smaller"]) {
      await tile.getByLabel(label, { exact: true }).click();
      await page.waitForTimeout(400);
    }
    await page.frameLocator("#t3-fleet .tile iframe").getByText("Ferry times").waitFor();
    assert.equal(visits, 1, "The page was loaded more than once");
  } finally {
    server.close();
  }
});

await check("Escape takes back a drag on the fleet canvas", {}, async (page) => {
  await openFleet(page);
  const card = fleetCard(page, "Packing list");
  await page.waitForTimeout(1_000);
  const start = await card.boundingBox();
  const [x, y] = [start.x + 60, start.y + start.height * 0.55];
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("fleet.canvas.v1") ?? "{}").positions ?? {});
  const before = await saved();
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 60, { steps: 6 });
  await page.waitForTimeout(100);
  assert.ok((await card.boundingBox()).x > start.x + 150, "The card did not follow");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await page.waitForTimeout(100);
  assert.deepEqual(await card.boundingBox(), start);
  assert.deepEqual(await saved(), before);
  assert.equal(await page.locator("#t3-fleet[open]").count(), 1, "Escape closed the canvas as well");
  assert.equal(await page.locator("#t3-fleet .peek-frame:visible").count(), 0, "The drag ended in a click");
});

const OLD_BOARD = {
  positions: {},
  grouped: { gone: { x: 1, y: 1, w: 304, h: 184, frame: null } },
  tiles: {
    n: { id: "n", type: "note", x: 900, y: 0, w: 300, h: 232, text: "From an older version", tasks: [], photos: [] },
    h: { id: "h", type: "hologram", x: 0, y: 0, w: 10, h: 10 },
  },
  pending: { "[\"gone\",\"draft\"]": { at: null, t: Date.now() } },
};
await check("a fleet board of an older version opens, and keeps what is unknown", { storage: { "fleet.canvas.v1": JSON.stringify(OLD_BOARD) } }, async (page) => {
  await openFleet(page);
  assert.equal(await page.locator("#t3-fleet .tile textarea").first().inputValue(), "From an older version");
  await page.locator("#t3-fleet .tile textarea").first().fill("Written again");
  await page.waitForTimeout(600);
  const board = await page.evaluate(() => JSON.parse(localStorage.getItem("fleet.canvas.v1")));
  assert.deepEqual([board.layout, board.tiles.n.text, board.tiles.h, board.grouped], [2, "Written again", OLD_BOARD.tiles.h, {}]);
});

await check("two fingers pinch and move the fleet canvas", {}, async (page, context) => {
  await openFleet(page);
  const touch = await context.newCDPSession(page);
  const send = (type, ...points) => touch.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });
  const width = async () => (await fleetCard(page, "Packing list").boundingBox()).width;
  const before = await width();
  await send("touchStart", [1_150, 480]);
  await send("touchStart", [1_150, 480], [1_250, 480]);
  for (let step = 1; step <= 10; step += 1) {
    await send("touchMove", [1_150 - step * 5, 480], [1_250 + step * 5, 480]);
    await page.waitForTimeout(16);
  }
  await send("touchEnd");
  await page.waitForTimeout(200);
  const grown = (await width()) / before;
  assert.ok(Math.abs(grown - 2) < 0.1, `The cards are ${grown.toFixed(2)} times as wide`);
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
    assert.equal(wide.join(", "), "");
  });
}

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
