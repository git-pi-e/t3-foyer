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
    await page.goto(origin + new URL(link).pathname + new URL(link).hash);
    await page.waitForFunction(() => !location.pathname.startsWith("/pair"), undefined, { timeout: 30_000 });
  }
  const open = new Set();
  page.on("request", (request) => open.add(request.url()));
  for (const end of ["requestfinished", "requestfailed"]) page.on(end, (request) => open.delete(request.url()));
  await page.goto(origin).catch(async (error) => {
    await context.close();
    throw new Error(`${error.message}\nStill open: ${[...open].join(", ") || "nothing"}`);
  });
  await page.evaluate(
    ([saved, extra]) => {
      localStorage.removeItem("foyer:off");
      localStorage.setItem("foyer:config:v1", JSON.stringify(saved));
      for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value);
    },
    // The profile outlives each run, so the theme is always set and never left over.
    [config, { "foyer:faults": "{}", "t3code:theme": "t3-code", "t3code:theme-appearance-mode": scheme, ...storage }],
  );
  await page.reload();
  await page.waitForFunction(() => globalThis.__foyer?.started === true);
  await page.waitForTimeout(1_500);
  return { page, context, errors };
}

export const shots = process.env.LAB_SHOTS ?? Path.join(OS.tmpdir(), "foyer-shots");
FS.mkdirSync(shots, { recursive: true });
export const shoot = (page, name) => page.screenshot({ path: Path.join(shots, `${name}.png`) });
