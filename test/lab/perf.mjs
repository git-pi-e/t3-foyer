// Measures what Foyer costs on top of stock T3 Code, in a throwaway lab of its own.
// node test/lab/perf.mjs <build folder> [--only start,idle,act,memory,stream] [--json out.json] [--md out.md]
// node test/lab/perf.mjs --compare before.json after.json [--all]
// node test/lab/perf.mjs --render run.json [--md out.md]
// Stock means the same build with ?foyer=off, so the wrappers of the kernel are in both.
// --stock <earlier.json> takes the stock numbers from an earlier run, which saves a third of the time.
// --quick measures each thing once. --profile adds the functions that took the most time.
// A build made with FOYER_SOURCEMAP=1 names functions by their source file and line.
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
  if (before.meta.maps !== after.meta.maps) console.log("One build has source maps and the other has none, so the counts of Foyer's components cannot be compared.");
  console.log(all ? "Every row that differs. Those marked noise are within what two runs of one build differ by.\n" : "Rows that changed by more than two runs of one build differ. --all lists the rest.\n");
  for (const { text } of lines.sort((a, b) => Number(b.real) - Number(a.real))) console.log(text);
  if (lines.length === 0) console.log("Nothing changed beyond the noise.");
}

if (flag("--compare")) {
  compare(args[args.indexOf("--compare") + 1], args[args.indexOf("--compare") + 2], flag("--all"));
  process.exit(0);
}
if (flag("--render")) {
  const page = report(JSON.parse(FS.readFileSync(option("--render"), "utf8")));
  if (option("--md")) FS.writeFileSync(option("--md"), `${page}\n`);
  else console.log(page);
  process.exit(0);
}

const build = args[0] && !args[0].startsWith("--") ? Path.resolve(args[0]) : null;
if (!build || !FS.existsSync(Path.join(build, "index.html"))) {
  console.error("node test/lab/perf.mjs <build folder> [--only start,idle,act,memory,stream] [--json out.json] [--md out.md] [--profile] [--quick]\nnode test/lab/perf.mjs --compare before.json after.json");
  process.exit(2);
}
const only = option("--only")?.split(",") ?? ["start", "idle", "act", "memory", "stream"];
const quick = flag("--quick");
const profiling = flag("--profile");
const REPS = quick ? 1 : 3;

const port = Number(process.env.LAB_PORT ?? 4_410);
const ownHome = !process.env.LAB_HOME;
process.env.LAB_HOME ??= FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-perf-"));
process.env.LAB_PORT = String(port);
process.env.LAB_ORIGIN = `http://127.0.0.1:${port}`;
const labHome = process.env.LAB_HOME;

// Source maps

const maps = new Map();
const hasMaps = FS.readdirSync(Path.join(build, "assets")).some((name) => name.endsWith(".js.map"));
const DIGIT = new Int8Array(128).fill(-1);
[..."ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"].forEach((letter, index) => (DIGIT[letter.charCodeAt(0)] = index));

/** One flat list for each line of the bundle: column, source, line and column there, and so on. */
function decode(mappings) {
  const lines = [];
  let line = [];
  let [column, source, sourceLine, sourceColumn] = [0, 0, 0, 0];
  const fields = [];
  for (let at = 0; at <= mappings.length; ) {
    const code = at < mappings.length ? mappings.charCodeAt(at) : 59;
    if (code === 59 || code === 44) {
      if (fields.length > 0) {
        column += fields[0];
        if (fields.length >= 4) {
          source += fields[1];
          sourceLine += fields[2];
          sourceColumn += fields[3];
          line.push(column, source, sourceLine, sourceColumn);
        } else line.push(column, -1, 0, 0);
        fields.length = 0;
      }
      if (code === 59) {
        lines.push(line);
        line = [];
        column = 0;
      }
      at += 1;
      continue;
    }
    let [value, shift, digit] = [0, 0, 0];
    do {
      digit = DIGIT[mappings.charCodeAt(at++)];
      value |= (digit & 31) << shift;
      shift += 5;
    } while (digit & 32);
    fields.push(value & 1 ? -(value >>> 1) : value >>> 1);
  }
  return lines;
}

