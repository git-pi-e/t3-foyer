// Runs the installer and the t3-foyer command in a throwaway home folder, with small archives in place of real builds.
// The same steps run on Mac, Linux and Windows. Nothing here touches your own T3 Code.
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

const root = Path.resolve(import.meta.dirname, "..");
const isWindows = process.platform === "win32";
const MARK = "/* Made by Foyer. */";
const THEMES = ["foyer", "foyer-coast"];

function sandbox() {
  const home = FS.realpathSync(FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer & install-")));
  process.on("exit", () => FS.rmSync(home, { recursive: true, force: true }));
  const at = (...parts) => Path.join(home, ...parts);
  const write = (file, text, mode) => {
    FS.mkdirSync(Path.dirname(at(file)), { recursive: true });
    FS.writeFileSync(at(file), text, { mode });
  };
  const read = (file) => FS.readFileSync(at(file), "utf8");

  // What T3 Code puts there. It says the version in a file, so a test can update the app.
  const t3 = (version) => {
    write("version", version);
    if (isWindows) write(".t3/bin/t3.cmd", `@echo off\r\nset /p v=<"%~dp0..\\..\\version"\r\necho t3 v%v%\r\n`);
    else write(".t3/bin/t3", `#!/bin/sh\napp='/Applications/T3 & Code.app/Contents/MacOS/T3 & Code'\necho "t3 v$(cat "${at("version")}")"\n`, 0o755);
  };
  const release = (version, { builtFor = version, page = version } = {}) => {
    const folder = at("package");
    write("package/build/index.html", page);
    write(`package/build/assets/${page}.js`, page);
    write("package/build/.foyer-build.json", JSON.stringify({ foyer: "1.0.0", t3: builtFor, builtAt: page }, null, 2));
    for (const theme of THEMES) write(`package/themes/${theme}.json`, JSON.stringify({ css: MARK, page }));
    FS.copyFileSync(Path.join(root, "install.sh"), Path.join(folder, "t3-foyer"));
    FS.copyFileSync(Path.join(root, "install.ps1"), Path.join(folder, "install.ps1"));
    FS.mkdirSync(at(`releases/t3-v${version}`), { recursive: true });
    CP.execFileSync("tar", ["-czf", "t3-foyer.tar.gz", "-C", folder, "."], { cwd: at(`releases/t3-v${version}`) });
    FS.rmSync(folder, { recursive: true });
  };
  /** T3 Code shows this folder, or its own frontend. */
  const show = (directory) => write(".t3/userdata/desktop-settings.json", JSON.stringify(directory ? { customFrontend: { directory } } : {}, null, 2));

  const env = { ...process.env, HOME: home, USERPROFILE: home, FOYER_RELEASES: pathToFileURL(at("releases")).href };
  for (const name of ["T3CODE_HOME", "XDG_CONFIG_HOME"]) delete env[name];
  // Stand-ins, so the test never touches the background jobs of this computer.
  for (const tool of ["launchctl", "systemctl"]) write(`tools/${tool}`, `#!/bin/sh\necho "$@" >>"${at("jobs.log")}"\n`, 0o755);
  if (!isWindows) env.PATH = `${at("tools")}:${process.env.PATH}`;
  const spawn = (program, args, more = {}) => {
    const { status, stdout, stderr, error } = CP.spawnSync(program, args, { env, encoding: "utf8", cwd: home, ...more });
    if (error) throw error;
    return { status, out: `${stdout}${stderr}` };
  };
  const install = () =>
    isWindows
      ? spawn("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", `Get-Content -Raw '${Path.join(root, "install.ps1")}' | Invoke-Expression`])
      : spawn("/bin/sh", [], { input: FS.readFileSync(Path.join(root, "install.sh")) });
  const command = isWindows ? ".t3-foyer/bin/t3-foyer.cmd" : ".local/bin/t3-foyer";
  // cmd needs the whole line in quotes of its own, because the folder has a space and an & in its name.
  const run = (...args) =>
    isWindows ? spawn("cmd", ["/d", "/s", "/c", `""${at(command)}" ${args.join(" ")}"`], { windowsVerbatimArguments: true }) : spawn(at(command), args);
  const page = () => read(".t3/frontends/t3-foyer/index.html");
  const works = (result) => {
    assert.equal(result.status, 0, result.out);
    return result.out;
  };
  return { home, at, write, read, t3, release, show, install, run, command, page, works, env, target: at(".t3/frontends/t3-foyer") };
}

const exists = FS.existsSync;

