// Measures what Foyer costs on top of stock T3 Code, in a throwaway lab of its own.
// node test/lab/perf.mjs <build folder> [--only start,idle,act,memory,stream] [--json out.json]
// node test/lab/perf.mjs --compare before.json after.json [--all]
// Stock means the same build with ?foyer=off, so the wrappers of the kernel are in both.
// --quick measures each thing once.
// It says what changed and not where. For that, open the lab in a browser's profiler, with a build made with FOYER_SOURCEMAP=1.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

const here = Path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length === 0 ? null : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
const round = (value) => (value === null ? null : Math.abs(value) >= 100 ? Math.round(value) : Math.round(value * 10) / 10);
const stat = (values) => {
  const real = values.filter((value) => typeof value === "number" && Number.isFinite(value));
  return real.length === 0 ? null : { median: round(median(real)), min: round(Math.min(...real)), max: round(Math.max(...real)), n: real.length };
};
const show = (entry) => (entry ? (entry.min === entry.max ? `${entry.median}` : `${entry.median} (${entry.min} to ${entry.max})`) : "-");

/**
 * How far a number moves between two runs of the same build, as a share and as a least amount.
 * Measured on this Mac by running one build twice: counts moved by 1%, paced counts by up to 4, thread time by up to 30%.
 */
const NOISE = { count: [0.03, 3], paced: [0.15, 4], cpu: [0.3, 5], wall: [0.6, 12] };

/** Prints what changed between two runs. Without --all, only what is larger than two runs of one build differ. */
function compare(beforeFile, afterFile, all) {
  const [before, after] = [beforeFile, afterFile].map((file) => JSON.parse(FS.readFileSync(file, "utf8")));
  const old = new Map(before.rows.map((row) => [row.id, row]));
  const lines = [];
  for (const row of after.rows) {
    const was = old.get(row.id);
    if (!was?.foyer || !row.foyer) continue;
    const change = row.foyer.median - was.foyer.median;
    if (change === 0) continue;
    const [share, least] = NOISE[row.kind] ?? NOISE.wall;
    const isLarge = Math.abs(change) > Math.max(least, Math.abs(was.foyer.median) * share);
    const isApart = row.foyer.min > was.foyer.max || row.foyer.max < was.foyer.min;
    const real = isLarge && (isApart || Math.min(row.foyer.n, was.foyer.n) < 2);
    if (!real && !all) continue;
    const percent = was.foyer.median === 0 ? "" : ` ${change > 0 ? "+" : ""}${Math.round((change / was.foyer.median) * 100)}%`;
    const extra = (entry) => (entry.stock ? round(entry.foyer.median - entry.stock.median) : null);
    lines.push({ real, text: `${real ? "      " : "noise "}${row.id.padEnd(48)} ${String(was.foyer.median).padStart(9)} -> ${String(row.foyer.median).padEnd(9)}${percent.padEnd(7)} ${row.unit.padEnd(6)} ${row.kind.padEnd(6)} over stock ${extra(was) ?? "-"} -> ${extra(row) ?? "-"}` });
  }
  console.log(`${before.meta.build} (${before.meta.source})  ->  ${after.meta.build} (${after.meta.source})`);
  console.log(all ? "Every row that differs. Those marked noise are within what two runs of one build differ by.\n" : "Rows that changed by more than two runs of one build differ. --all lists the rest.\n");
  for (const { text } of lines.sort((a, b) => Number(b.real) - Number(a.real))) console.log(text);
  if (lines.length === 0) console.log("Nothing changed beyond the noise.");
}

if (flag("--compare")) {
  compare(args[args.indexOf("--compare") + 1], args[args.indexOf("--compare") + 2], flag("--all"));
  process.exit(0);
}

const build = args[0] && !args[0].startsWith("--") ? Path.resolve(args[0]) : null;
if (!build || !FS.existsSync(Path.join(build, "index.html"))) {
  console.error("node test/lab/perf.mjs <build folder> [--only start,idle,act,memory,stream] [--json out.json] [--quick]\nnode test/lab/perf.mjs --compare before.json after.json");
  process.exit(2);
}
const only = option("--only")?.split(",") ?? ["start", "idle", "act", "memory", "stream"];
const quick = flag("--quick");
const REPS = quick ? 1 : 3;

