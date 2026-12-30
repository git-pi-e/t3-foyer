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

/** A copy of the tool with its own command, and tools that only say what they were asked. */
function installable() {
  const { home, build, target } = sandbox();
  const root = Path.resolve(import.meta.dirname, "..");
  const source = Path.join(home, "source");
  for (const name of ["bin/foyer", "install.sh"]) FS.cpSync(Path.join(root, name), Path.join(source, name));
  FS.writeFileSync(Path.join(source, ".gitignore"), ".state/\n.tools/\n");
  FS.writeFileSync(Path.join(source, "bin/foyer.mjs"), "first");
  const git = (folder, ...args) =>
    CP.execFileSync("git", ["-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.com", ...args], { encoding: "utf8" });
  git(source, "init", "-qb", "main");
  git(source, "add", ".");
  git(source, "commit", "-qm", "Start");
  const command = FS.readFileSync(Path.join(root, "bin/foyer"), "utf8");
  const [, node] = /^NODE=(.*)$/m.exec(command);
  const [, pnpm] = /^PNPM=(.*)$/m.exec(command);
  const tools = Path.join(home, "tools");
  const stand = (file, script) => {
    FS.mkdirSync(Path.dirname(file), { recursive: true });
    FS.writeFileSync(file, script, { mode: 0o755 });
  };
  stand(Path.join(tools, `node-${node}/bin/node`), `#!/bin/sh\nfile=$1; shift\necho "$(cat "$file"): $*"\n`);
  stand(Path.join(tools, `pnpm-${pnpm}/node_modules/.bin/pnpm`), "#!/bin/sh\n");
  const env = { HOME: home, PATH: "/usr/bin:/bin:/usr/sbin:/sbin", FOYER_TOOLS: tools, FOYER_REPOSITORY: `file://${source}`, T3_APP: Path.join(home, "T3 & Code.app") };
  const run = (program, ...args) => CP.spawnSync(program, args, { env, encoding: "utf8", cwd: home });
  return { home, source, target, build, git, run, install: () => run("/bin/bash", Path.join(source, "install.sh")), command: Path.join(home, ".local/bin/foyer") };
}

test("the installer gives a command that works, and brings new versions only when asked", { skip: process.platform !== "darwin" }, () => {
  const { home, source, git, run, install, command } = installable();
  const first = install();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /first: update\nfirst: themes install/);
  assert.match(first.stdout, /Foyer is ready/);
  // The folder is not on this PATH, so the closing lines name the whole path.
  assert.match(first.stdout, new RegExp(`${command} update`));
  assert.equal(run(command, "status").stdout, "first: status\n");

  FS.writeFileSync(Path.join(source, "bin/foyer.mjs"), "second");
  git(source, "commit", "-qam", "Next");
  assert.equal(run(command, "update", "--if-needed", "--if-shown").stdout, "first: update --if-needed --if-shown\n");
  assert.equal(run(command, "update").stdout, "second: update\n");
  // A second run of the installer is an update.
  assert.match(install().stdout, /updates it[\s\S]*second: update/);

  // Without a connection it builds what is there.
  FS.renameSync(source, `${source}-gone`);
  const offline = run(command, "update");
  assert.match(offline.stderr, /could not be updated/);
  assert.equal(offline.stdout, "second: update\n");
  assert.ok(FS.existsSync(Path.join(home, ".foyer/.state/installed")));
});