function mapOf(file) {
  if (!maps.has(file)) {
    const path = Path.join(build, "assets", `${file}.map`);
    if (!FS.existsSync(path)) maps.set(file, null);
    else {
      const { sources, sourcesContent = [], mappings } = JSON.parse(FS.readFileSync(path, "utf8"));
      maps.set(file, { sources, text: sourcesContent, lines: decode(mappings), split: new Map() });
    }
  }
  return maps.get(file);
}

const foyerOnly = new Set();
const stockScripts = new Set();
const looks = new Map();
/** Without source maps, a bundle counts as Foyer's when stock T3 never loads it and it names one of Foyer's classes. */
function isFoyerFile(file) {
  if (!file || stockScripts.has(file)) return false;
  if (!looks.has(file)) {
    const path = Path.join(build, "assets", file);
    looks.set(file, foyerOnly.has(file) || (FS.existsSync(path) && /["'`]fy-[a-z]/.test(FS.readFileSync(path, "utf8"))));
  }
  return looks.get(file);
}
const nameIn = (text) =>
  /class\s+([\w$]+)/.exec(text)?.[1] ?? /function\s*\*?\s*([\w$]+)/.exec(text)?.[1] ??/(?:const|let|var)\s+([\w$]+)\s*=/.exec(text)?.[1] ?? /([\w$]+)\s*[:=(]\s*(?:async\s*)?(?:\(|function)/.exec(text)?.[1] ?? "";

/** Where a place in a bundle comes from. Lines and columns count from zero. */
function origin(url, line, column) {
  const file = decodeURIComponent(String(url).split("/assets/")[1] ?? "").split("?")[0];
  const map = file ? mapOf(file) : null;
  const guessed = isFoyerFile(file);
  const plain = { foyer: guessed, kind: guessed ? "foyer" : "t3", where: file ? `${file}:${line + 1}:${column + 1}` : String(url).slice(-60), name: "" };
  const segments = map?.lines[line];
  if (!segments || segments.length === 0) return plain;
  let [low, high] = [0, segments.length / 4 - 1];
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (segments[middle * 4] <= column) low = middle;
    else high = middle - 1;
  }
  const source = map.sources[segments[low * 4 + 1]];
  if (source === undefined) return plain;
  const sourceLine = segments[low * 4 + 2];
  if (!map.split.has(source)) map.split.set(source, (map.text[segments[low * 4 + 1]] ?? "").split("\n"));
  const text = map.split.get(source)[sourceLine] ?? "";
  const ours = source.split("/__foyer/")[1];
  const short = ours ?? (source.includes("node_modules/") ? source.split("node_modules/").at(-1).replace(/^\.pnpm\/[^/]+\/node_modules\//, "") : source.replace(/^(\.\.\/)+/, "").split("/t3code/").at(-1));
  return { foyer: ours !== undefined, kind: ours !== undefined ? "foyer" : source.includes("node_modules/") ? "library" : "t3", where: `${short}:${sourceLine + 1}`, name: nameIn(text) };
}

/** How many bytes of each bundle come from Foyer's own files, by folder. */
function foyerBytesIn(files) {
  const folders = {};
  for (const file of files) {
    const map = mapOf(file);
    if (!map) continue;
    const text = FS.readFileSync(Path.join(build, "assets", file), "utf8").split("\n");
    map.lines.forEach((segments, line) => {
      for (let at = 0; at < segments.length; at += 4) {
        const ours = map.sources[segments[at + 1]]?.split("/__foyer/")[1];
        if (ours === undefined) continue;
        const folder = ours.split("/").slice(0, 2).join("/");
        folders[folder] = (folders[folder] ?? 0) + (segments[at + 4] ?? text[line]?.length ?? segments[at]) - segments[at];
      }
    });
  }
  return folders;
}

// What runs in the page

/** Counts what wakes up, what React draws and what takes long. It is the same in both modes. */
function instrument() {
  if (globalThis.__perf) return;
  const timeout = globalThis.setTimeout.bind(globalThis);
  const Observer = globalThis.MutationObserver;
  const perf = { on: false, sites: false, walk: false, fired: {}, calls: new Map(), renders: new Map(), saved: {}, functions: [], commits: 0, long: [], events: [], marks: {} };
  globalThis.__perf = perf;
  const place = /(https?:\/\/[^\s)]+?):(\d+):(\d+)\)?$/;
  const siteOf = (made) => (made.site ??= String(made.stack).split("\n").slice(2, 9).map((line) => place.exec(line)).filter(Boolean).map(([, url, line, column]) => `${url}:${line}:${column}`).join(" "));
  const count = (kind, made) => {
    if (!perf.on) return;
    perf.fired[kind] = (perf.fired[kind] ?? 0) + 1;
    if (!perf.sites) return;
    const key = `${kind}\t${siteOf(made)}`;
    perf.calls.set(key, (perf.calls.get(key) ?? 0) + 1);
  };
  // Timers that wait, so that one which fires once a minute is seen without waiting for it.
  const pending = new Map();
  for (const name of ["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"]) {
    const original = globalThis[name];
    if (typeof original !== "function") continue;
    const isTimer = name === "setTimeout" || name === "setInterval";
    globalThis[name] = function (callback, ...rest) {
      if (typeof callback !== "function") return original.call(this, callback, ...rest);
      const made = new Error();
      const id = original.call(this, function (...given) {
        if (name === "setTimeout") pending.delete(id);
        count(name, made);
        return callback.apply(this, given);
      }, ...rest);
      if (isTimer) pending.set(id, { name, delay: Number(rest[0] ?? 0), made });
      return id;
    };
  }
  for (const name of ["clearTimeout", "clearInterval"]) {
    const original = globalThis[name];
    globalThis[name] = function (id) {
      pending.delete(id);
      return original.call(this, id);
    };
  }
  perf.sleepers = () => {
    const sum = new Map();
    for (const { name, delay, made } of pending.values()) {
      if (name === "setTimeout" && delay < 1_000) continue;
      const key = `${name === "setInterval" ? "every" : "once after"} ${delay} ms\t${siteOf(made)}`;
      sum.set(key, (sum.get(key) ?? 0) + 1);
    }
    return [...sum];
  };
  for (const name of ["MutationObserver", "ResizeObserver", "IntersectionObserver"]) {
    const Original = globalThis[name];
    if (typeof Original !== "function") continue;
    globalThis[name] = class extends Original {
      constructor(callback, options) {
        const made = new Error();
        super(function (...given) {
          count(name, made);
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
        let type = fiber.type;
        while (type && typeof type === "object") type = type.render ?? type.type;
        if (typeof type === "function") perf.renders.set(type, (perf.renders.get(type) ?? 0) + 1);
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

  perf.begin = (sites, walking) => {
    Object.assign(perf, { on: true, sites, walk: walking, fired: {}, commits: 0, long: [], events: [] });
    perf.calls.clear();
    perf.renders = new Map();
  };
  perf.end = (keep) => {
    perf.on = false;
    if (keep && perf.walk) {
      const sum = (perf.saved[keep] ??= new Map());
      for (const [type, times] of perf.renders) sum.set(type, (sum.get(type) ?? 0) + times);
    }
    return {
      fired: perf.fired,
      calls: [...perf.calls],
      commits: perf.commits,
      long: perf.long,
      events: perf.events,
      renders: [...perf.renders.values()].reduce((sum, value) => sum + value, 0),
    };
  };
  /** The components that were drawn, as numbers into one list that the test reads the places of. */
  perf.table = () => {
    const index = new Map();
    const rows = {};
    for (const [name, renders] of Object.entries(perf.saved)) {
      rows[name] = [...renders].map(([type, times]) => {
        if (!index.has(type)) index.set(type, index.size);
        return [index.get(type), times];
      });
    }
    perf.functions = [...index.keys()];
    return { rows, names: perf.functions.map((type) => String(type.displayName ?? type.name ?? "")) };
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
  if (ownHome || !flag("--keep")) FS.rmSync(labHome, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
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
async function measured(work, { sites = false, walk = false, keep = "" } = {}) {
  fetched = [];
  await page.evaluate(([a, b]) => globalThis.__perf.begin(a, b), [sites, walk]);
  const before = await read();
  const ok = (await work()) !== false;
  const after = await read();
  const seen = await page.evaluate((name) => globalThis.__perf.end(name), keep);
  const callbacks = Object.values(seen.fired).reduce((sum, value) => sum + value, 0);
  return {
    ok,
    ...between(before, after),
    commits: seen.commits,
    callbacks,
    longest: Math.max(0, ...seen.long),
    event: Math.max(0, ...seen.events),
    renders: seen.renders,
    calls: seen.calls,
    loaded: fetched.filter(({ type }) => type === "Script" || type === "Stylesheet").reduce((sum, { bytes }) => sum + bytes, 0),
  };
}

// Results

const rows = [];
const lists = {};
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

function callSites(prefix, calls) {
  const sum = new Map();
  for (const [key, times] of calls) {
    const [kind, stack = ""] = key.split("\t");
    const places = stack.split(" ").filter(Boolean).map((entry) => {
      const [, url, line, column] = /^(.*):(\d+):(\d+)$/.exec(entry) ?? [];
      return url ? origin(url, Number(line) - 1, Number(column) - 1) : null;
    }).filter(Boolean);
    const from = places.find(({ foyer }) => foyer) ?? places.find(({ kind: source }) => source === "t3") ?? places[0];
    const label = `${kind} from ${from ? `${from.kind} ${from.where}${from.name ? ` ${from.name}` : ""}` : "unknown"}`;
    sum.set(label, (sum.get(label) ?? 0) + times);
  }
  const list = (lists[`${prefix}.${mode}`] ??= new Map());
  for (const [label, times] of sum) list.set(label, (list.get(label) ?? 0) + times);
}

/** CPU samples by function, and how much of the time had Foyer's code on the stack. */
async function profiled(name, work) {
  await client.send("Profiler.enable");
  await client.send("Profiler.setSamplingInterval", { interval: 200 });
  await client.send("Profiler.start");
  await work();
  const { profile } = await client.send("Profiler.stop");
  await client.send("Profiler.disable");
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id);
  const placeOf = new Map();
  const place = (node) => {
    if (!placeOf.has(node.id)) {
      const { url, lineNumber, columnNumber, functionName } = node.callFrame;
      placeOf.set(node.id, url ? { ...origin(url, lineNumber, columnNumber), given: functionName } : { foyer: false, kind: "engine", where: functionName, name: "" });
    }
    return placeOf.get(node.id);
  };
  const under = new Map();
  const isUnder = (id) => {
    if (!under.has(id)) under.set(id, place(nodes.get(id)).foyer || (parent.has(id) && isUnder(parent.get(id))));
    return under.get(id);
  };
  const self = new Map();
  let [active, own, inside] = [0, 0, 0];
  profile.samples.forEach((id, index) => {
    const node = nodes.get(id);
    const spent = (profile.timeDeltas[index] ?? 0) / 1_000;
    if (/^\((idle|program|root)\)$/.test(node.callFrame.functionName)) return;
    active += spent;
    const from = place(node);
    if (from.foyer) own += spent;
    if (isUnder(id)) inside += spent;
    const label = `${from.kind} ${from.where}${from.name || from.given ? ` ${from.name || from.given}` : ""}`;
    self.set(label, (self.get(label) ?? 0) + spent);
  });
  const top = (filter) => [...self].filter(([label]) => filter(label)).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([label, spent]) => `${round(spent)} ms  ${label}`);
  lists[`profile.${name}.${mode}`] = new Map([
    [`active ${round(active)} ms, in Foyer's own functions ${round(own)} ms, with Foyer on the stack ${round(inside)} ms`, 0],
    ...top((label) => label.startsWith("foyer ")).map((line) => [line, 0]),
    ...top((label) => !label.startsWith("foyer ")).slice(0, 6).map((line) => [`(other) ${line}`, 0]),
  ]);
}

/**
 * Chrome's own trace of a stretch: frames drawn and dropped, time for painting, and how many elements got their style worked out again.
 * With `stacks`, each recalculation that a script forced is put down to the place that forced it.
 */
async function traced(work, stacks = false) {
  const events = [];
  const onData = ({ value }) => events.push(...value);
  client.on("Tracing.dataCollected", onData);
  const includedCategories = ["devtools.timeline", "disabled-by-default-devtools.timeline", "disabled-by-default-devtools.timeline.frame", ...(stacks ? ["disabled-by-default-devtools.timeline.stack"] : [])];
  await client.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories } });
  const result = await work();
  const done = new Promise((resolve) => client.once("Tracing.tracingComplete", resolve));
  await client.send("Tracing.end");
  await done;
  client.off("Tracing.dataCollected", onData);
  const time = {};
  const times = {};
  const forced = new Map();
  let restyled = 0;
  for (const { name, dur = 0, args } of events) {
    time[name] = (time[name] ?? 0) + dur / 1_000;
    times[name] = (times[name] ?? 0) + 1;
    if (name !== "UpdateLayoutTree" && name !== "Layout") continue;
    const elements = name === "Layout" ? (args?.beginData?.dirtyObjects ?? 0) : (args?.elementCount ?? 0);
    if (name === "UpdateLayoutTree") restyled += elements;
    if (!stacks) continue;
    // The trace counts lines and columns from one.
    const places = (args?.beginData?.stackTrace ?? []).slice(0, 12).map(({ url, lineNumber, columnNumber }) => origin(url, lineNumber - 1, columnNumber - 1));
    const from = places.find(({ foyer }) => foyer) ?? places.find(({ kind }) => kind === "t3") ?? places[0];
    const label = `${name === "Layout" ? "layout" : "style"} ${from ? `forced by ${from.kind} ${from.where}${from.name ? ` ${from.name}` : ""}` : "at the next frame"}`;
    const sum = forced.get(label) ?? { times: 0, elements: 0, ms: 0 };
    forced.set(label, { times: sum.times + 1, elements: sum.elements + elements, ms: sum.ms + dur / 1_000 });
  }
  const sum = (...names) => names.reduce((total, name) => total + (time[name] ?? 0), 0);
  return { result, forced, restyled, frames: times.DrawFrame ?? 0, dropped: times.DroppedFrame ?? 0, paint: sum("Paint", "PrePaint", "Layerize", "Commit"), raster: sum("RasterTask", "ImageDecodeTask", "Decode Image", "GPUTask") };
}

function forcedList(name, forced) {
  lists[`forced.${name}.${mode}`] = new Map([...forced].map(([label, { times, elements, ms }]) => [`${label}: ${times} times, ${elements} elements, ${round(ms)} ms`, elements]));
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

/** Loads the app afresh. With `silent` it only notes which files arrive. */
async function start(reps, silent) {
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
    if (silent) continue;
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
    for (let rep = 0; rep < 3; rep += 1) all.push(await measured(() => sleep(quick ? 1_500 : 2_500), { sites: true, walk: true, keep: `idle.${name}, three stretches` }));
    return all;
  });
  const scale = 10 / (quick ? 1.5 : 2.5);
  for (const result of windows) {
    for (const [field, unit, kind] of COST) add(`idle.${name}.${field} per 10 s`, unit, kind, result[field] * scale);
    add(`idle.${name}.renders per 10 s`, "count", "count", result.renders * scale);
    callSites(`wakes.idle.${name}`, result.calls);
  }
  const whole = 10 / (3 * (quick ? 1.5 : 2.5));
  add(`idle.${name}.frames drawn per 10 s`, "count", "count", painted.frames * whole);
  add(`idle.${name}.elements restyled per 10 s`, "count", "count", painted.restyled * whole);
  add(`idle.${name}.paint per 10 s`, "ms", "wall", painted.paint * whole);
  add(`idle.${name}.raster per 10 s`, "ms", "wall", painted.raster * whole);
  callSites(`timers waiting.idle.${name}`, await page.evaluate(() => globalThis.__perf.sleepers()));
  if (profiling) await profiled(`idle.${name}`, () => sleep(4_000));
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
  const { result: watched, ...trace } = await traced(() => measured(() => act(given), { sites: true, walk: true, keep: name }), true);
  add(`act.${name}.renders`, "count", "count", watched.renders);
  add(`act.${name}.restyled`, "count", "count", trace.restyled);
  add(`act.${name}.dropped`, "count", "wall", trace.dropped);
  add(`act.${name}.paint`, "ms", "wall", trace.paint);
  add(`act.${name}.raster`, "ms", "wall", trace.raster);
  forcedList(name, trace.forced);
  add(`act.${name}.late`, "count", "count", late);
  if (profiling) {
    const again = await prepare();
    await profiled(name, () => act(again));
  }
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
  startThread("gallery-guide", title, `[many ${profiling ? 190 : 140}] Count the shelves`);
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
  const { result: watched, ...trace } = await traced(() => measured(() => sleep(2_000), { sites: true, walk: true, keep: "stream, two seconds" }), true);
  // The two seconds start at another place in the stream each time, so these move more than other counts.
  add("stream.per second.renders", "count", "paced", watched.renders / 2);
  add("stream.per second.restyled", "count", "paced", trace.restyled / 2);
  add("stream.per second.frames drawn", "count", "wall", trace.frames / 2);
  add("stream.per second.paint", "ms", "wall", trace.paint / 2);
  forcedList("stream", trace.forced);
  callSites("wakes.stream", watched.calls);
  if (profiling) await profiled("stream", () => sleep(3_000));
  const after = await working();
  if (before < 2 || after < 2) add("stream.ended early", "count", "count", 1);
}

/** Names the components that were drawn, by the place of each function in its bundle. */
async function renderLists() {
  const { rows: byScenario, names } = await page.evaluate(() => globalThis.__perf.table());
  if (names.length === 0) return;
  const scripts = new Map();
  const onScript = ({ scriptId, url }) => scripts.set(scriptId, url);
  client.on("Debugger.scriptParsed", onScript);
  await client.send("Debugger.enable");
  const { result } = await client.send("Runtime.evaluate", { expression: "globalThis.__perf.functions", objectGroup: "perf" });
  const { result: entries } = await client.send("Runtime.getProperties", { objectId: result.objectId, ownProperties: true });
  const places = [];
  for (const entry of entries) {
    if (!/^\d+$/.test(entry.name) || !entry.value?.objectId) continue;
    const { internalProperties = [] } = await client.send("Runtime.getProperties", { objectId: entry.value.objectId, ownProperties: true });
    const at = internalProperties.find(({ name }) => name === "[[FunctionLocation]]")?.value?.value;
    const from = at ? origin(scripts.get(at.scriptId) ?? "", at.lineNumber, at.columnNumber) : { foyer: false, kind: "t3", where: "unknown", name: "" };
    const given = names[Number(entry.name)];
    places[Number(entry.name)] = given.startsWith("Foyer(") ? { foyer: true, kind: "foyer", where: "kernel/slot.tsx", name: given } : { ...from, name: from.name || given };
  }
  await client.send("Debugger.disable");
  await client.send("Runtime.releaseObjectGroup", { objectGroup: "perf" });
  client.off("Debugger.scriptParsed", onScript);
  for (const [scenario, counted] of Object.entries(byScenario)) {
    let [ours, all] = [0, 0];
    const list = new Map();
    for (const [index, times] of counted) {
      const from = places[index];
      all += times;
      if (!from?.foyer) continue;
      ours += times;
      list.set(`${from.where} ${from.name}`, times);
    }
    lists[`renders.${scenario}.${mode}`] = list;
    add(`renders.${scenario}.foyer components`, "count", "count", ours);
    add(`renders.${scenario}.all components`, "count", "count", all);
  }
  await page.evaluate(() => (globalThis.__perf.saved = {}));
}

let failed = null;
const startFiles = {};
// Stock T3 only changes with a new T3 release, so an earlier run can stand in for it.
const earlier = option("--stock") ? JSON.parse(FS.readFileSync(option("--stock"), "utf8")) : null;
const modes = earlier ? ["foyer"] : ["foyer", "stock"];
const phases = {};
const timed = async (name, work) => {
  const from = performance.now();
  await work();
  phases[name] = (phases[name] ?? 0) + Math.round((performance.now() - from) / 1_000);
};
try {
  // Both modes load first, because the files that only Foyer loads tell its code from T3's.
  await timed("start", async () => {
    for (const next of modes) {
      await load(next);
      startFiles[next] = await start(only.includes("start") ? REPS : 1, !only.includes("start"));
    }
  });
  startFiles.stock ??= new Map((earlier?.meta.stockFiles ?? []).map((entry) => [entry.path, entry]));
  for (const { path, type } of startFiles.stock.values()) if (type === "Script") stockScripts.add(path.replace("/assets/", ""));
  for (const { path } of startFiles.foyer.values()) if (!startFiles.stock.has(path)) foyerOnly.add(path.replace("/assets/", ""));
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
    if (only.includes("idle") || only.includes("act")) await timed("names", renderLists);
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
        await renderLists();
      });
    }
  }
} catch (error) {
  failed = error;
  await page.screenshot({ path: Path.join(OS.tmpdir(), "foyer-perf-failed.png") }).catch(() => {});
}

// The report

if (only.includes("start") && startFiles.foyer && startFiles.stock) {
  const added = [...startFiles.foyer.values()].filter(({ path }) => !startFiles.stock.has(path));
  const sum = (type) => added.filter((entry) => entry.type === type).reduce((total, { bytes }) => total + bytes, 0) / 1_000;
  mode = "foyer";
  for (const type of ["Script", "Stylesheet", "Image", "Font"]) add(`start.only Foyer.${type.toLowerCase()}Bytes`, "kB", "count", sum(type));
  lists["start.files only Foyer loads"] = new Map(added.sort((a, b) => b.bytes - a.bytes).map(({ path, bytes }) => [path, Math.round(bytes / 100) / 10]));
  if (hasMaps) {
    const shared = [...startFiles.stock.values()].filter(({ type, path }) => type === "Script" && path.startsWith("/assets/")).map(({ path }) => path.replace("/assets/", ""));
    const inShared = foyerBytesIn(shared);
    add("start.Foyer's code inside T3's own startup scripts", "kB", "count", Object.values(inShared).reduce((total, bytes) => total + bytes, 0) / 1_000);
    lists["start.Foyer's code inside T3's own startup scripts, by folder (kB)"] = new Map(Object.entries(inShared).sort((a, b) => b[1] - a[1]).map(([folder, bytes]) => [folder, Math.round(bytes / 100) / 10]));
    const own = foyerBytesIn(added.filter(({ type }) => type === "Script").map(({ path }) => path.replace("/assets/", "")));
    lists["start.Foyer's code in the scripts only Foyer loads, by folder (kB)"] = new Map(Object.entries(own).sort((a, b) => b[1] - a[1]).map(([folder, bytes]) => [folder, Math.round(bytes / 100) / 10]));
  }
}
const sections = [...new Set([...samples.keys()].map((id) => id.split(".")[0]))];
const stockBefore = new Map((earlier?.rows ?? []).map((row) => [row.id, row.stock]));
for (const section of sections) {
  for (const [id, { unit, kind, foyer, stock }] of samples) {
    if (id.split(".")[0] === section) rows.push({ id, unit, kind, foyer: stat(foyer), stock: stat(stock) ?? stockBefore.get(id) ?? null });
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
    maps: hasMaps,
    load: OS.loadavg().map((value) => Math.round(value * 10) / 10),
    seconds: Math.round((performance.now() - began) / 1_000),
    phases,
    stockFrom: option("--stock") ?? null,
    stockFiles: [...startFiles.stock.values()],
    pageErrors: errors.length,
  },
  rows,
  lists: Object.fromEntries(Object.entries(lists).map(([name, list]) => [name, [...list].sort((a, b) => b[1] - a[1]).slice(0, 25)])),
};

/** The page of tables for one run. It reads nothing but the run, so --render can make it again from a file. */
function report(run) {
  const { rows, meta } = run;
  const out = [`# Foyer against stock T3 Code`, "", `Build ${meta.build}, source ${meta.source}, T3 Code ${meta.t3}, theme ${meta.theme}${meta.maps ? ", with source maps" : ", without source maps"}.`, `Median of ${meta.repetitions} repetitions, with the lowest and highest in brackets. Load of the Mac at the end: ${meta.load.join(", ")}.`, "Trust: count holds to 1%. paced is a count that moves by a few with the timing of frames. cpu is thread time and moves by 10 to 30%. wall moves with the load of the Mac.", ""];
  // One line for each interaction, as stock and then Foyer. The file with all numbers has the ranges.
  const acts = [...new Set(rows.filter(({ id }) => id.startsWith("act.")).map(({ id }) => id.split(".")[1]))];
  if (acts.length > 0) {
    const COLUMNS = [["task", "main thread ms"], ["script", "script ms"], ["styles", "style runs"], ["styleMs", "style ms"], ["restyled", "elements restyled"], ["layouts", "layouts"], ["commits", "React commits"], ["renders", "components drawn"], ["event", "input to paint ms"], ["dropped", "frames dropped"], ["first.script", "first time, script ms"], ["first.loaded", "first time, kB loaded"], ["late", "not done in time"]];
    out.push("", "## act", "", "Each cell is stock, then Foyer. A single number is Foyer alone, for what stock T3 does not have.", "", `| Interaction | ${COLUMNS.map(([, title]) => title).join(" | ")} |`, `| --- | ${COLUMNS.map(() => "---").join(" | ")} |`);
    for (const name of acts) {
      const cell = (field) => {
        const row = rows.find(({ id }) => id === `act.${name}.${field}`);
        return !row ? "" : row.stock ? `${row.stock.median} → ${row.foyer?.median ?? "-"}` : `${row.foyer?.median ?? "-"}`;
      };
      out.push(`| ${name} | ${COLUMNS.map(([field]) => cell(field)).join(" | ")} |`);
    }
  }
  let section = "";
  for (const row of rows) {
    const [head] = row.id.split(".");
    if (head === "act") continue;
    if (head !== section) {
      section = head;
      out.push("", `## ${head}`, "", "| Measure | Unit | Stock | Foyer | Foyer adds | Trust |", "| --- | --- | --- | --- | --- | --- |");
    }
    const extra = row.foyer && row.stock ? round(row.foyer.median - row.stock.median) : "";
    out.push(`| ${row.id.slice(head.length + 1)} | ${row.unit} | ${show(row.stock)} | ${show(row.foyer)} | ${extra} | ${row.kind} |`);
  }
  for (const [name, list] of Object.entries(run.lists)) {
    if (list.length === 0) continue;
    out.push("", `### ${name}`, "", ...list.map(([label, value]) => (value === 0 ? `- ${label}` : `- ${value}  ${label}`)));
  }
  return out.join("\n");
}

const text = report(result);
if (option("--json")) FS.writeFileSync(option("--json"), JSON.stringify(result, null, 1));
if (option("--md")) FS.writeFileSync(option("--md"), `${text}\n`);
console.log(text);
console.log(`\n${result.meta.seconds} s (${Object.entries(phases).map(([name, seconds]) => `${name} ${seconds}`).join(", ")})${errors.length > 0 ? `, and the page reported ${errors.length} errors: ${errors[0]}` : ""}`);
if (failed) console.error(`\nStopped early: ${failed.stack ?? failed}`);

await context.close();
await cleanUp();
process.exit(failed ? 1 : 0);