const port = Number(process.env.LAB_PORT ?? 4_410);
process.env.LAB_HOME ??= FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-perf-"));
process.env.LAB_PORT = String(port);
process.env.LAB_ORIGIN = `http://127.0.0.1:${port}`;
const labHome = process.env.LAB_HOME;

// What runs in the page

/** Counts what wakes up, what React draws and what takes long. It is the same in both modes. */
function instrument() {
  if (globalThis.__perf) return;
  const timeout = globalThis.setTimeout.bind(globalThis);
  const Observer = globalThis.MutationObserver;
  const perf = { on: false, walk: false, callbacks: 0, renders: 0, commits: 0, long: [], events: [], marks: {} };
  globalThis.__perf = perf;
  const count = () => {
    if (perf.on) perf.callbacks += 1;
  };
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"]) {
    const original = globalThis[name];
    if (typeof original !== "function") continue;
    globalThis[name] = function (callback, ...rest) {
      if (typeof callback !== "function") return original.call(this, callback, ...rest);
      return original.call(this, function (...given) {
        count();
        return callback.apply(this, given);
      }, ...rest);
    };
  }
  for (const name of ["MutationObserver", "ResizeObserver", "IntersectionObserver"]) {
    const Original = globalThis[name];
    if (typeof Original !== "function") continue;
    globalThis[name] = class extends Original {
      constructor(callback, options) {
        super(function (...given) {
          count();
          return callback.apply(this, given);
        }, options);
      }
    };
  }
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.long.push(Math.round(entry.duration));
  }).observe({ type: "longtask", buffered: true });
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) perf.events.push(Math.round(entry.duration));
  }).observe({ type: "event", durationThreshold: 16, buffered: true });

  const stamp = (name) => {
    perf.marks[name] ??= Math.round(performance.now());
  };
  let started;
  Object.defineProperty(globalThis, "__foyer", {
    configurable: true,
    get: () => started,
    set: (next) => {
      started = next;
      stamp("foyerStarted");
    },
  });
  const seen = new Observer(() => {
    if (!perf.marks.usable && document.querySelector("[data-thread-item]")) {
      stamp("usable");
      timeout(() => seen.disconnect(), 3_000);
    }
    if (!perf.marks.foyerShown && document.querySelector(".fy-nav, .fy-hero, .fy-header-controls")) stamp("foyerShown");
  });
  seen.observe(document, { childList: true, subtree: true });

  // React calls this after each commit, also in a production build.
  const walk = (root) => {
    const stack = [root];
    while (stack.length > 0) {
      const fiber = stack.pop();
      const before = fiber.alternate;
      if ((fiber.tag === 0 || fiber.tag === 1 || fiber.tag === 11 || fiber.tag === 14 || fiber.tag === 15) && (before === null || fiber.flags & 1)) {
        perf.renders += 1;
      }
      if (before === null || fiber.child !== before.child) for (let child = fiber.child; child; child = child.sibling) stack.push(child);
    }
  };
  const renderers = new Map();
  Object.defineProperty(globalThis, "__REACT_DEVTOOLS_GLOBAL_HOOK__", {
    configurable: true,
    value: {
      renderers,
      supportsFiber: true,
      isDisabled: false,
      inject: (renderer) => renderers.set(renderers.size + 1, renderer).size,
      onCommitFiberRoot: (_id, root) => {
        if (!perf.on) return;
        perf.commits += 1;
        if (perf.walk) walk(root.current);
      },
      onPostCommitFiberRoot: () => {},
      onCommitFiberUnmount: () => {},
      onScheduleFiberRoot: () => {},
      setStrictMode: () => {},
      checkDCE: () => {},
      on: () => {},
      off: () => {},
      emit: () => {},
      sub: () => () => {},
    },
  });

  perf.begin = (walk) => void Object.assign(perf, { on: true, walk, callbacks: 0, renders: 0, commits: 0, long: [], events: [] });
  perf.end = () => {
    perf.on = false;
    const { callbacks, renders, commits, long, events } = perf;
    return { callbacks, renders, commits, long, events };
  };
}

