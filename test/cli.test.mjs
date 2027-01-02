// Runs the build tool in a throwaway home folder.
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as Crypto from "node:crypto";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";

const root = Path.resolve(import.meta.dirname, "..");
const cli = Path.join(root, "bin/build.mjs");
const VERSION = "9.9.9";

function sandbox() {
  const home = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-cli-"));
  process.on("exit", () => FS.rmSync(home, { recursive: true, force: true }));
  const bin = Path.join(home, "bin");
  FS.mkdirSync(bin);
  // T3 Code's own command, which says where the app is.
  FS.mkdirSync(Path.join(home, ".t3/bin"), { recursive: true });
  FS.writeFileSync(Path.join(home, ".t3/bin/t3"), `#!/bin/sh\napp='/Applications/T3 & Code.app/Contents/MacOS/T3 & Code'\necho "t3 v${VERSION}"\n`, { mode: 0o755 });
  if (process.platform === "win32") {
    FS.writeFileSync(Path.join(home, ".t3/bin/t3.cmd"), `@echo off\r\necho t3 v${VERSION}\r\n`);
  }
  // A stand-in, so the test never touches the real launch agents.
  FS.writeFileSync(Path.join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${home}/launchctl.log"\n`, { mode: 0o755 });
  const target = Path.join(home, ".t3/frontends/t3-foyer");
  const state = Path.join(home, "state");
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    PATH: `${bin}:${process.env.PATH}`,
    FOYER_STATE: state,
  };
  for (const name of ["FOYER_TARGET", "FOYER_T3_VERSION", "T3CODE_HOME"]) delete env[name];
  const runFrom = (folder) => (...args) =>
    CP.spawnSync(process.execPath, [Path.join(folder, "bin/build.mjs"), ...args], { env, encoding: "utf8" });
  const run = Object.assign(runFrom(root), { from: runFrom });
  const build = (folder, name, marker = { t3: name }) => {
    FS.mkdirSync(folder, { recursive: true });
    FS.writeFileSync(Path.join(folder, ".foyer-build.json"), JSON.stringify({ offSlots: [], offCapabilities: [], ...marker }));
    FS.writeFileSync(Path.join(folder, "index.html"), name);
  };
  const page = () => FS.readFileSync(Path.join(target, "index.html"), "utf8");
  return { home, target, state, run, build, page };
}

/** What the tool calls the state of the source it builds from. */
function sourceHash() {
  const hash = Crypto.createHash("sha256");
  const visit = (path) => {
    if (FS.statSync(path).isDirectory()) return FS.readdirSync(path).sort().forEach((name) => visit(Path.join(path, name)));
    hash.update(Path.relative(root, path)).update(FS.readFileSync(path));
  };
  for (const name of ["src", "engine"]) visit(Path.join(root, name));
  return hash.digest("hex").slice(0, 16);
}

test("rollback swaps the last two builds, and automatic updates do not bring back the one someone left", () => {
  const { target, state, run, build, page } = sandbox();
  const update = () => run("update", "--if-needed");
  build(Path.join(state, "previous"), "old");
  build(target, "new", { t3: VERSION, source: sourceHash() });
  assert.match(update().stdout, /already matches/);
  assert.equal(run("rollback").status, 0);
  assert.match(update().stdout, /You went back from this build/);
  assert.equal(page(), "old");
  assert.equal(run("rollback").status, 0);
  assert.equal(page(), "new");
});

test("a folder that Foyer did not make is never replaced", () => {
  const { target, state, run, build, page } = sandbox();
  FS.mkdirSync(target, { recursive: true });
  FS.writeFileSync(Path.join(target, "index.html"), "someone else's");
  build(Path.join(state, "previous"), "old");
  const result = run("rollback");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /was not made by Foyer/);
  assert.equal(page(), "someone else's");
});

test("the background job leaves another frontend alone, and reads the last commit, not the files being edited", () => {
  const { home, state, run } = sandbox();
  const copy = Path.join(home, "foyer");
  const git = (...args) => CP.execFileSync("git", ["-C", copy, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  for (const name of ["bin", "engine", "src", "package.json"]) {
    FS.cpSync(Path.join(root, name), Path.join(copy, name), { recursive: true });
  }
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "Start");
  FS.writeFileSync(Path.join(copy, "bin/build.mjs"), FS.readFileSync(cli, "utf8").replace("showing another frontend", "running an unfinished edit"));
  FS.mkdirSync(Path.join(home, ".t3/userdata"), { recursive: true });
  FS.writeFileSync(Path.join(home, ".t3/userdata/desktop-settings.json"), JSON.stringify({ customFrontend: { directory: "/somewhere/else" } }));
  const result = run.from(copy)("update", "--if-needed", "--if-shown");
  assert.equal(result.status, 0);
  // The edited tool would say something else.
  assert.match(result.stdout, /^T3 Code is showing another frontend/);
  assert.equal(FS.existsSync(Path.join(state, "lock")), false);
});

test("two builds cannot run at once, and a dead lock is ignored", () => {
  const { state, run } = sandbox();
  FS.mkdirSync(state, { recursive: true });
  FS.writeFileSync(Path.join(state, "lock"), String(process.pid));
  assert.match(run("rollback").stderr, /Another Foyer build is running/);
  FS.writeFileSync(Path.join(state, "lock"), "999999");
  assert.match(run("rollback").stderr, /no earlier build/);
});

test("installing the themes keeps other people's files, and removing takes only Foyer's", () => {
  const { home, run } = sandbox();
  const folder = Path.join(home, ".t3/userdata/themes");
  const mine = { "foyer-orbit.json": '{"name":"My own Orbit"}', "moonlight.json": '{"name":"Moonlight"}' };
  FS.mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(mine)) FS.writeFileSync(Path.join(folder, name), text);
  const found = () => Object.fromEntries(FS.readdirSync(folder).sort().map((name) => [name, FS.readFileSync(Path.join(folder, name), "utf8")]));
  assert.match(run("themes", "install").stdout, /Installed Foyer Coast\n[\s\S]*Left foyer-orbit\.json alone/);
  assert.deepEqual(Object.keys(found()), ["foyer-coast.json", "foyer-orbit.json", "foyer-valley.json", "foyer.json", "moonlight.json"]);
  assert.equal(run("themes", "remove").status, 0);
  assert.deepEqual(found(), mine);
});

test("the launch agent runs this folder's tool when T3 Code changes, and goes away again", { skip: process.platform !== "darwin" }, () => {
  const { home, run } = sandbox();
  const result = run("auto-update", "on");
  assert.equal(result.status, 0, result.stderr);
  const file = Path.join(home, "Library/LaunchAgents/com.foyer.t3-frontend.plist");
  const agent = JSON.parse(CP.execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
  assert.deepEqual(agent.ProgramArguments, ["/bin/sh", Path.join(root, "bin/build"), "update", "--if-needed", "--if-shown"]);
  assert.match(agent.WatchPaths[0], /T3 & Code\.app/);
  assert.match(FS.readFileSync(Path.join(home, "launchctl.log"), "utf8"), /bootstrap/);
  assert.equal(run("auto-update", "off").status, 0);
  assert.equal(FS.existsSync(file), false);
});
