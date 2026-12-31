#!/usr/bin/env node
// Builds Foyer from this folder for one T3 Code release. People who only use Foyer download the result instead.
import * as CP from "node:child_process";
import * as Crypto from "node:crypto";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { CAPABILITIES, DOM_HOOKS, SLOTS } from "../engine/contract.mjs";
import { moduleFile } from "../engine/plugin.mjs";
import { smoke } from "../engine/smoke.mjs";
import { installThemes, removeThemes } from "../engine/themes.mjs";

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "..");
const upstream = process.env.FOYER_UPSTREAM ?? Path.join(root, ".upstream/t3code");
const web = Path.join(upstream, "apps/web");
const mounted = Path.join(web, "src/__foyer");
const state = process.env.FOYER_STATE ?? Path.join(root, ".state");
const t3Home = process.env.T3CODE_HOME ?? Path.join(OS.homedir(), ".t3");
const target = process.env.FOYER_TARGET ?? Path.join(t3Home, "frontends/t3-foyer");
const previous = Path.join(state, "previous");
const staged = Path.join(state, "dist");
/** The build the person went back from. The background job must not publish it again. */
const left = Path.join(state, "left.json");
/** T3 writes this command each time it starts, on every system, and it knows where the app is. */
const t3Command = Path.join(t3Home, process.platform === "win32" ? "bin/t3.cmd" : "bin/t3");
const MARKER = ".foyer-build.json";
const REPOSITORY = "https://github.com/pingdotgg/t3code.git";
const AGENT = "com.foyer.t3-frontend";
/** It finds its own Node and pnpm, and then runs this file. */
const command = Path.join(root, "bin/build");

const say = (message) => console.log(message);
const fail = (message) => {
  throw new Error(message);
};