// The lab and the browser

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const lab = CP.spawn(process.execPath, [Path.join(here, "start.mjs"), build], { env: process.env });
let labSaid = "";
const cleanUp = async () => {
  if (lab.exitCode === null) {
    const ended = new Promise((resolve) => lab.on("exit", resolve));
    lab.kill();
    await Promise.race([ended, sleep(8_000)]);
  }
  FS.rmSync(labHome, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
};
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => void cleanUp().finally(() => process.exit(1)));
await new Promise((resolve, reject) => {
  for (const stream of [lab.stdout, lab.stderr]) {
    stream.on("data", (data) => {
      labSaid += data;
      if (labSaid.includes("ready ")) resolve();
    });
  }
  lab.on("exit", () => reject(new Error(`The lab did not start.\n${labSaid}`)));
});

const began = performance.now();
const { openLab, origin: address } = await import("./browser.mjs");
const { startThread } = await import("./cli.mjs");
const { FEATURE_IDS } = await import("../../src/core/config.ts");

const themes = Path.join(labHome, "t3/userdata/themes");
const theme = option("--theme") ?? process.env.LAB_THEME ?? (FS.existsSync(Path.join(themes, "cloudbreaker-evening.json")) ? "cloudbreaker-evening" : "foyer");
const CATEGORIES = [
  { id: "shop", label: "Shop", icon: "briefcase", colour: "amber", project: "Paper Shop" },
  { id: "guide", label: "Guide", icon: "book", colour: "teal", project: "Gallery Guide" },
  { id: "trail", label: "Trail", icon: "compass", colour: "violet", project: "Trail Notes" },
];
const { page, context, errors } = await openLab({
  scheme: "dark",
  storage: { "t3code:theme": theme, "t3code:theme-appearance-mode": "dark" },
  config: {
    name: "Ada",
    vault: { path: `${labHome}/vault` },
    features: Object.fromEntries(FEATURE_IDS.map((id) => [id, true])),
    categories: CATEGORIES.map(({ project: _project, ...category }) => category),
  },
});
const client = await context.newCDPSession(page);
await client.send("Performance.enable", { timeDomain: "threadTicks" });
await client.send("Network.enable");
await context.addInitScript(instrument);

/** Scripts and styles that arrive, with their size on disk, which no compression changes. */
const requests = new Map();
let fetched = [];
client.on("Network.requestWillBeSent", ({ requestId, request, type }) => requests.set(requestId, { url: request.url, type }));
client.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => {
  const request = requests.get(requestId);
  if (!request || !request.url.startsWith(address) || !/^(Script|Stylesheet|Font|Image|Document)$/.test(request.type)) return;
  const path = decodeURIComponent(new URL(request.url).pathname);
  const file = Path.join(build, path);
  const onDisk = path !== "/" && FS.existsSync(file) && FS.statSync(file).isFile();
  fetched.push({ path, type: request.type, bytes: onDisk ? FS.statSync(file).size : encodedDataLength });
});

let hasCategories = true;
try {
  const bar = page.locator(".fy-categories");
  for (const { label, project } of CATEGORIES) {
    await bar.getByRole("button", { name: label, exact: true }).click({ timeout: 5_000 });
    await page.getByRole("button", { name: `Add projects to ${label}` }).click({ timeout: 5_000 });
    await page.locator(".fy-popover:popover-open").getByRole("checkbox", { name: project }).check({ timeout: 5_000 });
    await page.keyboard.press("Escape");
    await sleep(250);
  }
  await bar.getByRole("button", { name: "All", exact: true }).click();
} catch (error) {
  hasCategories = false;
  console.error(`Categories could not be filled, so swiping is left out: ${String(error.message).split("\n")[0]}`);
}

// The scripted agents of the demo threads need a moment to finish.
for (let turn = 0; turn < 30; turn += 1) {
  const working = await page.evaluate(() => Number(/Working\s*(\d+)/.exec(document.querySelector('[data-slot="sidebar-inner"]')?.textContent ?? "")?.[1] ?? 0));
  if (working <= 1) break;
  await sleep(1_000);
}

