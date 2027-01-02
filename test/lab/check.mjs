// Drives Foyer in a real browser against the test lab.
// Start the lab first: node test/lab/start.mjs <build folder>
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as FS from "node:fs";
import { createServer } from "node:http";
import * as Path from "node:path";

import { enlargeCard, labFolder, mine, openLab, openThread, shoot } from "./browser.mjs";
import { cli, startThread } from "./cli.mjs";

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
async function check(name, options, work) {
  // LAB_ONLY="a note|a box" runs only the checks with that in their name.
  if (process.env.LAB_ONLY && !new RegExp(process.env.LAB_ONLY).test(name)) return;
  if (!mine(index++)) return;
  const { page, context, errors } = await openLab({ config: BASE, ...options });
  try {
    await work(page);
    assert.deepEqual(errors, [], "The page reported errors");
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
  headerLoops: '.fy-header-pill[title="Loops"]',
  headerContext: '.fy-header-pill[title="Context"]',
  boxComments: '[data-chat-header] [title^="Mark a place"]',
  sidebarNav: ".fy-nav",
  sidebarCategories: ".fy-categories",
  sidebarRouted: ".fy-sidebar-top .fy-disclosure",
  t3Icons: '[data-slot="sidebar-inner"] svg.lucide[viewBox="0 0 256 256"]:not(.fy-icon)',
  nextWaiting: '.fy-nav [aria-label^="Next waiting thread"]',
  sidebarAurora: ":root[data-foyer-aurora]",
  fleet: '.fy-nav-item:has-text("Fleet")',
};
const everything = Object.fromEntries(
  [...Object.keys(SURFACES), "sidebarProjects", "projectPage", "openLoopsPage", "vaultPage", "shortcuts", "fleetChats"].map(
    (id) => [id, true],
  ),
);

await check("each switch removes its own part, and stock leaves the way back", { config: { ...BASE, data: { metricsFile: `${labFolder}/metrics.json` }, features: everything } }, async (page) => {
  for (const [id, selector] of Object.entries(SURFACES)) {
    assert.ok((await page.locator(selector).count()) > 0, `${id} is missing while on`);
  }
  // The cards show the numbers of the metrics file.
  await page.getByText("gallery.example.com", { exact: true }).waitFor();
  assert.ok(await page.getByText("16,301").isVisible());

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
  }

  // The stock preset turns the rest off, and only the button that brings it back stays.
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("button", { name: /^Stock T3 Code/ }).click();
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole("button", { name: "Customize Foyer" }).count(), 1);
  assert.ok(await page.locator("h1:visible", { hasText: "What should we build" }).first().isVisible());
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

  // The next message goes as it is typed.
  await send(page, "Plain message alpha");
  await page.keyboard.press("Enter");
  assert.ok(!(await waitForPrompt((text) => text.includes("alpha"))).includes("as a swarm"));
});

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

