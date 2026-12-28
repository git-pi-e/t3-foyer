// Runs the command line tool in a throwaway home folder.
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as Crypto from "node:crypto";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";

const cli = Path.resolve(import.meta.dirname, "../bin/foyer.mjs");
const VERSION = "9.9.9";

function sandbox() {
  const home = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-cli-"));
  process.on("exit", () => FS.rmSync(home, { recursive: true, force: true }));
  const bin = Path.join(home, "bin");
  const app = Path.join(home, "T3 & Code.app");
  FS.mkdirSync(bin);
  FS.mkdirSync(Path.join(app, "Contents"), { recursive: true });
  FS.writeFileSync(Path.join(app, "Contents/Info.plist"), "");
  // A stand-in, so the test never touches the real launch agents.
  FS.writeFileSync(Path.join(bin, "launchctl"), `#!/bin/sh\necho "$@" >> "${home}/launchctl.log"\n`, { mode: 0o755 });
  const target = Path.join(home, ".t3/frontends/t3-foyer");
  const state = Path.join(home, "state");
  const env = {
    ...process.env,
    HOME: home,
    PATH: `${bin}:${process.env.PATH}`,
    FOYER_STATE: state,
    FOYER_T3_VERSION: VERSION,
    T3_APP: app,
  };
  delete env.FOYER_TARGET;
  const runFrom = (folder) => (...args) =>
    CP.spawnSync(process.execPath, [Path.join(folder, "bin/foyer.mjs"), ...args], { env, encoding: "utf8" });
  const run = Object.assign(runFrom(Path.dirname(Path.dirname(cli))), { from: runFrom });
  const build = (folder, name) => {
    FS.mkdirSync(folder, { recursive: true });
    FS.writeFileSync(Path.join(folder, ".foyer-build.json"), JSON.stringify({ t3: name, offSlots: [], offCapabilities: [] }));
    FS.writeFileSync(Path.join(folder, "index.html"), name);
  };
  return { home, target, state, run, build };
}

/** What the tool calls the state of the source it builds from. */
function sourceHash() {
  const root = Path.resolve(import.meta.dirname, "..");
  const hash = Crypto.createHash("sha256");
  const visit = (path) => {
    if (FS.statSync(path).isDirectory()) return FS.readdirSync(path).sort().forEach((name) => visit(Path.join(path, name)));
    hash.update(Path.relative(root, path)).update(FS.readFileSync(path));
  };
  for (const name of ["src", "engine", "foyer.config.json"]) visit(Path.join(root, name));
  return hash.digest("hex").slice(0, 16);
}

test("rollback swaps the last two builds", () => {
  const { target, state, run, build } = sandbox();
  build(target, "new");
  build(Path.join(state, "previous"), "old");
  assert.equal(run("rollback").status, 0);
  assert.equal(FS.readFileSync(Path.join(target, "index.html"), "utf8"), "old");
  assert.equal(run("rollback").status, 0);
  assert.equal(FS.readFileSync(Path.join(target, "index.html"), "utf8"), "new");
});

test("automatic updates do not bring back a build someone went back from", () => {
  const { home, target, state, run, build } = sandbox();
  FS.mkdirSync(Path.join(home, ".t3/userdata"), { recursive: true });
  const update = () => run("update", "--if-needed");
  build(Path.join(state, "previous"), "old");
  build(target, VERSION);
  const marker = Path.join(target, ".foyer-build.json");
  FS.writeFileSync(marker, JSON.stringify({ t3: VERSION, source: sourceHash(), offSlots: [], offCapabilities: [] }));
  assert.match(update().stdout, /already matches/);
  assert.equal(run("rollback").status, 0);
  assert.match(update().stdout, /You went back from this build/);
  assert.equal(FS.readFileSync(Path.join(target, "index.html"), "utf8"), "old");
});

test("a folder that Foyer did not make is never replaced", () => {
  const { target, state, run, build } = sandbox();
  FS.mkdirSync(target, { recursive: true });
  FS.writeFileSync(Path.join(target, "index.html"), "someone else's");
  build(Path.join(state, "previous"), "old");
  const result = run("rollback");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /was not made by Foyer/);
  assert.equal(FS.readFileSync(Path.join(target, "index.html"), "utf8"), "someone else's");
});

test("automatic updates leave another frontend alone", () => {
  const { home, run } = sandbox();
  FS.mkdirSync(Path.join(home, ".t3/userdata"), { recursive: true });
  FS.writeFileSync(
    Path.join(home, ".t3/userdata/desktop-settings.json"),
    JSON.stringify({ customFrontend: { directory: "/somewhere/else" } }),
  );
  const result = run("update", "--if-needed", "--if-shown");
  assert.equal(result.status, 0);
  assert.match(result.stdout, /showing another frontend/);
});

test("the background job reads the last commit, not the files being edited", () => {
  const { home, state, run } = sandbox();
  const root = Path.resolve(import.meta.dirname, "..");
  const copy = Path.join(home, "foyer");
  const git = (...args) => CP.execFileSync("git", ["-C", copy, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args]);
  for (const name of ["bin", "engine", "src", "foyer.config.json", "package.json"]) {
    FS.cpSync(Path.join(root, name), Path.join(copy, name), { recursive: true });
  }
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "Start");
  FS.writeFileSync(Path.join(copy, "bin/foyer.mjs"), `${FS.readFileSync(cli, "utf8")}\nconsole.log("an edit");`);
  FS.mkdirSync(Path.join(home, ".t3/userdata"), { recursive: true });
  const result = run.from(copy)("update", "--if-needed", "--if-shown");
  // The outer process runs the edited tool, and the inner one that does the work runs the commit.
  assert.equal(result.stdout.match(/showing another frontend/g)?.length, 1);
  assert.equal(result.stdout.match(/an edit/g)?.length, 1);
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

test("the launch agent is a valid file with lasting paths", { skip: process.platform !== "darwin" }, () => {
  const { home, run } = sandbox();
  const result = run("auto-update", "on");
  assert.equal(result.status, 0, result.stderr);
  const file = Path.join(home, "Library/LaunchAgents/com.foyer.t3-frontend.plist");
  CP.execFileSync("/usr/bin/plutil", ["-lint", file]);
  const agent = JSON.parse(CP.execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
  // The version that set the job up is gone after an upgrade, so the next one in the list takes over.
  const [shell, flag, script, name, cliPath] = agent.ProgramArguments;
  const ask = (...nodes) =>
    CP.spawnSync(shell, [flag, script, name, cliPath, ...nodes], { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
  const stand = Path.join(home, "bin/node");
  FS.writeFileSync(stand, `#!/bin/sh\necho "$@"\n`, { mode: 0o755 });
  assert.equal(ask("/gone/bin/node", stand).stdout.trim(), `${cli} update --if-needed --if-shown`);
  assert.equal(ask("/gone/bin/node").status, 1);
  assert.ok(!agent.EnvironmentVariables.PATH.includes("fnm_multishells"));
  assert.match(agent.WatchPaths[0], /T3 & Code\.app/);
  assert.match(FS.readFileSync(Path.join(home, "launchctl.log"), "utf8"), /bootstrap/);
  assert.equal(run("auto-update", "off").status, 0);
  assert.equal(FS.existsSync(file), false);
});