const read = async () => Object.fromEntries((await client.send("Performance.getMetrics")).metrics.map(({ name, value }) => [name, value]));
const between = (before, after) => ({
  script: (after.ScriptDuration - before.ScriptDuration) * 1_000,
  task: (after.TaskDuration - before.TaskDuration) * 1_000,
  styles: after.RecalcStyleCount - before.RecalcStyleCount,
  styleMs: (after.RecalcStyleDuration - before.RecalcStyleDuration) * 1_000,
  layouts: after.LayoutCount - before.LayoutCount,
  layoutMs: (after.LayoutDuration - before.LayoutDuration) * 1_000,
  // Every thread of the page's process, so also compiling, garbage and drawing off the main thread.
  process: (after.ProcessTime - before.ProcessTime) * 1_000,
});

let mode = "foyer";
async function load(next) {
  mode = next;
  await page.evaluate((off) => {
    if (off) localStorage.setItem("foyer:off", "1");
    else localStorage.removeItem("foyer:off");
    sessionStorage.setItem("t3code:sidebar-project-scope:v1", "[]");
    sessionStorage.setItem("foyer:category:v1", "{}");
  }, next === "stock");
  await page.goto(address);
  await page.waitForFunction((foyer) => document.querySelector("[data-thread-item]") && (!foyer || globalThis.__foyer?.started === true), next === "foyer", { timeout: 30_000 });
  await sleep(1_500);
}

/** One measured stretch. What the page counted comes back with what Chrome counted. */
async function measured(work, { walk = false } = {}) {
  fetched = [];
  await page.evaluate((each) => globalThis.__perf.begin(each), walk);
  const before = await read();
  const ok = (await work()) !== false;
  const after = await read();
  const seen = await page.evaluate(() => globalThis.__perf.end());
  return {
    ok,
    ...between(before, after),
    commits: seen.commits,
    callbacks: seen.callbacks,
    longest: Math.max(0, ...seen.long),
    event: Math.max(0, ...seen.events),
    renders: seen.renders,
    loaded: fetched.filter(({ type }) => type === "Script" || type === "Stylesheet").reduce((sum, { bytes }) => sum + bytes, 0),
  };
}

// Results

const rows = [];
const samples = new Map();
/** One number of one repetition. `kind` says how far it can be trusted: count, cpu or wall. */
function add(id, unit, kind, value) {
  if (!samples.has(id)) samples.set(id, { unit, kind, foyer: [], stock: [] });
  samples.get(id)[mode].push(value);
}
const addAll = (prefix, result, fields) => {
  for (const [field, unit, kind] of fields) add(`${prefix}.${field}`, unit, kind, result[field]);
};
// A paced count depends a little on where the frames fall. The time of the whole process includes other threads, so it moves most.
const COST = [["script", "ms", "cpu"], ["task", "ms", "cpu"], ["styles", "count", "paced"], ["styleMs", "ms", "cpu"], ["layouts", "count", "paced"], ["layoutMs", "ms", "cpu"], ["process", "ms", "wall"], ["commits", "count", "paced"], ["callbacks", "count", "paced"]];
const FELT = [["longest", "ms", "wall"], ["event", "ms", "wall"]];

/**
 * Chrome's own trace of a stretch: frames drawn and dropped, time for painting, and how many elements got their style worked out again.
 */
async function traced(work) {
  const events = [];
  const onData = ({ value }) => events.push(...value);
  client.on("Tracing.dataCollected", onData);
  const includedCategories = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame"];
  await client.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories } });
  const result = await work();
  const done = new Promise((resolve) => client.once("Tracing.tracingComplete", resolve));
  await client.send("Tracing.end");
  await done;
  client.off("Tracing.dataCollected", onData);
  const time = {};
  const times = {};
  let restyled = 0;
  for (const { name, dur = 0, args } of events) {
    time[name] = (time[name] ?? 0) + dur / 1_000;
    times[name] = (times[name] ?? 0) + 1;
    if (name === "UpdateLayoutTree") restyled += args?.elementCount ?? 0;
  }
  const sum = (...names) => names.reduce((total, name) => total + (time[name] ?? 0), 0);
  return { result, restyled, frames: times.DrawFrame ?? 0, dropped: times.DroppedFrame ?? 0, paint: sum("Paint", "PrePaint", "Layerize", "Commit"), raster: sum("RasterTask", "ImageDecodeTask", "Decode Image", "GPUTask") };
}