await check("a new note is written to the notes folder, and a question opens a thread there", {}, async (page) => {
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

await check("a project page survives reload, closes with Back and sends its next step to a new thread", {}, async (page) => {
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

  await page.locator(".fy-project-row", { hasText: "Gallery Guide" }).locator("button").first().click();
  await page.locator(".fy-step", { hasText: "exhibition dates" }).waitFor();
  await page.getByRole("button", { name: "Draft a plan" }).click();
  await page.getByText("Draft a plan for this next step").first().waitFor();
  assert.match(await composer(page).innerText(), /exhibition dates/);
  await clearDraft(page);
});

await check("artifacts are the pages a thread made, and never the files it edited", {}, async (page) => {
  await openThread(page, "Write the gallery guide");
  const button = page.locator('.fy-header-pill[title="Artifacts"]');
  const panel = page.locator(".fy-popover:popover-open");
  await button.locator("em").waitFor();
  await button.click();
  // The thread also wrote notes.md.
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

await check("a note goes along with the answer that is picked, and typed text is kept", {}, async (page) => {
  const seen = answers().length;
  startThread("paper-shop", "Pick a paper", "[ask] Pick a paper");
  await openThread(page, "Pick a paper");
  // Text typed before the pick is no answer any more, and T3 keeps it for later.
  await page.locator(".fy-note button", { hasText: "Add a note" }).waitFor();
  await send(page, "Something else I typed");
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
  await row(panel, "Bench list").waitFor();
  await shoot(page, "written-question");
  await row(panel, "Bench list").getByRole("button", { name: "Not a question for me" }).click();
  await row(panel, "Bench list").waitFor({ state: "detached" });
  await row(panel, "Route colours").getByRole("button", { name: "Reply" }).click();
  await send(page, "Blue, please");
  await page.keyboard.press("Enter");
  await waitForPrompt((text) => text.includes("Blue, please"));
  // Neither comes back after a reload.
  await page.reload();
  await page.waitForTimeout(3_000);
  panel = await waiting();
  assert.equal(await row(panel, "Bench list").count(), 0);
  assert.equal(await row(panel, "Route colours").count(), 0);
});

await check("decisions are what was answered in this project, and nothing of another", {}, async (page) => {
  const panel = page.locator(".fy-popover:popover-open");
  const pill = page.locator('.fy-header-pill[title="Decisions"]');
  const rows = panel.locator(".fy-decisions li");
  const answer = async (folder, title, label) => {
    const seen = answers().length;
    startThread(folder, title, "[ask] Choose the paper");
    await openThread(page, title);
    await page.getByRole("button", { name: new RegExp(`^${label}`) }).click();
    await waitForAnswer(seen);
  };
  await answer("trail-notes", "Trail signs", "Hemp");
  await answer("gallery-guide", "Gallery cards", "Bamboo");
  startThread("gallery-guide", "Gallery flyer", "[ask] Choose the paper");
  // The number on the button counts what is open in this project.
  await pill.locator("em", { hasText: "1" }).waitFor();

  // After a reload the other threads of a project are read as well, and one click goes to the source.
  await openThread(page, "Packing list");
  await page.reload();
  await page.waitForTimeout(1_500);
  await pill.click();
  await panel.waitFor();
  await rows.filter({ hasText: "Hemp" }).waitFor({ timeout: 30_000 });
  await panel.getByText(/^Reading/).waitFor({ state: "detached", timeout: 30_000 });
  const text = await panel.innerText();
  assert.ok(!/Bamboo|Gallery|may be missing/.test(text), text);
  await rows.filter({ hasText: "Hemp" }).getByRole("button").click();
  await page.locator("[data-chat-header]", { hasText: "Trail signs" }).waitFor();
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

  // Typing survives a click elsewhere.
  await reply.hover();
  await reply.getByRole("button", { name: "Save as decision" }).click();
  await text.waitFor();
  await text.fill("The project is checked before each print");
  await page.mouse.click(700, 700);
  await reply.hover();
  await reply.getByRole("button", { name: "Save as decision" }).click();
  assert.equal(await text.inputValue(), "The project is checked before each print");
  await panel.getByRole("button", { name: "Save", exact: true }).click();

  // Both are in the panel after a reload.
  await page.reload();
  await page.waitForTimeout(1_500);
  await page.locator('.fy-header-pill[title="Decisions"]').click();
  const rows = panel.locator(".fy-decisions li");
  const oak = rows.filter({ hasText: "oak" });
  await oak.filter({ hasText: "Saved from your message" }).waitFor();
  await rows.filter({ hasText: "checked before each print" }).filter({ hasText: "Saved from an agent’s message" }).waitFor();
  await page.waitForTimeout(800);
  await shoot(page, "saved-decisions");
  await oak.getByRole("button", { name: "Remove this decision" }).dblclick();
  await page.waitForTimeout(200);
  assert.equal(await oak.count(), 1, "A double click must not remove it");
  await shoot(page, "remove-decision");
  await oak.getByRole("button", { name: "Remove", exact: true }).click();
  await oak.waitFor({ state: "detached" });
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
  // Importing adds to what is there, and passes on what this version does not know.
  await page.evaluate(() => localStorage.setItem("foyer:decisions:saved:v1", JSON.stringify([{ from: "a later version" }])));
  await page.reload();
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Backup" }).click();
  await row.locator('input[type="file"]').setInputFiles({ name: "d.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(kept)) });
  await page.locator(".fy-toasts", { hasText: "Read 1 decision" }).waitFor();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("foyer:decisions:saved:v1")));
  assert.equal(stored.length, 2);
  assert.ok(stored.some(({ from }) => from === "a later version"), "The unknown entry is lost");
});

await check("a guide is found in a subfolder, and shows its pictures and links", {}, async (page) => {
  // A thread of its own, because another check opens a file beside the chat and that leaves less room in the header.
  startThread("gallery-guide", "Visiting hours", "Read the visiting guide");
  await openThread(page, "Visiting hours");
  await page.locator('.fy-header-pill[title="Context"]').click();
  await page.locator(".fy-popover:popover-open").locator('button[title="docs/README.md"]').click({ timeout: 20_000 });
  const guide = page.locator("dialog.fy-dialog");
  // A placeholder has the same alt text, so the size of the picture itself is what counts.
  await page.waitForFunction(() => [...document.querySelectorAll("dialog.fy-dialog img")].filter((picture) => picture.naturalWidth === 640).length === 2, undefined, { timeout: 20_000 });
  await shoot(page, "guide");

  // A link to a heading scrolls there and leaves the address alone, where the desktop app keeps its page.
  const address = page.url();
  await guide.getByRole("link", { name: "the rooms" }).click();
  await page.waitForFunction(() => document.querySelector("dialog.fy-dialog .fy-dialog-body").scrollTop > 100);
  assert.equal(page.url(), address);

  // A link to another document opens it in the same place, and Back returns.
  await guide.getByRole("link", { name: "the project's own page" }).click();
  await guide.getByText("A demo project.").waitFor();
  await guide.getByRole("button", { name: "Back" }).click();
  await guide.getByRole("heading", { name: "Visiting guide" }).waitFor();
});

await check("two agents on one file are named, and the header keeps to one line", {}, async (page) => {
  startThread("gallery-guide", "A long title for the summer festival programme", "Read the programme");
  await openThread(page, "A long title for the summer");
  await send(page, "[team] Write the programme");
  await page.keyboard.press("Enter");
  const pill = page.locator(".fy-clash");
  await pill.waitFor({ timeout: 30_000 });
  await page.locator(".fy-toasts", { hasText: "programme.md" }).waitFor();
  await pill.click();
  const panel = page.locator(".fy-popover:popover-open");
  await panel.getByText("The first half, then The second half").waitFor();
  await shoot(page, "same-file");
  await page.keyboard.press("Escape");

  // With that button the header has all it can have.
  for (const width of [1_180, 960, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(500);
    const problems = await page.evaluate(() => {
      const header = document.querySelector("[data-chat-header]").getBoundingClientRect();
      const shown = [...document.querySelectorAll("[data-chat-header] :is(.fy-header-pill, .fy-button, h2)")]
        .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 0)
        .map((element) => [element.getAttribute("title") ?? element.ariaLabel ?? "title", element.getBoundingClientRect()]);
      const out = shown.filter(([, box]) => box.top < header.top - 1 || box.bottom > header.bottom + 1 || box.right > innerWidth);
      const over = shown.filter(([, a], index) => shown.some(([, b], other) => other > index && a.left < b.right - 1 && b.left < a.right - 1));
      return [...out, ...over].map(([name]) => name);
    });
    assert.deepEqual(problems, [], `At ${width} pixels`);
  }
});

/** The colour in the middle of a cut-out the agent got, or that many rows above its bottom edge. */
const colourAt = (page, line, rows) =>
  page.evaluate(async ([address, above]) => {
    const image = new Image();
    image.src = address;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const pen = canvas.getContext("2d");
    pen.drawImage(image, 0, 0);
    return [...pen.getImageData(image.width >> 1, above ? image.height - above : image.height >> 1, 1, 1).data];
  }, [line.slice("PICTURE ".length), rows]);
/** The agent logs each picture right after its message. */
const pictureOf = (text) => prompts()[prompts().indexOf(text) + 1] ?? "";

await check("a box on a picture adds the cut-out and the note to the message", {}, async (page) => {
  startThread("gallery-guide", "Floor plan", "[picture] Draw the floor plan");
  await openThread(page, "Floor plan");
  const picture = page.locator('img[alt="Floor plan"]').first();
  await picture.waitFor();
  await page.waitForTimeout(500);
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
  const got = await waitForPrompt((text) => text.includes("Paint this one green"));
  assert.match(got, /box at (39|40|41), [3-7], size (79|80|81) × (18|19|20)/);
  // The box is in the blue half, and this row lies below its frame.
  const [red, , blue] = await colourAt(page, pictureOf(got), 2);
  assert.ok(blue > 150 && red < 90, `The cut-out has ${red}, ${blue}`);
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
  await composer(page).click();
  await page.keyboard.press("Enter");
  const text = await waitForPrompt((line) => line.includes("Print this half in blue"));
  assert.match(text, /halves\.pdf/);
  const [red, green] = await colourAt(page, pictureOf(text));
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

await check("the lists in the header are one group, and cache and tokens show what a thread used", {}, async (page) => {
  await openThread(page, "Weekend exhibitions");
  const pill = (name) => page.locator(`.fy-header-pill[title="${name}"]`);
  const heading = () => page.locator(".fy-popover:popover-open h2").first().innerText();
  await pill("Artifacts").click();
  assert.match(await heading(), /Artifacts\s*Weekend exhibitions/);
  // A click right after the pointer has opened the next one is no second press.
  await pill("Loops").click();
  await page.waitForTimeout(200);
  assert.match(await heading(), /Loops\s*Gallery Guide/);

  await pill("Cache and tokens").click();
  const panel = page.locator(".fy-popover:popover-open");
  await panel.getByText("This agent does not say how long its cache lasts.").waitFor();
  assert.deepEqual(await panel.locator("tbody td").allInnerTexts(), ["7k", "41k", "600"]);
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
  await activityTab(page, "Git");
  await activity(page).getByText("git status").waitFor();
  await activityTab(page, "Log");
  assert.deepEqual(await logRows(page), ["git status", "opening.md Create", "README.md Edit", "README.md Read"]);
  assert.ok(!(await activity(page).innerText()).includes("PRIVATE"), "What a command printed is on screen");
  // Another thread brings its own activity and nothing of this one.
  await openThread(page, "Museum map filters");
  await activity(page).getByText("Nothing yet.").waitFor();
  assert.deepEqual(await logRows(page), []);
});

await check("activity marks the file at work, and finds what a script or another folder changed", opened("tree"), async (page) => {
  startThread("paper-shop", "Tidy the shop", "Look around");
  await openThread(page, "Tidy the shop");
  const row = (path) => activity(page).locator(`button[data-path="${path}"]`).first();
  await row("README.md").waitFor();
  await send(page, "[tidy] Tidy up");
  await page.keyboard.press("Enter");
  // While the edit runs, its file moves and says so.
  await activity(page).locator('button[data-path="README.md"][data-now]').waitFor({ timeout: 20_000 });
  // Nothing named this one, so Git has to tell.
  await row("AGENTS.md").locator(".fy-act", { hasText: "Changed" }).waitFor({ timeout: 20_000 });

  // Work in other folders is shown under the repository it belongs to.
  await page.locator("[data-chat-composer-form] button[aria-label*='top' i]").first().waitFor({ state: "detached" });
  await send(page, "[elsewhere] Draw the poster");
  await page.keyboard.press("Enter");
  const section = (name) => activity(page).locator(".fy-act-folder", { has: page.locator("h3", { hasText: name }) });
  await section("poster-shop").locator('button[data-path="designs/spring/poster.md"]').waitFor({ timeout: 20_000 });
  await section("today").locator('button[data-path="idea.md"]').waitFor();
  const file = section("poster-shop").locator('button[data-path="designs/spring/poster.md"]');
  await file.click();
  await page.locator("[data-workspace-area='panel']", { hasText: "Spring poster" }).waitFor();
});

await check("the shortcut and the button go from one waiting thread to the next", {}, async (page) => {
  startThread("trail-notes", "Trail lamp", "[ask] Choose the paper");
  await openThread(page, "Trail lamp");
  await page.getByRole("button", { name: /^Hemp/ }).waitFor();
  const title = () => page.locator("[data-chat-header]").innerText();
  const seen = new Set();
  const button = page.locator('.fy-nav [aria-label^="Next waiting thread"]');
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
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark[open]").waitFor();
  await escape();
  assert.equal(await page.locator(".fy-mark").count(), 0);
  assert.ok(await stop.isVisible(), "Leaving the box stopped the agent");
  // Beside the activity panel the composer is narrow, and has a menu.
  await page.setViewportSize({ width: 1_000, height: 900 });
  await page.keyboard.press("ControlOrMeta+Alt+KeyY");
  await activity(page).waitFor();
  const menu = page.locator("select.fy-modes");
  await menu.waitFor();
  await menu.click();
  await page.waitForTimeout(300);
  assert.equal(await menu.evaluate((element) => element.matches(":open")), true);
  await escape();
  assert.ok(await stop.isVisible(), "Closing the menu stopped the agent");
  // In a narrow window the panel lies over the chat.
  await page.setViewportSize({ width: 390, height: 800 });
  await activity(page).waitFor();
  await escape();
  assert.equal(await activity(page).count(), 0);
  assert.ok(await stop.isVisible(), "Closing the activity panel stopped the agent");
  await page.setViewportSize({ width: 1_440, height: 900 });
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

await check("a link opens in the browser profile that its menu offers, and Incognito leaves no trace", {}, async (page) => {
  await openThread(page, "Weekend exhibitions");
  await send(page, "[link] Where is the map?");
  await page.keyboard.press("Enter");
  const visited = () =>
    page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open("t3code:browser-history:v1");
          request.onerror = () => reject(request.error);
          request.onsuccess = () => {
            const [store] = request.result.objectStoreNames;
            const all = request.result.transaction(store).objectStore(store).getAll();
            all.onsuccess = () => {
              request.result.close();
              resolve(JSON.stringify(all.result));
            };
          };
        }),
    );
  // Incognito first, so the visit that T3 does record proves that this looks in the right place.
  for (const [link, profile] of [["the tickets", "Incognito"], ["the map", "Default"]]) {
    await page.locator("main a", { hasText: link }).last().click({ button: "right" });
    await page.getByRole("menuitem", { name: "Open in integrated browser" }).hover();
    await page.getByRole("menuitem", { name: profile, exact: true }).click();
    // T3 names the profile of a tab beside its address, unless it is the usual one.
    if (profile === "Incognito") await page.locator('[data-workspace-area="panel"]').getByText(profile, { exact: true }).first().waitFor();
    await page.waitForTimeout(1_500);
  }
  const history = await visited();
  assert.ok(history.includes("gallery.example.com/map"), "T3 did not record the usual profile's visit");
  assert.ok(!history.includes("gallery.example.com/tickets"), "The link opened in Incognito is in T3's history");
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
  // A page of no project shows all of them.
  await page.getByRole("button", { name: "Open Loops" }).click();
  await page.locator('.fy-page .fy-header-pill[title="Loops"]').click();
  await row.waitFor();
  await row.getByRole("button", { name: "Run now" }).click();
  await page.getByText("Started Water the plants.").waitFor();
  await waitForPrompt((text) => text.includes("charlie"));
});

await check("focus mode hides the dashboard and brings it back, and nothing runs off a narrow window", {}, async (page) => {
  await home(page);
  await page.getByRole("button", { name: "Focus mode" }).click();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".fy-dashboard").count(), 0);
  await page.getByRole("button", { name: "Show the dashboard" }).click();
  await page.locator(".fy-dashboard").waitFor();
  for (const width of [860, 400]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(500);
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
    assert.equal(wide.join(", "), "", `At ${width} pixels`);
  }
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

  // T3 keeps the filter after a reload, and the category has to say so.
  await page.reload();
  await page.locator('.fy-category-dots [aria-label="Builds"][aria-pressed="true"]').waitFor();
  assert.equal(await pressed("All"), "false");

  // The approval in Paper Shop is outside, where T3 stays silent.
  const outside = page.locator(".fy-outside");
  assert.match(await outside.getAttribute("aria-label"), /^\d+ waiting elsewhere$/);
  await outside.click();
  await page.waitForTimeout(600);
  assert.equal(await pressed("All"), "true");
  assert.ok((await rows.allInnerTexts()).some((row) => row.includes("Paper Shop")));

  // A category without projects shows no threads, and not all of them.
  await category("Fun").click();
  await page.getByText("No projects here yet.").waitFor();
  assert.equal(await rows.count(), 0);

  // T3's settings menu takes the place of the threads, and is not hidden with them.
  await page.locator(".fy-nav-item", { hasText: "More tools" }).click();
  await page.locator(".fy-nav-item", { hasText: "Scheduled tasks" }).click();
  for (const name of ["General", "Appearance", "Providers"]) {
    await page.getByRole("dialog").getByText(name, { exact: true }).first().waitFor();
  }
});

await check("an added wallpaper stays until it is deleted, and home, pages and chats each have their own", {}, async (page) => {
  const behind = (inside) => page.waitForFunction(([where, name]) => document.querySelector(`${where} .fy-wall img`)?.src.includes(name), inside);
  const list = page.locator(".fy-popover:popover-open");
  const choose = async (place, name) => {
    await list.getByRole("group", { name: "Where to show it" }).getByRole("button", { name: place }).click();
    await list.getByRole("button", { name, exact: true }).click();
  };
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

  // Home starts with the theme's own, and one of Foyer's looks sets the theme.
  await page.locator(".fy-presets button").nth(1).click();
  await page.waitForFunction(() => document.documentElement.dataset.themeId === "foyer-coast");
  await page.keyboard.press("Escape");
  await behind(["main", "coast"]);
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  await choose("Pages", "Orbit");
  await page.keyboard.press("Escape");
  await behind(["main", "coast"]);
  // A chat starts without a wallpaper. Its own button and the settings both choose for the chat, and leave Home alone.
  await openThread(page, "Packing list");
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  await list.getByRole("button", { name: "Mist", exact: true }).click();
  await page.keyboard.press("Escape");
  await behind(["main", "mist"]);
  await page.getByRole("button", { name: "Customize Foyer" }).last().click();
  await page.getByRole("tab", { name: "Look", exact: true }).click();
  await page.locator(".fy-settings .fy-wall-picker").getByRole("button", { name: "Harbor", exact: true }).click();
  await page.keyboard.press("Escape");
  await behind(["main", "harbor"]);
  // Some themes paint every layer of a chat, and one that stays painted hides the wallpaper.
  const layers = '[data-chat-column], [data-chat-header], [data-workspace-area="conversation"]';
  const paint = await page.addStyleTag({ content: `:is(${layers}), :has(> :is(${layers})) { background: black !important; }` });
  const painted = await page.evaluate(() => {
    const found = [];
    for (let at = document.querySelector('[data-workspace-area="conversation"]'); at && at.tagName !== "BODY"; at = at.tagName === "MAIN" ? null : at.parentElement) {
      if (getComputedStyle(at).backgroundColor !== "rgba(0, 0, 0, 0)") found.push(at.cloneNode().outerHTML.slice(0, 120));
    }
    return found;
  });
  assert.deepEqual(painted, []);
  await paint.evaluate((style) => style.remove());
  // Theme default comes first and takes the picture away again, because this theme has none of its own.
  await page.locator('.fy-header-pill[title="Wallpaper"]').click();
  const first = list.locator(".fy-wall-grid button").first();
  assert.match(await first.innerText(), /^Theme default/);
  await first.click();
  await page.keyboard.press("Escape");
  await page.locator("main .fy-wall img").waitFor({ state: "detached" });
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  await behind([".fy-page", "orbit"]);
  // A thread opened from a page takes its place. This one waits for a permission, so the page always lists it.
  await page.locator(".fy-loop-groups li", { hasText: "Publish the price list" }).getByRole("button").click();
  await page.locator(".fy-page").waitFor({ state: "detached" });
  await page.locator("[data-chat-header]", { hasText: "Publish the price list" }).waitFor();
  // In a small window the list is behind the three dots.
  await home(page);
  await page.setViewportSize({ width: 800, height: 800 });
  await page.waitForTimeout(500);
  await page.locator('[data-chat-header] [aria-label="More"]').click();
  await list.getByRole("button", { name: "Wallpaper" }).click();
  await list.getByRole("button", { name: "Orbit", exact: true }).click();
  await behind(["main", "orbit"]);
});

await check("a category is made, filled and given a new project without leaving the sidebar", {}, async (page) => {
  const panel = page.locator(".fy-popover:popover-open");
  const rows = page.locator("[data-thread-item]:visible");
  await rows.filter({ hasText: "Trail Notes" }).first().waitFor();

  await page.locator(".fy-category-title").click();
  await page.getByRole("menuitem", { name: "New category" }).click();
  await panel.getByLabel("Category name").fill("Shops");
  await page.keyboard.press("Enter");
  await page.locator('.fy-category-dots [aria-label="Shops"][aria-pressed="true"]').waitFor();

  // Ticking a project brings its threads at once, and the list stays open for the next one.
  await page.getByRole("button", { name: "Add projects" }).click();
  await panel.getByRole("checkbox", { name: "Paper Shop" }).check();
  await rows.filter({ hasText: "Paper Shop" }).first().waitFor();

  // T3's own dialog adds the project, and it comes back to this category.
  const folder = `${labFolder}/corner-shop`;
  FS.mkdirSync(folder, { recursive: true });
  await panel.getByRole("button", { name: "New project" }).click();
  const dialog = page.locator("[data-command-palette]");
  await dialog.waitFor();
  await page.waitForTimeout(600);
  await dialog.locator("input").first().fill(folder);
  await page.waitForTimeout(800);
  await page.keyboard.press("ControlOrMeta+Enter");
  await page.locator(".fy-toasts", { hasText: "corner-shop is in Shops now." }).waitFor({ timeout: 20_000 });
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();
  // Git names the repository later, and the project must not fall out of its category then.
  execFileSync("git", ["-C", folder, "init", "-q"]);
  execFileSync("git", ["-C", folder, "remote", "add", "origin", "https://github.com/example/corner-shop.git"]);
  await page.reload();
  await page.waitForTimeout(3_000);
  await page.locator(".fy-category summary", { hasText: "2 projects" }).waitFor();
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
  const panel = page.locator(".fy-popover:popover-open");
  await page.locator("[data-thread-item]:visible").first().waitFor();
  assert.deepEqual(await names(), ["All", "Builds", "Brand", "Work", "Fun", "Setup"]);

  await title.click();
  await row("Fun").dragTo(row("Builds"));
  assert.deepEqual(await names(), ["All", "Fun", "Builds", "Brand", "Work", "Setup"]);
  await page.keyboard.type("w");
  await page.keyboard.press("Enter");
  await page.locator(".fy-category-menu").waitFor({ state: "detached" });
  assert.equal(await on(), "Work");
  await category("All").click();
  await page.waitForTimeout(600);

  // Two fingers sideways. One long swipe with its run-out goes one step.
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
  await swipe(-50);
  assert.equal(await on(), "All");
  // The copies that slid out go, and nothing of the slide stays behind.
  await page.waitForTimeout(600);
  assert.equal(await page.locator("[data-foyer-copy], [data-foyer-sliding]").count(), 0);

  await category("Fun").click();
  await page.waitForTimeout(600);
  await page.getByRole("button", { name: "Change Fun" }).click();
  await panel.getByLabel("Category name").fill("Games");
  await page.keyboard.press("Tab");
  await page.waitForTimeout(200);
  assert.deepEqual(await names(), ["All", "Games", "Builds", "Brand", "Work", "Setup"]);
  await panel.getByRole("button", { name: "Remove", exact: true }).click();
  await panel.getByRole("button", { name: "Remove category" }).click();
  await page.waitForTimeout(400);
  assert.deepEqual(await names(), ["All", "Builds", "Brand", "Work", "Setup"]);
  assert.equal(await on(), "All");
  assert.ok((await page.locator("[data-thread-item]:visible").count()) > 0);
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

await check("a click on the fleet canvas counts while it moves, and the quick view gives Foyer's page back", {}, async (page) => {
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  await page.locator(".fy-loop-groups").waitFor();
  await page.keyboard.press("ControlOrMeta+Alt+KeyK");
  await fleetCard(page, "Packing list").waitFor();
  await page.waitForTimeout(500);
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
  await page.locator("[data-chat-header]", { hasText: "Packing list" }).waitFor();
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

await check("notes and drawings on the fleet canvas come back, and a new session starts there", {}, async (page) => {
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

  await page.keyboard.press("ControlOrMeta+n");
  await page.locator("[data-chat-composer-form]").first().waitFor();
  await page.waitForTimeout(1_200);
  await send(page, "Session from the canvas echo");
  await page.keyboard.press("Enter");
  await waitForPrompt((text) => text.includes("Session from the canvas echo"));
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

await check("Open Loops lists workflow runs, and a step that waits for permission", {}, async (page) => {
  const project = JSON.stringify({ project: `${labFolder}/paper-shop` });
  cli("workflow", "start", "ask-first", "--key", "lab-ask");
  cli("workflow", "start", "night-shift", "--key", "lab-night");
  cli("workflow", "start", "broken-sync", "--key", "lab-sync", "--input", project);
  cli("workflow", "start", "stock-take", "--key", "lab-count", "--input", project);
  await page.keyboard.press("ControlOrMeta+Alt+KeyO");
  const group = (title) => page.locator(".fy-loop-groups .fy-card", { has: page.getByRole("heading", { name: title }) });
  const question = group("Waiting for you").locator("li", { hasText: "Ship the new labels?" });
  await question.waitFor({ timeout: 30_000 });
  await group("Waiting for you").locator("li", { hasText: "Count the stock" }).getByText(/permission/).waitFor({ timeout: 30_000 });
  await group("Waiting for you").locator("li", { hasText: "broken-sync workflow" }).getByText(/Paused: /).waitFor({ timeout: 30_000 });
  await group("Running").locator("li", { hasText: "night-shift workflow" }).waitFor({ timeout: 30_000 });
  // The approval is in a run that stock-take invoked, so neither counts as running.
  assert.equal(await group("Running").locator("li", { hasText: /stock-(take|count) workflow/ }).count(), 0);
  await question.getByRole("button", { name: "Open" }).click();
  await page.waitForURL(/\/workflows\?.*run=/);
});

console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
