// Loads a finished build in a headless browser before it is published.
// It needs no T3 server: the app has to boot, and Foyer has to start without a fault.
import * as FS from "node:fs";
import * as HTTP from "node:http";
import { createRequire } from "node:module";
import * as OS from "node:os";
import * as Path from "node:path";
import { pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".wasm": "application/wasm",
};

function serve(directory) {
  const server = HTTP.createServer((request, response) => {
    const path = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
    const file = Path.join(directory, path === "/" ? "index.html" : path);
    const inside = file.startsWith(directory + Path.sep);
    if (!inside || !FS.existsSync(file) || FS.statSync(file).isDirectory()) {
      // Page addresses get the app. Server calls get a clean failure.
      const page = (request.headers.accept ?? "").includes("text/html");
      response.writeHead(page ? 200 : 404, { "content-type": page ? "text/html" : "text/plain" });
      response.end(page ? FS.readFileSync(Path.join(directory, "index.html")) : "");
      return;
    }
    response.writeHead(200, { "content-type": TYPES[Path.extname(file)] ?? "application/octet-stream" });
    FS.createReadStream(file).pipe(response);
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

export function findBrowser() {
  const tools = Path.join(OS.homedir(), ".t3/tools/chrome-headless-shell");
  const headless = FS.existsSync(tools)
    ? FS.readdirSync(tools, { recursive: true })
        .map((name) => Path.join(tools, String(name)))
        .filter((file) => Path.basename(file) === "chrome-headless-shell" && FS.statSync(file).isFile())
    : [];
  return [
    process.env.FOYER_BROWSER,
    ...headless,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
  ].find((file) => file && FS.existsSync(file));
}

export async function loadPlaywright(upstream) {
  const require = createRequire(Path.join(upstream, "package.json"));
  const module = await import(pathToFileURL(require.resolve("playwright")).href);
  return module.chromium ?? module.default.chromium;
}

export async function smoke({ directory, upstream, say }) {
  const executablePath = findBrowser();
  if (!executablePath) {
    say("No Chrome or Chromium found, so the smoke test was skipped.");
    return;
  }
  say("Smoke test");
  const server = await serve(directory);
  const chromium = await loadPlaywright(upstream);
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: "load" });
    await page
      .waitForFunction(() => globalThis.__foyer?.started === true, undefined, { timeout: 20_000 })
      .catch(() => errors.push("Foyer did not start within 20 seconds"));
    await page
      .waitForFunction(() => (document.getElementById("root")?.childElementCount ?? 0) > 0, undefined, {
        timeout: 20_000,
      })
      .catch(() => errors.push("T3 Code did not render within 20 seconds"));
    if (errors.length > 0) throw new Error(`The smoke test failed.\n  ${errors.join("\n  ")}`);
  } finally {
    await browser.close();
    server.close();
  }
}