// Scenarios

const header = () => page.locator("[data-chat-header]");
const center = async (locator, part = 0.5) => {
  // A row further down the list is out of sight, and a click there would hit what lies over it.
  await locator.first().scrollIntoViewIfNeeded({ timeout: 3_000 }).catch(() => {});
  const box = await locator.first().boundingBox({ timeout: 5_000 });
  return box ? [box.x + Math.min(box.width * part, part < 0.5 ? 70 : box.width), box.y + box.height / 2] : null;
};
const rowOf = (title) => page.locator("[data-thread-item]:visible", { hasText: title });
const openByClick = async (title) => {
  for (let turn = 0; turn < 10; turn += 1) {
    if ((await header().innerText().catch(() => "")).includes(title)) return;
    await rowOf(title).first().click({ timeout: 3_000 }).catch(() => {});
    await sleep(300);
  }
};
const goHome = async () => {
  await page.locator('a[aria-label="T3 Code home"]').first().click();
  await sleep(700);
};
const THREADS = ["Museum map filters", "Weekend exhibitions", "Packing list", "Write the gallery guide"];
const TEXT = "The quick brown fox jumps over the lazy dog near the old mill".slice(0, 60);
const composer = () => page.locator(".composer-tiptap, [contenteditable=true]").first();
const pill = (name) => header().locator(`button[title="${name}"], button[aria-label="${name}"], button[data-label="${name}"]`).first();

/** Loads the app afresh, and gives the files that arrived. */
async function start(reps) {
  const set = new Map();
  for (let rep = 0; rep < reps; rep += 1) {
    fetched = [];
    const zero = await read();
    const from = performance.now();
    await page.goto(address, { waitUntil: "load" });
    await sleep(Math.max(500, 4_000 - (performance.now() - from)));
    const after = await read();
    // A new page starts its counters at zero. Only the time of the whole process goes on.
    const before = { ...Object.fromEntries(Object.keys(zero).map((key) => [key, 0])), ProcessTime: zero.ProcessTime };
    for (const entry of fetched) set.set(entry.path, entry);
    const marks = await page.evaluate(() => ({ ...globalThis.__perf.marks, paint: Math.round(performance.getEntriesByType("paint").find(({ name }) => name === "first-contentful-paint")?.startTime ?? 0) }));
    const cost = between(before, after);
    addAll("start.first4s", cost, COST.slice(0, 7));
    add("start.firstPaint", "ms", "wall", marks.paint);
    add("start.usable", "ms", "wall", marks.usable ?? null);
    if (mode === "foyer") {
      add("start.foyerStarted", "ms", "wall", marks.foyerStarted ?? null);
      add("start.foyerShown", "ms", "wall", marks.foyerShown ?? null);
    }
    for (const type of ["Script", "Stylesheet", "Image", "Font"]) {
      const files = fetched.filter((entry) => entry.type === type);
      add(`start.${type.toLowerCase()}s`, "files", "count", files.length);
      add(`start.${type.toLowerCase()}Bytes`, "kB", "count", files.reduce((sum, { bytes }) => sum + bytes, 0) / 1_000);
    }
  }
  return set;
}

async function idle(name, prepare) {
  await prepare();
  await sleep(1_500);
  const { result: windows, ...painted } = await traced(async () => {
    const all = [];
    for (let rep = 0; rep < 3; rep += 1) all.push(await measured(() => sleep(quick ? 1_500 : 2_500), { walk: true }));
    return all;
  });
  const scale = 10 / (quick ? 1.5 : 2.5);
  for (const result of windows) {
    for (const [field, unit, kind] of COST) add(`idle.${name}.${field} per 10 s`, unit, kind, result[field] * scale);
    add(`idle.${name}.renders per 10 s`, "count", "count", result.renders * scale);
  }
  const whole = 10 / (3 * (quick ? 1.5 : 2.5));
  add(`idle.${name}.frames drawn per 10 s`, "count", "count", painted.frames * whole);
  add(`idle.${name}.elements restyled per 10 s`, "count", "count", painted.restyled * whole);
  add(`idle.${name}.paint per 10 s`, "ms", "wall", painted.paint * whole);
  add(`idle.${name}.raster per 10 s`, "ms", "wall", painted.raster * whole);
}