function run(command, args, options = {}) {
  const result = CP.spawnSync(command, args, {
    cwd: upstream,
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    ...options,
    env: { ...process.env, ...options.env },
  });
  if (result.error) throw result.error;
  return { code: result.status ?? 1, out: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function must(command, args, options) {
  const result = run(command, args, options);
  if (result.code !== 0) {
    fail(`${command} ${args.join(" ")} failed.\n${result.out.trim().split("\n").slice(-40).join("\n")}`);
  }
  return result.out.trim();
}

async function timed(label, work) {
  const begin = performance.now();
  const result = await work();
  say(`  ${label.padEnd(20)}${((performance.now() - begin) / 1_000).toFixed(1).padStart(6)} s`);
  return result;
}

/** On a Mac the copy shares its disk blocks with the original until either one changes. */
const copyFolder = (from, to) =>
  FS.cpSync(from, to, { recursive: true, mode: FS.constants.COPYFILE_FICLONE });

const readJson = (file) => {
  try {
    return JSON.parse(FS.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

function installedVersion() {
  if (process.env.FOYER_T3_VERSION) return process.env.FOYER_T3_VERSION;
  if (!FS.existsSync(t3Command)) fail("T3 Code was not found. Open it once, or set FOYER_T3_VERSION to the version to build for.");
  const said = must(t3Command, ["--version"], { cwd: root, shell: process.platform === "win32" });
  return /^t3 v(\S+)/m.exec(said)?.[1] ?? fail(`T3 Code did not say which version it is: ${said}`);
}

function hashSource() {
  const hash = Crypto.createHash("sha256");
  const visit = (path) => {
    if (FS.statSync(path).isDirectory()) {
      for (const name of FS.readdirSync(path).sort()) visit(Path.join(path, name));
      return;
    }
    hash.update(Path.relative(root, path)).update(FS.readFileSync(path));
  };
  for (const name of ["src", "engine", "foyer.config.json"]) visit(Path.join(root, name));
  return hash.digest("hex").slice(0, 16);
}

/** Checks out the release that matches the app. This folder is Foyer's own and holds no user work. */
async function sync(version) {
  const tag = `v${version}`;
  if (!FS.existsSync(Path.join(upstream, ".git"))) {
    FS.mkdirSync(Path.dirname(upstream), { recursive: true });
    say("Getting T3 Code's source, about 160 MB");
    await timed("Download", () =>
      must("git", ["clone", "--quiet", "--depth", "1", "--branch", tag, REPOSITORY, upstream], { cwd: root }),
    );
  }
  if (run("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`]).code !== 0) {
    const fetched = await timed("Download", () =>
      run("git", ["fetch", "--quiet", "--depth", "1", "origin", "tag", tag]),
    );
    if (fetched.code !== 0) fail(`T3 Code has no release tag ${tag}. Is this a local or preview build?`);
  }
  if (must("git", ["rev-parse", "HEAD"]) !== must("git", ["rev-parse", `${tag}^{commit}`])) {
    must("git", ["checkout", "--quiet", "--force", tag]);
  }
  // T3 has a release most days, and each one that stays adds about 20 MB.
  const older = must("git", ["tag"]).split("\n").filter((name) => name && name !== tag);
  if (older.length > 0) {
    must("git", ["tag", "--delete", ...older]);
    must("git", ["reflog", "expire", "--expire=now", "--all"]);
    must("git", ["gc", "--quiet", "--prune=now"]);
  }
  const lock = Crypto.createHash("sha256")
    .update(FS.readFileSync(Path.join(upstream, "pnpm-lock.yaml")))
    .digest("hex");
  // It sits with the packages, so it can never describe a set that is no longer there.
  const stamp = Path.join(upstream, "node_modules/.foyer-installed");
  const installed = FS.existsSync(stamp) ? FS.readFileSync(stamp, "utf8") : "";
  if (installed !== lock || !FS.existsSync(Path.join(web, "node_modules"))) {
    say("Getting the packages it is built with. The first time takes a few minutes");
    const install = ["install", "--frozen-lockfile", "--prefer-offline"];
    await timed("Install packages", () => {
      // The phone app, the server and the hosting code are two thirds of T3's packages.
      const only = run("pnpm", [...install, "--filter", ".", "--filter", "@t3tools/web..."], { env: { CI: "1" } });
      // This still works for a release that renames the web package.
      if (only.code !== 0 || !FS.existsSync(Path.join(web, "node_modules"))) must("pnpm", install, { env: { CI: "1" } });
    });
    FS.writeFileSync(stamp, lock);
  }
}

/** Leaves an unchanged file alone, so a running preview does not reload for nothing. */
function writeIfChanged(file, contents) {
  const next = Buffer.from(contents);
  if (FS.existsSync(file) && FS.readFileSync(file).equals(next)) return;
  FS.mkdirSync(Path.dirname(file), { recursive: true });
  FS.writeFileSync(file, next);
}

/** Copies src into the T3 checkout. A preview and a build can both use the copy at once. */
function mount() {
  const from = Path.join(root, "src");
  const files = (folder) =>
    FS.existsSync(folder)
      ? FS.readdirSync(folder, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map((entry) => Path.relative(folder, Path.join(entry.parentPath, entry.name)))
      : [];
  const wanted = new Set(files(from));
  for (const file of files(mounted)) {
    if (!wanted.has(file)) FS.rmSync(Path.join(mounted, file));
  }
  for (const file of wanted) {
    writeIfChanged(Path.join(mounted, file), FS.readFileSync(Path.join(from, file)));
  }
}

function typecheck() {
  const project = Path.join(web, "tsconfig.foyer.json");
  writeIfChanged(
    project,
    JSON.stringify({
      extends: "./tsconfig.json",
      compilerOptions: { noEmit: true, incremental: false, plugins: [] },
      include: ["src/__foyer", "src/vite-env.d.ts"],
    }),
  );
  // The fast compiler comes first. The next one is the fallback if a release drops it.
  // Both need a program for this kind of computer, which a package mirror can be days late with. Plain TypeScript needs none.
  const packages = Path.join(upstream, "node_modules/.pnpm");
  const plain = FS.globSync("typescript@*/node_modules/typescript/bin/tsc", { cwd: packages }).sort().at(-1);
  const fast = Path.join(upstream, "node_modules/.bin/effect-tsgo");
  const compilers = [[fast, "tsrs"], [fast, "tsc"], ...(plain ? [[process.execPath, Path.join(packages, plain)]] : [])];
  let output = "";
  for (const [command, ...first] of compilers) {
    if (command === process.execPath) say("  T3's fast type checker did not start, so plain TypeScript does it. That takes about a minute more.");
    const result = run(command, [...first, "--pretty", "false", "-p", project]);
    output = result.out;
    if (result.code === 0 || /error TS\d+/.test(output)) {
      return [...output.matchAll(/^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/gm)].map(
        ([, file, line, , code, message]) => ({
          file: Path.relative(mounted, Path.resolve(upstream, file)),
          line: Number(line),
          code,
          message,
        }),
      );
    }
  }
  return fail(`Could not run the type checker.\n${output.slice(-2_000)}`);
}

/** Finds which parts of Foyer still fit this T3 release. */
function check() {
  mount();
  const problems = typecheck().filter(({ file }) => !file.startsWith(".."));
  const reasonFor = (files) => {
    const problem = problems.find(({ file }) => files.includes(file));
    return problem ? `${problem.message} (${problem.file}:${problem.line})` : null;
  };
  const off = (entries) => entries.filter(({ reason }) => reason !== null);
  const offSlots = off(
    SLOTS.map(({ id, label, module }) => ({
      id,
      label,
      reason: moduleFile(Path.join(web, "src"), module)
        ? reasonFor([`slots/checks/${id}.ts`])
        : `T3 Code no longer has ${module}`,
    })),
  );
  const offCapabilities = off(
    CAPABILITIES.map(({ id, label }) => ({
      id,
      label,
      reason: reasonFor([`host/${id}.ts`, `host/${id}.tsx`]),
    })),
  );
  const own = problems.filter(({ file }) => !/^(host|slots\/checks)\/[^/]+$/.test(file));
  const webSource = must("git", ["grep", "-hoE", "data-[a-z-]+(=\"[a-z-]+\")?", "--", "apps/web/src"]);
  const hooks = new Set(webSource.split("\n").flatMap((hook) => [hook, hook.split("=")[0]]));
  const missingHooks = DOM_HOOKS.filter((hook) => !hooks.has(hook));
  for (const { label, reason } of offSlots) say(`  off  ${label}: ${reason}`);
  for (const { label, reason } of offCapabilities) say(`  off  ${label}: ${reason}`);
  for (const hook of missingHooks) say(`  note  T3 Code no longer uses ${hook}, so some styling may be off`);
  for (const problem of own) say(`  note  ${problem.file}:${problem.line} ${problem.message}`);
  const fitting = SLOTS.length + CAPABILITIES.length - offSlots.length - offCapabilities.length;
  say(`${fitting} of ${SLOTS.length + CAPABILITIES.length} connection points fit this release.`);
  return { offSlots, offCapabilities, own };
}

function writeViteConfig() {
  const config = Path.join(web, "vite.foyer.config.ts");
  const plugin = JSON.stringify(Path.join(root, "engine/plugin.mjs"));
  writeIfChanged(
    config,
    [
      `import * as FS from "node:fs";`,
      `import { mergeConfig, type UserConfig, type UserConfigFnObject } from "vite-plus";`,
      `import base from "./vite.config";`,
      `import { foyerPlugin } from ${plugin};`,
      `const plan = JSON.parse(FS.readFileSync(process.env.FOYER_PLAN!, "utf8"));`,
      `const extra = process.env.FOYER_TEST_PLUGIN;`,
      `const plugins = [...(extra ? [(await import(extra)).default(plan)] : []), foyerPlugin(plan)];`,
      `export default ((env) => mergeConfig(`,
      `  (typeof base === "function" ? base(env) : base) as UserConfig,`,
      // FOYER_SOURCEMAP=1 is for test/lab/perf.mjs, which then names functions by their source file.
      `  { plugins, build: { outDir: plan.outDir, sourcemap: process.env.FOYER_SOURCEMAP === "1" } },`,
      `)) satisfies UserConfigFnObject;`,
      "",
    ].join("\n"),
  );
  return config;
}

function writePlan(version, result) {
  const plan = {
    webSrc: Path.join(web, "src"),
    foyerSrc: mounted,
    outDir: staged,
    disabledSlots: result.offSlots.map(({ id }) => id),
    disabledCapabilities: result.offCapabilities.map(({ id }) => id),
    defaults: readJson(Path.join(root, "foyer.config.json")) ?? {},
    buildInfo: {
      foyer: readJson(Path.join(root, "package.json")).version,
      t3: version,
      builtAt: new Date().toISOString(),
      offSlots: result.offSlots,
      offCapabilities: result.offCapabilities,
    },
  };
  FS.mkdirSync(state, { recursive: true });
  const file = Path.join(state, "plan.json");
  FS.writeFileSync(file, JSON.stringify(plan, null, 2));
  return { file, plan };
}

async function build(version) {
  // Read before anything else, so a change that arrives in the middle counts as not built yet.
  const source = hashSource();
  say(`Building Foyer for T3 Code ${version}`);
  const { file, plan } = writePlan(version, await timed("Check the fit", check));
  const config = writeViteConfig();
  FS.rmSync(staged, { recursive: true, force: true });
  await timed("T3's bundler", () =>
    must(Path.join(web, "node_modules/.bin/vp"), ["build", "--config", config, "--logLevel", "warn"], {
      cwd: web,
      // On GitHub, T3 would take this repository for the one its own updates come from.
      env: { FOYER_PLAN: file, APP_VERSION: version, T3CODE_DESKTOP_UPDATE_REPOSITORY: "pingdotgg/t3code", T3CODE_WEB_SOURCEMAP: process.env.FOYER_SOURCEMAP === "1" ? "true" : "false" },
    }),
  );
  FS.writeFileSync(
    Path.join(staged, MARKER),
    JSON.stringify({ ...plan.buildInfo, source }, null, 2),
  );
}

function publish() {
  if (FS.existsSync(target) && !FS.existsSync(Path.join(target, MARKER))) {
    fail(`${target} was not made by Foyer, so it stays as it is.`);
  }
  FS.mkdirSync(Path.dirname(target), { recursive: true });
  const incoming = `${target}.incoming`;
  const outgoing = `${target}.outgoing`;
  for (const path of [incoming, outgoing]) FS.rmSync(path, { recursive: true, force: true });
  copyFolder(staged, incoming);
  // T3 watches this folder, so it only ever sees a finished build.
  if (FS.existsSync(target)) FS.renameSync(target, outgoing);
  try {
    FS.renameSync(incoming, target);
  } catch (error) {
    if (FS.existsSync(outgoing)) FS.renameSync(outgoing, target);
    throw error;
  }
  if (FS.existsSync(outgoing)) {
    FS.rmSync(previous, { recursive: true, force: true });
    copyFolder(outgoing, previous);
    FS.rmSync(outgoing, { recursive: true, force: true });
  }
  say(`Published to ${target}`);
}

function withLock(work) {
  FS.mkdirSync(state, { recursive: true });
  const lock = Path.join(state, "lock");
  const owner = Number(FS.existsSync(lock) ? FS.readFileSync(lock, "utf8") : 0);
  if (owner) {
    let running = true;
    try {
      process.kill(owner, 0);
    } catch {
      running = false;
    }
    if (running) fail(`Another Foyer build is running (process ${owner}).`);
  }
  FS.writeFileSync(lock, String(process.pid));
  return Promise.resolve()
    .then(work)
    .finally(() => FS.rmSync(lock, { force: true }));
}

const shownFrontend = () =>
  readJson(Path.join(t3Home, "userdata/desktop-settings.json"))?.customFrontend;

/** T3 writes down the real path, which differs when a folder on the way is a link. */
function isShown() {
  const shown = shownFrontend()?.directory;
  return shown !== undefined && [target, FS.existsSync(target) ? FS.realpathSync(target) : target].includes(shown);
}

async function update({ ifNeeded, ifShown, skipSmoke }) {
  if (ifShown && !isShown()) {
    say("T3 Code is showing another frontend, so Foyer was not rebuilt.");
    return;
  }
  const version = installedVersion();
  const marker = readJson(Path.join(target, MARKER));
  if (ifNeeded && marker?.t3 === version && marker.source === hashSource()) {
    say(`Foyer already matches T3 Code ${version}.`);
    return;
  }
  const leftBuild = readJson(left);
  if (ifNeeded && leftBuild?.t3 === version && leftBuild.source === hashSource()) {
    say("You went back from this build, so it stays out. Run bin/build to build it again.");
    return;
  }
  await sync(version);
  await build(version);
  if (!skipSmoke) await timed("Start it once", () => smoke({ directory: staged, upstream: web, say }));
  await timed("Publish", publish);
  FS.rmSync(left, { force: true });
}

/** The background job builds the last commit, so an edit that is not finished is never published. */
function updateFromCommit() {
  const copy = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-commit-"));
  try {
    const archive = Path.join(copy, "commit.tar");
    must("git", ["archive", "--format=tar", "--output", archive, "HEAD"], { cwd: root });
    must("tar", ["-xf", archive, "-C", copy], { cwd: root });
    const env = { ...process.env, FOYER_SOURCE: root, FOYER_STATE: state, FOYER_UPSTREAM: upstream };
    const { status: code } = CP.spawnSync(process.execPath, [Path.join(copy, "bin/build.mjs"), ...process.argv.slice(2)], {
      env,
      stdio: "inherit",
    });
    process.exitCode = code ?? 1;
  } finally {
    FS.rmSync(copy, { recursive: true, force: true });
  }
}

function status() {
  const version = installedVersion();
  const marker = readJson(Path.join(target, MARKER));
  const shown = shownFrontend();
  say(`T3 Code installed   ${version}`);
  say(`Foyer built for     ${marker?.t3 ?? "nothing yet"}`);
  say(`Source changed      ${marker ? (marker.source === hashSource() ? "no" : "yes, run bin/build") : "-"}`);
  say(`Switched off        ${[...(marker?.offSlots ?? []), ...(marker?.offCapabilities ?? [])].map(({ label }) => label).join(", ") || "nothing"}`);
  say(`T3 Code is showing  ${shown?.directory ?? shown?.url ?? "its bundled frontend"}`);
  say(`Auto-update         ${FS.existsSync(agentFile()) ? "on" : "off"}`);
}

function rollback() {
  if (!FS.existsSync(Path.join(previous, MARKER))) fail("There is no earlier build to go back to.");
  FS.rmSync(staged, { recursive: true, force: true });
  copyFolder(previous, staged);
  const { t3, source } = readJson(Path.join(target, MARKER)) ?? {};
  publish();
  FS.writeFileSync(left, JSON.stringify({ t3, source }));
}

const agentFile = () => Path.join(OS.homedir(), `Library/LaunchAgents/${AGENT}.plist`);

/** Rebuilds when the app updates itself. Runs only after the user asks for it. */
function autoUpdate(mode) {
  const file = agentFile();
  const domain = `gui/${process.getuid()}`;
  if (mode === "off") {
    run("launchctl", ["bootout", domain, file], { cwd: root });
    FS.rmSync(file, { force: true });
    say("Auto-update is off.");
    return;
  }
  if (mode !== "on") fail("Use `bin/build auto-update on` or `bin/build auto-update off`.");
  const app = /^app='(.*)\/Contents\/MacOS\//m.exec(FS.readFileSync(t3Command, "utf8"))?.[1] ?? fail("T3 Code was not found. Open it once, and run this again.");
  const xml = (value) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const list = (values) => values.map((value) => `<string>${xml(value)}</string>`).join("");
  const log = Path.join(state, "auto-update.log");
  const git = Path.dirname(must("/usr/bin/which", ["git"], { cwd: root }));
  const searchPath = [...new Set([git, "/usr/bin", "/bin", "/usr/sbin", "/sbin"])].join(":");
  FS.mkdirSync(state, { recursive: true });
  FS.mkdirSync(Path.dirname(file), { recursive: true });
  FS.writeFileSync(
    file,
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${AGENT}</string>
<key>ProgramArguments</key><array>${list(["/bin/sh", command, "update", "--if-needed", "--if-shown"])}</array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${xml(searchPath)}</string></dict>
<key>WatchPaths</key><array>${list([Path.join(app, "Contents/Info.plist")])}</array>
<key>RunAtLoad</key><true/>
<key>StartInterval</key><integer>21600</integer>
<key>ThrottleInterval</key><integer>60</integer>
<key>StandardOutPath</key><string>${xml(log)}</string>
<key>StandardErrorPath</key><string>${xml(log)}</string>
</dict></plist>
`,
  );
  run("launchctl", ["bootout", domain, file], { cwd: root });
  must("launchctl", ["bootstrap", domain, file], { cwd: root });
  say("Auto-update is on. Foyer rebuilds when T3 Code updates.");
}

/** Live edits. Paste the printed address into View, Use Custom Frontend. */
async function live() {
  const version = installedVersion();
  await sync(version);
  const { file } = writePlan(version, check());
  const config = writeViteConfig();
  let timer;
  FS.watch(Path.join(root, "src"), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(mount, 60);
  });
  const server = CP.spawn(Path.join(web, "node_modules/.bin/vp"), ["dev", "--config", config], {
    cwd: web,
    stdio: "inherit",
    env: { ...process.env, FOYER_PLAN: file, APP_VERSION: version },
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(signal, () => server.kill(signal));
  }
  server.on("exit", (code) => process.exit(code ?? 0));
}

function themes(mode) {
  if (mode === "remove") {
    const removed = removeThemes();
    say(removed.length > 0 ? `Removed ${removed.join(", ")}.` : "Foyer’s themes were not installed.");
    return;
  }
  if (mode !== "install") fail("Use `bin/build themes install` or `bin/build themes remove`.");
  for (const { id, name, installed } of installThemes()) {
    say(installed ? `Installed ${name}` : `Left ${id}.json alone, because Foyer did not make it.`);
  }
  say("Your current theme is unchanged. Pick one under Customize, Look, or in T3 Code’s Appearance settings.");
}

/** Writes the archive that install.sh and install.ps1 download. */
async function pack() {
  const version = installedVersion();
  await sync(version);
  await build(version);
  await timed("Start it once", () => smoke({ directory: staged, upstream: web, say }));
  const folder = Path.join(state, "package");
  FS.rmSync(folder, { recursive: true, force: true });
  copyFolder(staged, Path.join(folder, "build"));
  // T3's license asks for its text in every copy.
  FS.copyFileSync(Path.join(upstream, "LICENSE"), Path.join(folder, "build/T3-CODE-LICENSE.txt"));
  installThemes(Path.join(folder, "themes"));
  FS.copyFileSync(Path.join(root, "install.sh"), Path.join(folder, "t3-foyer"));
  FS.copyFileSync(Path.join(root, "install.ps1"), Path.join(folder, "install.ps1"));
  const archive = Path.join(state, "t3-foyer.tar.gz");
  must("tar", ["-czf", archive, "-C", folder, ...FS.readdirSync(folder)], { cwd: root, env: { COPYFILE_DISABLE: "1" } });
  FS.rmSync(folder, { recursive: true, force: true });
  say(`Packed ${archive}, ${Math.round(FS.statSync(archive).size / 1e6)} MB`);
}

const HELP = `bin/build [command]

  update [--if-needed] [--skip-smoke]   Build this folder for the installed T3 Code, and publish it there
  check [--strict]                      Show which connection points fit the installed release
  live                                  Live edits against the installed release
  package                               Write the archive that people download
  status                                Show versions and what is switched off
  rollback                              Go back to the build before this one
  themes install|remove                 Add Foyer's own themes to T3 Code, or take them out
  auto-update on|off                    Build the last commit again whenever T3 Code updates (macOS)

FOYER_T3_VERSION builds for another release than the installed one.
Defaults for a new device are in foyer.config.json.`;

const [asked = "update", ...flags] = process.argv.slice(2);
const commands = {
  update: () => {
    const ifShown = flags.includes("--if-shown");
    if (ifShown && !process.env.FOYER_SOURCE && FS.existsSync(Path.join(root, ".git"))) return updateFromCommit();
    return withLock(() =>
      update({ ifNeeded: flags.includes("--if-needed"), ifShown, skipSmoke: flags.includes("--skip-smoke") }),
    );
  },
  check: () =>
    withLock(async () => {
      await sync(installedVersion());
      const { offSlots, offCapabilities, own } = check();
      if (flags.includes("--strict") && offSlots.length + offCapabilities.length + own.length > 0) {
        process.exitCode = 1;
      }
    }),
  status,
  rollback: () => withLock(rollback),
  themes: () => themes(flags[0]),
  "auto-update": () => autoUpdate(flags[0]),
  package: () => withLock(pack),
  live,
};

try {
  if (asked in commands) await commands[asked]();
  else say(HELP);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  console.error("The published build was not changed.");
  process.exitCode = 1;
}
