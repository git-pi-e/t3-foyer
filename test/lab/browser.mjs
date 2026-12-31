// A signed-in headless browser on the test lab, for screenshots and checks.
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { findBrowser, loadPlaywright } from "../../engine/smoke.mjs";

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "../..");
const lab = process.env.LAB_HOME ?? "/tmp/foyer-lab";
export const origin = process.env.LAB_ORIGIN ?? "http://127.0.0.1:3988";
export const labFolder = lab;

/** LAB_SHARD=1/3 takes every third entry. run.mjs sets it to split a suite over several labs. */
const [shard, shards] = (process.env.LAB_SHARD ?? "0/1").split("/").map(Number);
export const mine = (index) => index % shards === shard;

export async function openLab({ width = 1440, height = 900, config = {}, storage = {}, scheme = "light" } = {}) {
  const chromium = await loadPlaywright(Path.join(root, ".upstream/t3code/apps/web"));
  const profile = Path.join(lab, "browser");
  const first = !FS.existsSync(profile);
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: findBrowser(),
    headless: true,
    viewport: { width, height },
    colorScheme: scheme,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error" && message.text().includes("[foyer]")) errors.push(message.text());
  });
  if (first) {
    const link = /https?:\/\/\S*\/pair#\S+/.exec(FS.readFileSync(Path.join(lab, "pair.txt"), "utf8"))[0];
    // T3 loads itself again right after pairing, which would cut off a page load in the same tab.
    const pairing = await context.newPage();
    await pairing.goto(origin + new URL(link).pathname + new URL(link).hash);
    await pairing.waitForFunction(() => !location.pathname.startsWith("/pair"), undefined, { timeout: 30_000 });
    await pairing.close();
  }
  await page.goto(origin);
  await page.evaluate(
    async ([saved, extra]) => {
      localStorage.removeItem("foyer:off");
      // T3 remembers its project filter, and a category of an earlier check would still hide threads.
      sessionStorage.setItem("t3code:sidebar-project-scope:v1", "[]");
      sessionStorage.setItem("foyer:category:v1", "{}");
      localStorage.setItem("foyer:config:v1", JSON.stringify(saved));
      for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value);
      await new Promise((resolve) => {
        const request = indexedDB.deleteDatabase("fleet.drawing");
        request.onsuccess = request.onerror = resolve;
      });
    },
    // The profile outlives each run, so the theme and the canvas are always set and never left over.
    [config, { "foyer:activity:v1": "{}", "fleet.canvas.v1": "{}", "fleet.drawing.unsaved": "[]", "t3code:theme": "t3-code", "t3code:theme-appearance-mode": scheme, ...storage }],
  );
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await page.waitForTimeout(1_500);
  return { page, context, errors };
}

/** Opens a thread from T3's list, which moves its rows around while agents finish. */
export async function openThread(page, title) {
  const row = page.locator("[data-thread-item]", { hasText: title }).first();
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await row.click({ timeout: 3_000 }).catch(() => {});
    await page.waitForTimeout(300);
    if ((await page.locator("[data-chat-header]").innerText()).includes(title)) return;
  }
  throw new Error(`The thread ${title} did not open.`);
}

/** Drags the corner of a card in Fleet until it is large enough for a chat. */
export async function enlargeCard(page, title) {
  const corner = page.locator("#t3-fleet .node", { hasText: title }).first().locator(".resize");
  const { x, y, width, height } = await corner.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + 120, y + 120, { steps: 5 });
  await page.mouse.move(x + 320, y + 380, { steps: 8 });
  await page.mouse.up();
}

export const shots = process.env.LAB_SHOTS ?? Path.join(OS.tmpdir(), "foyer-shots");
FS.mkdirSync(shots, { recursive: true });
export const shoot = (page, name) => page.screenshot({ path: Path.join(shots, `${name}.png`) });
