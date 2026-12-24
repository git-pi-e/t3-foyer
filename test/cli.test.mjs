// Runs the command line tool in a throwaway home folder.
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";

const cli = Path.resolve(import.meta.dirname, "../bin/foyer.mjs");
const VERSION = "9.9.9";

function sandbox() {
  const home = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-cli-"));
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
  const run = (...args) => CP.spawnSync(process.execPath, [cli, ...args], { env, encoding: "utf8" });
  const build = (folder, name) => {
    FS.mkdirSync(folder, { recursive: true });
    FS.writeFileSync(Path.join(folder, ".foyer-build.json"), JSON.stringify({ t3: name, offSlots: [], offCapabilities: [] }));
    FS.writeFileSync(Path.join(folder, "index.html"), name);
  };
  return { home, target, state, run, build };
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
  assert.ok(FS.existsSync(agent.ProgramArguments[0]));
  assert.ok(!agent.EnvironmentVariables.PATH.includes("fnm_multishells"));
  assert.match(agent.WatchPaths[0], /T3 & Code\.app/);
  assert.match(FS.readFileSync(Path.join(home, "launchctl.log"), "utf8"), /bootstrap/);
  assert.equal(run("auto-update", "off").status, 0);
  assert.equal(FS.existsSync(file), false);
});