test("uninstall takes an installed copy out, and keeps what the person made in it", { skip: process.platform !== "darwin" }, () => {
  const { home, source, git, install, command } = installable();
  // The real tool from here on, run by this Node in place of the stand-in.
  FS.cpSync(Path.dirname(cli), Path.join(source, "bin"), { recursive: true });
  FS.cpSync(Path.resolve(cli, "../../engine"), Path.join(source, "engine"), { recursive: true });
  git(source, "add", ".");
  git(source, "commit", "-qm", "Whole");
  assert.equal(install().status, 0);
  const folder = Path.join(home, ".foyer");
  const uninstall = () =>
    CP.spawnSync(process.execPath, [Path.join(folder, "bin/foyer.mjs"), "uninstall"], { env: { ...process.env, HOME: home, FOYER_T3_VERSION: VERSION }, encoding: "utf8" });
  FS.mkdirSync(Path.join(folder, ".upstream"));
  FS.writeFileSync(Path.join(folder, "mine"), "mine");
  git(folder, "add", ".");
  git(folder, "commit", "-qm", "Mine");
  const kept = uninstall();
  assert.equal(kept.status, 0, kept.stderr);
  assert.match(kept.stdout, /your part of it stays/);
  assert.equal(FS.readFileSync(Path.join(folder, "mine"), "utf8"), "mine");
  assert.equal(FS.existsSync(Path.join(folder, ".upstream")), false);
  assert.equal(FS.lstatSync(command, { throwIfNoEntry: false }), undefined);
  git(folder, "reset", "-q", "--hard", "origin/main");
  const gone = uninstall();
  assert.equal(FS.existsSync(folder), false, gone.stdout + gone.stderr);
});

test("the installer leaves what is not Foyer's alone", { skip: process.platform !== "darwin" }, () => {
  const { home, install, command } = installable();
  FS.mkdirSync(Path.join(home, ".foyer"));
  FS.writeFileSync(Path.join(home, ".foyer/mine"), "mine");
  const refused = install();
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Foyer did not make it/);
  assert.deepEqual(FS.readdirSync(Path.join(home, ".foyer")), ["mine"]);
  FS.rmSync(Path.join(home, ".foyer"), { recursive: true });
  FS.mkdirSync(Path.dirname(command), { recursive: true });
  FS.writeFileSync(command, "another program");
  assert.match(install().stdout, /another program, so it stays/);
  assert.equal(FS.readFileSync(command, "utf8"), "another program");
  // A link is another program as well, when it leads somewhere else.
  FS.rmSync(command);
  FS.symlinkSync("/bin/echo", command);
  assert.match(install().stdout, /another program, so it stays/);
  assert.equal(FS.readlinkSync(command), "/bin/echo");
});

test("uninstall waits until T3 shows its own frontend, and keeps a checkout", () => {
  const { home, target, run, build } = sandbox();
  const settings = Path.join(home, ".t3/userdata/desktop-settings.json");
  const link = Path.join(home, ".local/bin/foyer");
  FS.mkdirSync(Path.dirname(settings), { recursive: true });
  FS.mkdirSync(Path.dirname(link), { recursive: true });
  FS.symlinkSync(Path.join(Path.dirname(cli), "foyer"), link);
  build(target, VERSION);
  assert.equal(run("themes", "install").status, 0);
  FS.writeFileSync(settings, JSON.stringify({ customFrontend: { directory: target } }));
  const refused = run("uninstall");
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /Restore Bundled Frontend first/);
  assert.ok(FS.existsSync(target));
  FS.writeFileSync(settings, "{}");
  const done = run("uninstall");
  assert.equal(done.status, 0, done.stderr);
  assert.equal(FS.existsSync(target), false);
  assert.equal(FS.lstatSync(link, { throwIfNoEntry: false }), undefined);
  assert.deepEqual(FS.readdirSync(Path.join(home, ".t3/userdata/themes")), []);
  assert.match(done.stdout, /not the installer's, so it stays/);
  assert.ok(FS.existsSync(cli));
});

test("the launch agent is a valid file with lasting paths", { skip: process.platform !== "darwin" }, () => {
  const { home, run } = sandbox();
  const result = run("auto-update", "on");
  assert.equal(result.status, 0, result.stderr);
  const file = Path.join(home, "Library/LaunchAgents/com.foyer.t3-frontend.plist");
  CP.execFileSync("/usr/bin/plutil", ["-lint", file]);
  const agent = JSON.parse(CP.execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
  assert.deepEqual(agent.ProgramArguments, ["/bin/sh", Path.join(Path.dirname(cli), "foyer"), "update", "--if-needed", "--if-shown"]);
  assert.ok(!agent.EnvironmentVariables.PATH.includes("fnm_multishells"));
  assert.match(agent.WatchPaths[0], /T3 & Code\.app/);
  assert.match(FS.readFileSync(Path.join(home, "launchctl.log"), "utf8"), /bootstrap/);
  assert.equal(run("auto-update", "off").status, 0);
  assert.equal(FS.existsSync(file), false);
});
