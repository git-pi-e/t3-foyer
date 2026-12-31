// Measures how readable Foyer's text is in every T3 theme, from the pixels behind it.
// Covers the built-in themes in both appearances and each theme in ~/.t3/userdata/themes.
// Start the lab first: node test/lab/start.mjs <build folder>
import * as FS from "node:fs";
import * as Path from "node:path";

import { labFolder, mine, openLab, openThread, shoot } from "./browser.mjs";
import { startThread } from "./cli.mjs";

const folder = Path.join(labFolder, "t3/userdata/themes");
const own = FS.existsSync(folder)
  ? FS.readdirSync(folder)
      .filter((file) => file.endsWith(".json"))
      .flatMap((file) => {
        const { appearance = "dark", variants = {} } = JSON.parse(FS.readFileSync(Path.join(folder, file), "utf8"));
        return [appearance, ...Object.keys(variants)].map((mode) => [file.replace(/\.json$/, ""), mode]);
      })
  : [];
const THEMES = [
  ...["t3-code", "t3-chat", "grove", "ocean", "ember", "iris"].flatMap((id) => [
    [id, "light"],
    [id, "dark"],
  ]),
  ...own,
];
const WALLPAPERS = ["auto", "none", "contour", "coast", "mist"];

const TEXT = {
  greeting: ".fy-hero > h1",
  subtitle: ".fy-subtitle",
  "project picker": ".fy-hero-picker :is(p, button)",
  "card title": ".fy-card h2",
  "card subtitle": ".fy-card > header > p",
  "card note": ".fy-card .fy-aside",
  "running time": ".fy-running button",
  "row title": ".fy-row-text > strong",
  "row detail": ".fy-row-text > span",
  "card button": ".fy-card .fy-button",
  "insight pill": ".fy-insight",
  "header button": ".fy-header-pill > span",
  "mode switch": ".fy-modes button:not(:disabled)",
  navigation: ".fy-nav-item > span",
  category: ".fy-category-title",
  "status line": ".fy-status > button:first-child",
  "T3's thread list": '[data-slot="sidebar-content"] [data-thread-item]',
  "T3's composer row": "[data-chat-composer-form] button:not(:disabled, .fy-modes *)",
};
const LARGE = new Set(["greeting"]);
// Text that is T3's own until a Foyer wallpaper sits behind it.
const ON_WALLPAPER = {
  "composer row": 'main[data-foyer-wall="home"] [data-slot="composer-context-strip"]',
  breadcrumb: 'main[data-foyer-wall="home"] [data-chat-header] h2',
  "T3's header icons": 'main[data-foyer-wall="home"] [data-panel-layout-controls] button svg',
};
const FLEET = {
  "machine name": "#t3-fleet .hub strong",
  "machine detail": "#t3-fleet .hub small",
  "card title": "#t3-fleet .node > strong",
  "card text": "#t3-fleet .node > p",
  "card project": "#t3-fleet .node .foot",
  "card time": "#t3-fleet .node time",
  "running status": '#t3-fleet .node[data-state="Running"] .status',
  "approval status": '#t3-fleet .node[data-state="Approval"] .status',
  "failed status": '#t3-fleet .node[data-state="Failed"] .status',
  "done status": '#t3-fleet .node[data-state="Done"] .status',
  toolbar: "#t3-fleet header button",
  summary: "#t3-fleet .summary",
  zoom: "#t3-fleet .tools button",
  // New session and Terminal stay dim until the machine has connected.
  menu: '#t3-fleet .ctx button:not([aria-disabled="true"])',
  "usage panel": "#t3-fleet .quota",
};
const TILES = {
  "terminal title": "#t3-fleet .tile.shell .bar",
  "note title": "#t3-fleet .tile.note .bar",
  "note text": "#t3-fleet .tile.note textarea",
  "note checklist": '#t3-fleet .fc-tasks input:not([type="checkbox"])',
};
const ACTIVITY = {
  "panel title": ".fy-activity h2",
  tab: ".fy-activity .fy-segmented button",
  "row title": ".fy-activity .fy-row-text > strong",
  "row detail": ".fy-activity .fy-row-text > span",
  "read tag": ".fy-act:not([data-severity])",
  "edit tag": ".fy-act[data-severity=warn]",
  "create tag": ".fy-act[data-severity=good]",
  "move tag": ".fy-act[data-severity=ask]",
  "delete tag": ".fy-act[data-severity=bad]",
};
const TREE = {
  follow: ".fy-act-follow",
  "file name": ".fy-activity [data-path]:not([data-lit], [data-now]) > span",
  "current file name": ".fy-activity [data-path][data-now] > span:not(.fy-tree-arrow)",
  "lit file name": ".fy-activity [data-path][data-lit] > span",
  "lit tag": ".fy-activity [data-lit] .fy-act",
};
const CHANGES = {
  "change title": ".fy-changes header strong",
  "change time": ".fy-changes header span",
  "old text": ".fy-changes del",
  "new text": ".fy-changes ins",
  "change button": ".fy-changes .fy-button",
};
const USAGE = {
  "panel text": ".fy-usage > p",
  "table head": ".fy-usage th",
  "table cell": ".fy-usage td",
  "total name": ".fy-usage dt",
  total: ".fy-usage dd",
};
const DECISIONS = {
  "project name": ".fy-popover:popover-open h2 > small",
  question: ".fy-decisions .fy-row-text > span",
  answer: ".fy-decisions .fy-row-text > strong",
  source: ".fy-decisions small",
};
const SAVE = { "save title": ".fy-save h2", "save button": ".fy-save .fy-button" };
const CATEGORIES = {
  "category title": ".fy-category-title",
  "waiting elsewhere": ".fy-outside",
  "menu name": ".fy-category-names button > span",
  "menu count": ".fy-category-names small",
  "new category": ".fy-category-add",
};
const NOTE = { "note button": ".fy-note .fy-button" };
const BOX = { "box button": ".fy-mark-note .fy-button" };
// Icons and large text need less contrast than small text.
const EASIER = new Set([...LARGE, "T3's header icons"]);