/**
 * One interaction: `prepare` is not measured and gives what `act` needs.
 * The first time is listed apart, because code that loads late arrives then.
 */
async function interaction(name, prepare, act) {
  const run = async (options) => {
    const given = await prepare();
    return measured(() => act(given), options);
  };
  let first = await run();
  // A list that still moves can take the first click away, and that says nothing about speed.
  if (!first.ok) first = await run();
  add(`act.${name}.first.script`, "ms", "cpu", first.script);
  add(`act.${name}.first.loaded`, "kB", "count", first.loaded / 1_000);
  let late = first.ok ? 0 : 1;
  for (let rep = 0; rep < REPS; rep += 1) {
    const result = await run();
    if (!result.ok) late += 1;
    else addAll(`act.${name}`, result, [...COST, ...FELT]);
  }
  // One more time with everything watched, which costs too much to count as a time.
  const given = await prepare();
  const { result: watched, ...trace } = await traced(() => measured(() => act(given), { walk: true }));
  add(`act.${name}.renders`, "count", "count", watched.renders);
  add(`act.${name}.restyled`, "count", "count", trace.restyled);
  add(`act.${name}.dropped`, "count", "wall", trace.dropped);
  add(`act.${name}.paint`, "ms", "wall", trace.paint);
  add(`act.${name}.raster`, "ms", "wall", trace.raster);
  add(`act.${name}.late`, "count", "count", late);
}

async function interactions() {
  // Always the same thread, so that the repetitions differ by chance alone.
  await interaction("open a thread", async () => {
    await goHome();
    const title = THREADS[0];
    return { title, at: await center(rowOf(title), 0.3) };
  }, async ({ title, at }) => {
    await page.mouse.click(...at);
    await sleep(700);
    return (await header().innerText()).includes(title);
  });

  await openByClick(THREADS[0]);
  let flip = 0;
  await interaction("switch threads", async () => {
    const title = THREADS[++flip % 2];
    await page.mouse.move(700, 500);
    return { title, at: await center(rowOf(title), 0.3) };
  }, async ({ title, at }) => {
    await page.mouse.click(...at);
    await sleep(600);
    return (await header().innerText()).includes(title);
  });

  await interaction("type 60 characters", async () => {
    await composer().click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await sleep(200);
  }, async () => {
    await page.keyboard.type(TEXT, { delay: 8 });
    await sleep(350);
    return (await composer().innerText()).trim().length === TEXT.length;
  });
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");

  await interaction("open Home", async () => {
    await openByClick(THREADS[0]);
    await page.mouse.move(700, 500);
    return center(page.locator('a[aria-label="T3 Code home"]'));
  }, async (at) => {
    await page.mouse.click(...at);
    await sleep(800);
    return page.evaluate((foyer) => (foyer ? document.querySelector(".fy-hero") !== null : location.pathname.startsWith("/draft")), mode === "foyer");
  });
  if (mode === "stock") return;

  await openByClick(THREADS[3]);
  for (const name of ["Decisions", "Artifacts", "Loops", "Context", "Cache and tokens"]) {
    if ((await pill(name).count()) === 0) {
      console.error(`No button named ${name} in the header, so it is left out.`);
      continue;
    }
    await interaction(`panel ${name}`, () => center(pill(name)), async (at) => {
      await page.mouse.click(...at);
      await sleep(400);
      const open = await page.evaluate(() => document.querySelector(".fy-popover:popover-open") !== null);
      await page.keyboard.press("Escape");
      await sleep(300);
      return open;
    });
  }
  if ((await pill("Activity").count()) > 0) {
    await interaction("panel Activity", () => center(pill("Activity")), async (at) => {
      await page.mouse.click(...at);
      await sleep(500);
      const open = await page.evaluate(() => document.querySelector(".fy-activity") !== null);
      await page.mouse.click(...at);
      await sleep(400);
      return open;
    });
  }

  if (hasCategories) {
    const pressed = () => page.locator('.fy-category-dots [aria-pressed="true"]').getAttribute("aria-label");
    const swipe = async (push) => {
      for (const part of [0.3, 0.6, 0.9, 1.1, 1.2, 1.1, 0.8, 0.5, 0.3, 0.15, 0.05]) {
        await page.mouse.wheel(push * part, 0);
        await sleep(16);
      }
      await sleep(650);
    };
    await interaction("swipe to a category and back", async () => {
      await page.locator(".fy-categories").getByRole("button", { name: "All", exact: true }).click();
      await page.mouse.move(120, 600);
      await sleep(300);
    }, async () => {
      await swipe(20);
      const there = await pressed();
      await swipe(-20);
      return there.trim() === CATEGORIES[0].label && (await pressed()).trim() === "All";
    });
  }

  await interaction("open and close Customize", () => center(page.getByRole("button", { name: "Customize Foyer" }).last()), async (at) => {
    await page.mouse.click(...at);
    await sleep(600);
    const open = await page.evaluate(() => document.querySelector(".fy-settings") !== null);
    await page.keyboard.press("Escape");
    await sleep(400);
    return open;
  });

  await interaction("open and close Fleet", () => center(page.locator(".fy-nav-item", { hasText: "Fleet" })), async (at) => {
    await page.mouse.click(...at);
    await sleep(1_300);
    const cards = await page.locator("#t3-fleet .node").count();
    await page.keyboard.press("Escape");
    await sleep(600);
    return cards > 0;
  });
}