test("installs, updates, goes back and leaves", () => {
  const { at, write, read, t3, release, show, install, run, command, page, works, target } = sandbox();
  t3("1.0.0-nightly.1");
  release("1.0.0-nightly.1");
  show(null);
  assert.match(works(install()), /Foyer is ready/);
  assert.equal(page(), "1.0.0-nightly.1");
  assert.ok(exists(at(command)));
  assert.match(works(run("status")), /installed +1\.0\.0-nightly\.1\s+Foyer built for +1\.0\.0-nightly\.1\s+T3 Code is showing +another frontend/);

  // The person throws one theme out, puts their own in place of the other, copies it, and then T3 Code updates.
  FS.rmSync(at(".t3/userdata/themes/foyer.json"));
  write(".t3/userdata/themes/foyer-coast.json", "mine");
  write(".t3/userdata/themes/my-own.json", JSON.stringify({ css: MARK }));
  t3("1.0.0-nightly.2");
  release("1.0.0-nightly.2");
  assert.match(works(run("update", "--if-needed")), /another frontend/);
  assert.equal(page(), "1.0.0-nightly.1");
  show(target);
  works(run("update", "--if-needed"));
  assert.equal(page(), "1.0.0-nightly.2");
  assert.deepEqual(FS.readdirSync(Path.join(target, "assets")), ["1.0.0-nightly.2.js"]);
  assert.ok(!exists(at(".t3/userdata/themes/foyer.json")));
  assert.equal(read(".t3/userdata/themes/foyer-coast.json"), "mine");

  // Going back holds until the person asks for an update. Getting the same build twice in between changes nothing.
  works(run("update"));
  works(run("rollback"));
  assert.equal(page(), "1.0.0-nightly.1");
  works(run("update", "--if-needed"));
  assert.equal(page(), "1.0.0-nightly.1");
  works(run("update"));
  assert.equal(page(), "1.0.0-nightly.2");

  // Nothing of T3's own and nothing of the person's goes.
  const refused = run("uninstall");
  assert.equal(refused.status, 1);
  assert.match(refused.out, /Restore Bundled Frontend first/);
  assert.ok(exists(target));
  show(null);
  assert.match(works(run("uninstall")), /Foyer is gone/);
  for (const gone of [target, at(".t3-foyer"), at(command)]) assert.ok(!exists(gone), gone);
  assert.deepEqual(FS.readdirSync(at(".t3/userdata/themes")), ["foyer-coast.json", "my-own.json"]);
  assert.deepEqual(FS.readdirSync(at(".t3/frontends")), []);
});

test("a build that is not there, or is not the right one, changes nothing", () => {
  const { at, t3, release, install, run, page, works, target } = sandbox();
  t3("1.0.0");
  release("1.0.0");
  works(install());
  t3("2.0.0");
  const missing = run("update");
  assert.equal(missing.status, 1);
  assert.match(missing.out, /There is no Foyer for T3 Code 2\.0\.0/);
  release("2.0.0", { builtFor: "1.9.0" });
  assert.match(run("update").out, /not a build of Foyer for T3 Code 2\.0\.0/);
  FS.writeFileSync(at("releases/t3-v2.0.0/t3-foyer.tar.gz"), "half a file");
  assert.match(run("update").out, /not a build of Foyer/);
  assert.equal(page(), "1.0.0");
  assert.deepEqual(FS.readdirSync(at(".t3/frontends")), ["t3-foyer"]);
  assert.ok(exists(target));
});

test("what Foyer did not make stays", () => {
  const { at, write, read, t3, release, install } = sandbox();
  t3("1.0.0");
  release("1.0.0");
  write(".t3/frontends/t3-foyer/index.html", "someone else's");
  assert.match(install().out, /was not made by Foyer/);
  assert.equal(read(".t3/frontends/t3-foyer/index.html"), "someone else's");
  if (isWindows) return;
  FS.rmSync(at(".t3/frontends"), { recursive: true });
  write(".local/bin/t3-foyer", "another program");
  assert.match(install().out, /another program, so it stays/);
  assert.equal(read(".local/bin/t3-foyer"), "another program");
});

test("without T3 Code it says what to do", () => {
  const { install, at } = sandbox();
  assert.match(install().out, /Install it from https:\/\/t3\.codes/);
  assert.ok(!exists(at(".t3/frontends")));
});

test("auto-update adds one background job, and takes it out again", () => {
  const { at, read, t3, release, install, run, works } = sandbox();
  t3("1.0.0");
  release("1.0.0");
  works(install());
  assert.match(works(run("status")), /Auto-update {9}off/);
  assert.match(works(run("auto-update", "on")), /Auto-update is on/);
  assert.match(works(run("status")), /Auto-update {9}on/);
  if (process.platform === "darwin") {
    const file = at("Library/LaunchAgents/com.foyer.t3-frontend.plist");
    const job = JSON.parse(CP.execFileSync("/usr/bin/plutil", ["-convert", "json", "-o", "-", file], { encoding: "utf8" }));
    assert.deepEqual(job.ProgramArguments, ["/bin/sh", at(".local/bin/t3-foyer"), "update", "--if-needed"]);
    assert.deepEqual(job.WatchPaths, ["/Applications/T3 & Code.app/Contents/Info.plist"]);
    assert.match(read("jobs.log"), /bootstrap/);
  }
  if (process.platform === "linux") assert.match(read("jobs.log"), /enable --now t3-foyer\.timer/);
  works(run("auto-update", "off"));
  assert.match(works(run("status")), /Auto-update {9}off/);
});

test("PowerShell runs the command where scripts are not allowed", { skip: !isWindows }, () => {
  const { at, t3, release, install, works, env } = sandbox();
  t3("1.0.0");
  release("1.0.0");
  works(install());
  const line = `$env:Path = '${at(".t3-foyer/bin")};' + $env:Path; t3-foyer status`;
  const { stdout, stderr } = CP.spawnSync("powershell", ["-NoProfile", "-ExecutionPolicy", "Restricted", "-Command", line], { env, encoding: "utf8" });
  assert.match(stdout, /Foyer built for +1\.0\.0/, stderr);
});