/** Reads each text's colour and place, then hides all text so only its background is left. */
const collect = (page, selectors = { ...TEXT, ...ON_WALLPAPER }) =>
  page.evaluate((selectors) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const rgba = (color) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    const isField = (element) => element.matches("input, textarea");
    const found = [];
    for (const [name, selector] of Object.entries(selectors)) {
      const shown = [...document.querySelectorAll(selector)].filter((element) => {
        const box = element.getBoundingClientRect();
        const visible = box.width > 8 && box.top >= 0 && box.bottom <= innerHeight && box.right <= innerWidth;
        return visible && (element instanceof SVGElement || (isField(element) ? element.value : element.textContent).trim());
      });
      // What is typed into a field is no text in the page, so the start of the field stands for it.
      for (const field of shown.filter(isField)) {
        const { x, y } = field.getBoundingClientRect();
        found.push({ name, color: rgba(getComputedStyle(field).color), opacity: 1, box: [x, y, 60, 18].map(Math.round) });
      }
      for (const icon of shown.filter((element) => element instanceof SVGElement)) {
        const box = icon.getBoundingClientRect();
        found.push({
          name,
          color: rgba(getComputedStyle(icon).color),
          opacity: 1,
          box: [box.x, box.y, box.width, box.height].map(Math.round),
        });
      }
      // Each run of text counts by itself, because a tag inside a row has its own colours.
      const texts = shown.slice(0, 3).flatMap((element) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) {
          const { parentElement, textContent } = walker.currentNode;
          // T3 draws a project's initials as artwork, with its own fixed colours.
          if (textContent.trim() && !(parentElement instanceof SVGElement)) nodes.push(walker.currentNode);
        }
        return nodes;
      });
      for (const text of texts) {
        let opacity = 1;
        for (let node = text.parentElement; node; node = node.parentElement) {
          opacity *= Number(getComputedStyle(node).opacity);
        }
        const color = rgba(getComputedStyle(text.parentElement).color);
        const range = document.createRange();
        range.selectNodeContents(text);
        const frame = text.parentElement.getBoundingClientRect();
        const cut = getComputedStyle(text.parentElement).overflowX !== "visible";
        for (const line of range.getClientRects()) {
          // The end of a shortened title is not on screen, whatever its box says.
          const right = cut ? Math.min(line.right, frame.right) : line.right;
          const box = { x: line.x, y: line.y, width: right - line.x, height: line.height };
          // Text that is hidden, scrolled away or under something else has nobody to read it.
          const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
          const covered = !top || !(top.contains(text.parentElement) || text.parentElement.contains(top));
          if (box.width < 4 || covered || opacity < 0.1 || getComputedStyle(text.parentElement).visibility === "hidden") continue;
          found.push({ name, color, opacity, box: [box.x, box.y, box.width, box.height].map(Math.round) });
        }
      }
    }
    const style = document.createElement("style");
    style.textContent =
      "*,*::before,*::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important} svg{visibility:hidden!important} .fy-wall svg{visibility:visible!important}";
    document.head.append(style);
    return found;
  }, selectors);