async function memory() {
  await load(mode);
  const snapshot = async () => {
    await sleep(800);
    await client.send("HeapProfiler.collectGarbage");
    await client.send("HeapProfiler.collectGarbage");
    const now = await read();
    return { nodes: now.Nodes, listeners: now.JSEventListeners, heap: now.JSHeapUsedSize / 1_048_576 };
  };
  const round1 = async () => {
    for (let turn = 0; turn < 25; turn += 1) {
      const at = await center(rowOf(THREADS[turn % 4]), 0.3);
      if (at) await page.mouse.click(...at);
      await sleep(90);
    }
    if (mode === "foyer") {
      for (const name of ["Decisions", "Context", "Artifacts", "Loops", "Decisions"]) {
        if ((await pill(name).count()) === 0) continue;
        await pill(name).click({ timeout: 5_000 });
        await sleep(250);
        await page.keyboard.press("Escape");
        await sleep(150);
      }
    }
    await goHome();
  };
  await goHome();
  const atStart = await snapshot();
  await round1();
  const half = await snapshot();
  await round1();
  const end = await snapshot();
  for (const [field, unit] of [["nodes", "count"], ["listeners", "count"], ["heap", "MB"]]) {
    add(`memory.${field} after start`, unit, field === "heap" ? "wall" : "count", atStart[field]);
    add(`memory.${field} growth, first 25 switches`, unit, field === "heap" ? "wall" : "count", half[field] - atStart[field]);
    add(`memory.${field} growth, next 25 switches`, unit, field === "heap" ? "wall" : "count", end[field] - half[field]);
  }
}

async function stream() {
  const title = `Stream ${mode} ${Math.round(performance.now())}`;
  startThread("gallery-guide", title, `[many 140] Count the shelves`);
  const working = () => page.evaluate(() => Number(/Working\s*(\d+)/.exec(document.querySelector('[data-slot="sidebar-inner"]')?.textContent ?? "")?.[1] ?? 0));
  for (let turn = 0; turn < 40 && (await working()) < 2; turn += 1) await sleep(150);
  // T3 keeps running threads in a section of their own, which is folded until someone opens it.
  if ((await rowOf(title).count()) === 0) await page.locator('[data-slot="sidebar-inner"] button', { hasText: /^Working/ }).first().click({ timeout: 3_000 }).catch(() => {});
  await rowOf(title).first().waitFor({ timeout: 8_000 });
  await openByClick(title);
  await sleep(600);
  const before = await working();
  for (let second = 0; second < (quick ? 2 : 4); second += 1) {
    const result = await measured(() => sleep(1_000));
    addAll("stream.per second", result, COST);
  }
  const { result: watched, ...trace } = await traced(() => measured(() => sleep(2_000), { walk: true }));
  // The two seconds start at another place in the stream each time, so these move more than other counts.
  add("stream.per second.renders", "count", "paced", watched.renders / 2);
  add("stream.per second.restyled", "count", "paced", trace.restyled / 2);
  add("stream.per second.frames drawn", "count", "wall", trace.frames / 2);
  add("stream.per second.paint", "ms", "wall", trace.paint / 2);
  const after = await working();
  if (before < 2 || after < 2) add("stream.ended early", "count", "count", 1);
}

