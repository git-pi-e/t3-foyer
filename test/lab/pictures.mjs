// Takes the screenshots for the documentation, from demo data only.
// The library page shows the lab's folder, so give it a short one:
// TMPDIR=/tmp node test/lab/run.mjs <build folder> pictures --labs 1
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { labFolder, openLab, openThread } from "./browser.mjs";
import { startThread } from "./cli.mjs";

const folder = Path.join(Path.dirname(fileURLToPath(import.meta.url)), "../../docs/images");
const config = {
  name: "Ada",
  vault: { path: `${labFolder}/vault` },
  categories: [
    { id: "work", label: "Work", icon: "briefcase", colour: "amber" },
    { id: "studio", label: "Studio", icon: "palette", colour: "pink" },
    { id: "trips", label: "Trips", icon: "compass", colour: "teal" },
    { id: "ideas", label: "Ideas", icon: "idea", colour: "violet" },
  ],
};
const machine = OS.hostname().replace(/\.local$/, "");

/** T3 shows the name of the computer in many places, and that is nobody's business. */
const hideMachine = (page) =>
  page.evaluate((name) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (node.nodeValue.includes(name)) node.nodeValue = node.nodeValue.replaceAll(name, "This Mac");
    }
    return document.body.innerText.includes(name);
  }, machine);

const picture = async (page, options = {}) => {
  if (await hideMachine(page)) throw new Error("The name of this computer is still on the page.");
  return page.screenshot({ type: "jpeg", quality: 84, ...options });
};
const save = async (page, name) => {
  await picture(page, { path: Path.join(folder, `${name}.jpg`) });
  console.log(`ok    ${name}.jpg`);
};

const opened = async (options, work) => {
  const { page, context } = await openLab({ width: 1_440, height: 900, config, ...options });
  try {
    return await work(page);
  } finally {
    await context.close();
  }
};
const home = async (page) => {
  await page.getByRole("button", { name: "Home", exact: true }).first().click();
  await page.locator(".fy-hero").waitFor();
  await page.waitForTimeout(1_200);
};
const look = (theme, scheme) => ({ scheme, storage: { "t3code:theme": theme } });

await opened(look("foyer", "light"), async (page) => {
  await home(page);
  await save(page, "home");
  await page.locator(".fy-project-row", { hasText: "Gallery Guide" }).locator("button").first().click();
  await page.getByRole("heading", { name: "Gallery Guide" }).waitFor();
  await page.waitForTimeout(1_500);
  await save(page, "project");
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.locator(".fy-tree").waitFor();
  await page.waitForTimeout(800);
  await save(page, "library");
});

startThread("gallery-guide", "Choose the paper", "[ask] Choose the paper");
await opened(look("foyer", "dark"), async (page) => {
  await openThread(page, "Choose the paper");
  await page.getByRole("button", { name: /^Bamboo/ }).click();
  await page.waitForTimeout(1_500);
  await page.locator('.fy-header-pill[title="Decisions"]').click();
  await page.locator(".fy-decisions li").first().waitFor();
  await page.waitForTimeout(500);
  await save(page, "thread");
  await page.keyboard.press("Escape");
  await page.locator('.fy-nav-item:has-text("Fleet")').click();
  await page.locator("#t3-fleet .node").first().waitFor();
  await page.waitForTimeout(1_500);
  await save(page, "fleet");
});

const shots = [];
for (const [theme, scheme] of [["foyer", "dark"], ["foyer-coast", "light"], ["foyer-valley", "light"], ["foyer-orbit", "dark"]]) {
  const active = { foyer: "harbor", "foyer-coast": "coast", "foyer-valley": "valley", "foyer-orbit": "orbit" }[theme];
  shots.push(
    await opened({ ...look(theme, scheme), config: { ...config, wallpaper: { active } } }, async (page) => {
      await home(page);
      return (await picture(page)).toString("base64");
    }),
  );
}
await opened({ width: 1_600, height: 1_002 }, async (page) => {
  await page.setContent(
    `<style>body{margin:0;display:grid;grid-template-columns:1fr 1fr;gap:4px;background:#fff}img{width:100%;display:block}</style>${shots
      .map((shot) => `<img src="data:image/jpeg;base64,${shot}">`)
      .join("")}`,
  );
  await page.waitForTimeout(500);
  await page.screenshot({ type: "jpeg", quality: 84, path: Path.join(folder, "themes.jpg") });
  console.log("ok    themes.jpg");
});