/** The contrast that nine tenths of the pixels behind each text reach. */
const measure = async (page, texts) => {
  const shot = (await page.screenshot()).toString("base64");
  return page.evaluate(
    async ([image, items]) => {
      const picture = await createImageBitmap(await (await fetch(`data:image/png;base64,${image}`)).blob());
      const canvas = new OffscreenCanvas(picture.width, picture.height);
      const context = canvas.getContext("2d");
      context.drawImage(picture, 0, 0);
      const light = (rgb) => {
        const [red, green, blue] = rgb.map((value) => {
          const part = value / 255;
          return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
      };
      return items.map(({ name, color, opacity, box: [x, y, width, height] }) => {
        const { data } = context.getImageData(x, y, Math.max(1, width), Math.max(1, height));
        const alpha = (color[3] / 255) * opacity;
        const ratios = [];
        for (let index = 0; index < data.length; index += 4 * 7) {
          const back = [data[index], data[index + 1], data[index + 2]];
          const front = back.map((value, part) => color[part] * alpha + value * (1 - alpha));
          const [low, high] = [light(back), light(front)].sort((a, b) => a - b);
          ratios.push((high + 0.05) / (low + 0.05));
        }
        ratios.sort((a, b) => a - b);
        return { name, ratio: ratios[Math.floor(ratios.length * 0.1)] };
      });
    },
    [shot, texts],
  );
};

let weak = 0;
const only = process.argv[2] ?? process.env.LAB_THEME ?? "";
const lowestOf = (results) => {
  const lowest = new Map();
  for (const { name, ratio } of results) lowest.set(name, Math.min(ratio, lowest.get(name) ?? Infinity));
  return lowest;
};

/** T3's own text as T3 shows it. Some of it is faint to begin with, and Foyer only must not make it worse. */
async function stockText(theme, appearance) {
  const { page, context } = await openLab({
    config: { wallpaper: { home: "none" }, features: { sidebarAurora: false, composerGlass: false } },
    storage: { "t3code:theme": theme, "t3code:theme-appearance-mode": appearance },
  });
  const lowest = lowestOf(await measure(page, await collect(page)));
  await context.close();
  return lowest;
}

const openPanels = async (page) => {
  await page.locator('#t3-fleet header [data-action="usage"]').click();
  await page.mouse.click(60, 500, { button: "right" });
};
const openTiles = async (page) => {
  await page.locator("#t3-fleet .node", { hasText: "Sync the route file" }).first().click({ button: "right" });
  await page.locator("#t3-fleet .ctx button", { hasText: "Terminal here" }).click({ timeout: 8_000 });
  await page.locator("#t3-fleet .shell-view canvas").first().waitFor();
  await page.mouse.click(60, 500, { button: "right" });
  await page.locator("#t3-fleet .ctx button", { hasText: "Note" }).first().click();
  await page.locator("#t3-fleet .tile.note textarea").first().fill("Ask about the ferry");
  await page.locator("#t3-fleet .tile.note").getByRole("button", { name: "Add an item" }).click();
  await page.keyboard.type("Book two seats");
};

const openFleet = (prepare) => async (page) => {
  await page.locator('.fy-nav-item:has-text("Fleet")').click();
  await page.locator("#t3-fleet .node").first().waitFor();
  await prepare(page);
};
const openActivity = (tab) => async (page) => {
  await openThread(page, "Packing list");
  await page.locator(".fy-header-pill[title=Activity]").click();
  await page.locator(".fy-activity .fy-segmented button", { hasText: tab }).click();
  await page.locator(".fy-activity .fy-act").first().waitFor();
  // The glow only lasts seconds, so the test keeps one row lit.
  await page.evaluate(() => {
    const row = document.querySelector(".fy-activity [data-path='README.md']");
    if (row) row.dataset.lit = "";
    // Another one is the file at work.
    const now = document.querySelector(".fy-activity [data-path='AGENTS.md'], .fy-activity [data-path='drafts']");
    if (now) now.dataset.now = "";
  });
};

const started = new Set();
/** Opens a thread of the kind a part needs. One serves every theme. */
const openOwn = async (page, title, message) => {
  if (!started.has(title)) startThread("gallery-guide", title, message);
  started.add(title);
  await openThread(page, title);
};
const openChanges = async (page) => {
  await openOwn(page, "Print the leaflet", "[leaflet] Update the leaflet");
  await page.locator(".fy-header-pill[title=Activity]").click();
  await page.locator(".fy-activity .fy-segmented button", { hasText: "Log" }).click();
  await page.locator(".fy-activity li button", { hasText: "leaflet.md" }).first().click();
  await page.locator(".fy-changes ins").waitFor();
};
const openUsage = async (page) => {
  await openThread(page, "Packing list");
  await page.locator('.fy-header-pill[title="Cache and tokens"]').click();
  await page.locator(".fy-usage td").first().waitFor();
};
const openCategories = async (page) => {
  await page.getByRole("button", { name: "Builds", exact: true }).click();
  await page.getByRole("button", { name: "Add projects" }).click();
  await page.locator(".fy-popover:popover-open").getByRole("checkbox", { name: "Paper Shop" }).check();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Brand", exact: true }).click();
  await page.locator(".fy-category-title").click();
  await page.locator(".fy-category-names small").waitFor();
};
const openNote = async (page) => {
  await openOwn(page, "Pick a paper", "[ask] Pick a paper");
  await page.locator(".fy-note .fy-button").waitFor();
};
const openDecisions = async (page) => {
  await openOwn(page, "Choose the ink", "[ask] Choose the ink");
  const answer = page.getByRole("button", { name: /^Bamboo/ });
  if (await answer.isVisible()) await answer.click();
  await page.locator('.fy-header-pill[title="Decisions"]').click();
  await page.locator(".fy-decisions li").first().waitFor();
};
const openSave = async (page) => {
  await openThread(page, "Packing list");
  const button = page.locator("[data-message-id] button[aria-label='Save as decision']").last();
  await button.hover();
  await button.click();
  await page.locator(".fy-save textarea").fill("Pack the tent first");
};
const openBox = async (page) => {
  await openThread(page, "Packing list");
  await page.keyboard.press("ControlOrMeta+Alt+KeyX");
  await page.locator(".fy-mark-hint").waitFor();
  await page.mouse.move(700, 300);
  await page.mouse.down();
  await page.mouse.move(900, 420, { steps: 4 });
  await page.mouse.up();
  await page.getByLabel("What should change here?").fill("Make it blue");
};

/** A part that covers its own ground, so the wallpaper plays no part. */
async function partText(theme, appearance, part, selectors, prepare) {
  // Wide enough that no sheet of the canvas, nor its shadow, lies over a card.
  const { page, context, errors } = await openLab({
    width: 2_200,
    storage: {
      "t3code:theme": theme,
      "t3code:theme-appearance-mode": appearance,
      "t3code.renderMarkdown": "true",
    },
  });
  let lowest;
  try {
    await prepare(page);
    await page.waitForTimeout(700);
    await shoot(page, `theme-${theme}-${appearance}-${part.replace(" ", "-")}`);
    lowest = lowestOf(await measure(page, await collect(page, selectors)));
  } finally {
    await context.close();
  }
  const worst = [...lowest].sort((a, b) => a[1] - b[1])[0];
  if (!worst) throw new Error("Nothing was on screen.");
  const missing = Object.keys(selectors).filter((name) => !lowest.has(name));
  const low = [...lowest].filter(([, ratio]) => ratio < 4.5);
  if (low.length + errors.length + missing.length > 0) weak += 1;
  console.log(
    `${low.length + errors.length === 0 ? "ok  " : "LOW "}  ${theme} ${appearance}, ${part}: lowest ${worst[1].toFixed(1)} (${worst[0]})` +
      (low.length > 0 ? ` | ${low.map(([name, ratio]) => `${name} ${ratio.toFixed(1)}`).join(", ")}` : "") +
      (missing.length > 0 ? ` | not on screen: ${missing.join(", ")}` : "") +
      (errors.length > 0 ? ` | ${errors.join("; ")}` : ""),
  );
}

/** Everything on Home, on one wallpaper. `needed` says how clear each text has to be. */
async function homeText(theme, appearance, wallpaper, needed) {
  const { page, context, errors } = await openLab({
    config: { name: "Ada", wallpaper: { home: wallpaper } },
    storage: { "t3code:theme": theme, "t3code:theme-appearance-mode": appearance },
  });
  let lowest;
  let shown;
  try {
    await shoot(page, `theme-${theme}-${appearance}-${wallpaper}`);
    shown = await page.evaluate(() => (document.documentElement.classList.contains("dark") ? "dark" : "light"));
    lowest = lowestOf(await measure(page, await collect(page)));
  } finally {
    await context.close();
  }
  const worst = [...lowest].sort((a, b) => a[1] - b[1])[0];
  if (!worst) throw new Error("Nothing was on screen.");
  const missing = Object.keys(TEXT).filter((name) => !lowest.has(name));
  const low = [...lowest].filter(([name, ratio]) => ratio < needed(name));
  if (low.length + errors.length + missing.length > 0 || shown !== appearance) weak += 1;
  console.log(
    `${low.length + errors.length === 0 ? "ok  " : "LOW "}  ${theme} ${appearance}, ${wallpaper}: lowest ${worst[1].toFixed(1)} (${worst[0]})` +
      (low.length > 0 ? ` | ${low.map(([name, ratio]) => `${name} ${ratio.toFixed(1)} of ${needed(name).toFixed(1)}`).join(", ")}` : "") +
      (missing.length > 0 ? ` | not on screen: ${missing.join(", ")}` : "") +
      (shown === appearance ? "" : ` | T3 showed ${shown}`) +
      (errors.length > 0 ? ` | ${errors.join("; ")}` : ""),
  );
}

/** Tries again once, so one slow page on a busy computer does not end the whole run. */
async function twice(name, work) {
  for (const last of [false, true]) {
    try {
      return await work();
    } catch (error) {
      if (!last) continue;
      weak += 1;
      console.log(`FAIL  ${name}: ${String(error.message).split("\n")[0]}`);
    }
  }
}

for (const [theme, appearance] of THEMES.filter(([id], index) => id.includes(only) && mine(index))) {
  const part = process.env.LAB_ONLY;
  const measured = (name, selectors, prepare) =>
    twice(`${theme} ${appearance}, ${name}`, () => partText(theme, appearance, name, selectors, prepare));
  if (!["fleet", "activity"].includes(part)) {
    await measured("document changes", CHANGES, openChanges);
    await measured("cache and tokens", USAGE, openUsage);
    await measured("categories", CATEGORIES, openCategories);
    await measured("question note", NOTE, openNote);
    await measured("decisions", DECISIONS, openDecisions);
    await measured("save decision", SAVE, openSave);
    await measured("box note", BOX, openBox);
  }
  if (part === "work") continue;
  if (part !== "fleet") {
    await measured("activity log", ACTIVITY, openActivity("Log"));
    await measured("activity files", TREE, openActivity("Files"));
  }
  if (part === "activity") continue;
  await measured("fleet cards", FLEET, openFleet(openPanels));
  await measured("fleet tiles", TILES, openFleet(openTiles));
  if (part === "fleet") continue;
  const stock = (await twice(`${theme} ${appearance}, stock`, () => stockText(theme, appearance))) ?? new Map();
  const needed = (name) =>
    name.startsWith("T3's") && stock.has(name) ? Math.min(4.5, stock.get(name) - 0.15) : EASIER.has(name) ? 3 : 4.5;
  for (const wallpaper of WALLPAPERS) {
    await twice(`${theme} ${appearance}, ${wallpaper}`, () => homeText(theme, appearance, wallpaper, needed));
  }
}
console.log(weak === 0 ? "\nReadable in every theme." : `\n${weak} mixes need work.`);
process.exitCode = weak === 0 ? 0 : 1;