let failed = null;
const startFiles = {};
const modes = ["foyer", "stock"];
const phases = {};
const timed = async (name, work) => {
  const from = performance.now();
  await work();
  phases[name] = (phases[name] ?? 0) + Math.round((performance.now() - from) / 1_000);
};
try {
  for (const next of only.includes("start") ? modes : []) {
    await timed("start", async () => {
      await load(next);
      startFiles[next] = await start(REPS);
    });
  }
  for (const next of modes) {
    if (only.includes("idle")) {
      await timed("idle", async () => {
        await load(next);
        await idle("Home", goHome);
        await idle("thread", () => openByClick(THREADS[0]));
      });
    }
    if (only.includes("act")) {
      await timed("act", async () => {
        await load(next);
        await interactions();
      });
    }
    if (only.includes("memory")) {
      mode = next;
      await timed("memory", memory);
    }
  }
  if (only.includes("stream")) {
    for (const next of modes) {
      await timed("stream", async () => {
        await load(next);
        await stream();
      });
    }
  }
} catch (error) {
  failed = error;
  await page.screenshot({ path: Path.join(OS.tmpdir(), "foyer-perf-failed.png") }).catch(() => {});
}

// The report

if (startFiles.foyer && startFiles.stock) {
  const added = [...startFiles.foyer.values()].filter(({ path }) => !startFiles.stock.has(path));
  const sum = (type) => added.filter((entry) => entry.type === type).reduce((total, { bytes }) => total + bytes, 0) / 1_000;
  mode = "foyer";
  for (const type of ["Script", "Stylesheet", "Image", "Font"]) add(`start.only Foyer.${type.toLowerCase()}Bytes`, "kB", "count", sum(type));
}
const sections = [...new Set([...samples.keys()].map((id) => id.split(".")[0]))];
for (const section of sections) {
  for (const [id, { unit, kind, foyer, stock }] of samples) {
    if (id.split(".")[0] === section) rows.push({ id, unit, kind, foyer: stat(foyer), stock: stat(stock) });
  }
}

const marker = JSON.parse(FS.readFileSync(Path.join(build, ".foyer-build.json"), "utf8"));
const result = {
  meta: {
    build,
    source: marker.source ?? "unknown",
    t3: marker.t3,
    theme,
    repetitions: REPS,
    load: OS.loadavg().map((value) => Math.round(value * 10) / 10),
    seconds: Math.round((performance.now() - began) / 1_000),
    phases,
    pageErrors: errors.length,
  },
  rows,
};

if (option("--json")) FS.writeFileSync(option("--json"), JSON.stringify(result, null, 1));

console.log(`Build ${build}, T3 Code ${marker.t3}, theme ${theme}. Medians of ${REPS}, with the lowest and highest in brackets.\n`);
const line = (...cells) => console.log(cells.map((cell, index) => String(cell).padEnd([56, 8, 8, 32, 32, 0][index])).join(""));
line("Measure", "unit", "kind", "stock", "Foyer", "Foyer adds");
for (const { id, unit, kind, foyer, stock } of rows) {
  line(id, unit, kind, show(stock), show(foyer), foyer && stock ? round(foyer.median - stock.median) : "");
}
console.log(`\n${result.meta.seconds} s (${Object.entries(phases).map(([name, seconds]) => `${name} ${seconds}`).join(", ")})${errors.length > 0 ? `, and the page reported ${errors.length} errors: ${errors[0]}` : ""}`);
if (failed) console.error(`\nStopped early: ${failed.stack ?? failed}`);

await context.close();
await cleanUp();
process.exit(failed ? 1 : 0);
