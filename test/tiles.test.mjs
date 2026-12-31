// The parts of the canvas's tiles and sheets that need no browser.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import * as FS from "node:fs";
import { register } from "node:module";
import * as OS from "node:os";
import * as Path from "node:path";
import { test } from "node:test";

// The app's imports leave out the file extension, which only its bundler fills in.
register(
  `data:text/javascript,${encodeURIComponent(`
    export const resolve = (name, context, next) =>
      /^\\.{1,2}\\//.test(name) && !/\\.\\w+$/.test(name) ? next(name + ".ts", context) : next(name, context);
  `)}`,
);
globalThis.location = new URL("http://localhost:3988/");
const canvas = "../src/features/fleet/canvas";
const { createSender, OWN_COLORS, outputSince } = await import(`${canvas}/tiles/shell.ts`);
const { readAddress, suggestions, wayTo } = await import(`${canvas}/tiles/addresses.ts`);
const { quoted } = await import(`${canvas}/tiles/hidden-shell.ts`);
const { LOOK_SCRIPT, MERGE_SCRIPT } = await import(`${canvas}/tiles/merge.ts`);
const { readProcesses, spentOf } = await import(`${canvas}/sheets/processes.ts`);
const { readAccounts } = await import(`${canvas}/sheets/limits.ts`);
const { contrast } = await import("../src/core/readable.ts");

test("a terminal draws only what is new, and starts over when something is missing", () => {
  const output = (chunks, more = {}) => {
    const last = chunks.at(-1);
    return { chunks, nextOffset: last ? last.startOffset + last.data.length : 0, generation: 1, resetVersion: 0, ...more };
  };
  const first = output([{ startOffset: 0, data: "abc" }]);
  assert.deepEqual(outputSince(first, null), { text: "abc", again: true });
  const second = output([{ startOffset: 0, data: "abcd" }, { startOffset: 4, data: "ef" }]);
  assert.deepEqual(outputSince(second, first), { text: "def", again: false });
  assert.deepEqual(outputSince(second, second), { text: "", again: false });
  const trimmed = output([{ startOffset: 5, data: "fgh" }]);
  assert.deepEqual(outputSince(trimmed, first), { text: "fgh", again: true });
  assert.equal(outputSince({ ...second, resetVersion: 1 }, second).again, true);
});

test("what is typed arrives in order, in pieces that split no character", async () => {
  const sent = [];
  let finish;
  const done = new Promise((resolve) => (finish = resolve));
  const type = createSender(async (data, kind) => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    sent.push([kind, data]);
    if (data.endsWith("!")) finish();
    return true;
  }, () => {});
  type("a", "text");
  type("b", "text");
  type("c", "text");
  type("\x1b[0n", "reply");
  type(`${"x".repeat(65_535)}😀!`, "text");
  await done;
  assert.deepEqual(sent.slice(0, 3), [["text", "a"], ["text", "bc"], ["reply", "\x1b[0n"]]);
  assert.deepEqual(sent.slice(3).map(([, data]) => data.length), [65_535, 3]);
});

test("a terminal says so when three pieces in a row get lost", async () => {
  let lost = 0;
  const type = createSender(async () => false, () => (lost += 1));
  for (const kind of ["text", "reply", "text", "reply"]) type("x", kind);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(lost, 1);
});

test("both own palettes of a terminal can be read", () => {
  const rgb = ({ r, g, b }) => [r, g, b];
  for (const { background, foreground, palette } of Object.values(OWN_COLORS)) {
    for (const color of [foreground, ...palette]) assert.ok(contrast(rgb(color), rgb(background)) >= 4.5, JSON.stringify(color));
  }
});

test("a preview loads this computer's pages and nothing else", () => {
  for (const [typed, url] of [
    ["localhost:5173", "http://localhost:5173/"],
    ["https://127.0.0.1:8443/a/b", "https://127.0.0.1:8443/a/b"],
    [" [::1]:3000 ", "http://[::1]:3000/"],
  ]) assert.equal(readAddress(typed).href, url);
  for (const typed of [
    "", "example.com", "localhost.example.com:1", "ftp://localhost", "javascript:alert(1)", "localhost:1?a=1", "localhost:1/#a", "localhost:1/?",
    "me@localhost:1", "http://me:pass@localhost:1", "localhost:3988", "127.0.0.1:3988/x", "http://[::1]:3988", "http://127.0.0.2:1",
  ]) assert.equal(typeof readAddress(typed), "string", `${typed} may load`);
});

test("a preview reaches another machine through a forwarded port", async () => {
  const machine = { id: "env-2", name: "Server" };
  const asked = [];
  const ports = (more = {}) => ({
    sharesLoopback: async () => false,
    listPortForwards: async () => [{ environmentId: "env-1", remotePort: 5173, localPort: 1 }, { environmentId: "env-2", remotePort: 80, localPort: 4080 }],
    forwardPort: async (...given) => (asked.push(given), { localPort: 49_210 }),
    ...more,
  });
  assert.equal((await wayTo(readAddress("[::1]:5173/a"), machine, ports())).url, "http://localhost:49210/a");
  assert.deepEqual(asked, [["env-2", 5173]]);
  assert.equal((await wayTo(readAddress("localhost"), machine, ports())).url, "http://localhost:4080/");
  assert.equal((await wayTo(readAddress("localhost:5173"), machine, ports({ sharesLoopback: async () => true }))).note, null);
  const fails = (tag) => ports({ forwardPort: async () => Promise.reject(new Error(`Error invoking remote method: ${tag}: no`)) });
  assert.equal((await wayTo(readAddress("localhost:5173"), machine, fails("LoopbackTunnelSameMachineError"))).url, "http://localhost:5173/");
  await assert.rejects(wayTo(readAddress("localhost:5173"), machine, fails("LoopbackTunnelUnavailableError")), /Server cannot be reached/);
  await assert.rejects(wayTo(readAddress("localhost:5173"), machine, ports({ forwardPort: async () => ({ localPort: 3988 }) })), /T3 Code itself/);
});

test("suggestions come from the thread first, newest first, and each only once", () => {
  const items = [
    { type: "assistant_message", text: "It runs on http://localhost:3000/docs?tab=1 and https://example.com" },
    { type: "command_execution", input: "vite --port 5174", output: "Local: http://localhost:5173/" },
  ];
  const detail = { projection: { visibleTurnItems: items.map((item) => ({ item })) } };
  const recent = [{ url: "http://localhost:5173/", env: "env-1", at: 1 }, { url: "http://localhost:9000/", env: "env-1", at: 1 }, { url: "http://localhost:9001/", env: "local", at: 1 }];
  assert.deepEqual(
    suggestions(detail, recent, "env-1").map(({ url }) => url),
    ["http://localhost:5173/", "http://localhost:5174/", "http://localhost:3000/docs", "http://localhost:9000/"],
  );
  assert.deepEqual(suggestions(null, recent, null).map(({ url }) => url), ["http://localhost:9001/"]);
});

const shells = ["bash", "zsh", "fish"].filter((name) => spawnSync("which", [name]).status === 0);

test(`a folder's name survives ${shells.join(", ")}`, () => {
  for (const name of ["plain", "two words", "it's", 'a "b"', "$HOME `id` $(id)", "back\\slash\\", "\\'mix'\\", "é 😀 ! * ? #"]) {
    for (const shell of shells) assert.equal(execFileSync(shell, ["-c", `sh -c ${quoted('printf %s "$1"')} sh ${quoted(name)}`], { encoding: "utf8" }), name, `${shell}: ${name}`);
  }
});

test("a merge brings a worktree's commits over, and leaves everything as it was when it cannot", () => {
  const home = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-merge-"));
  const [base, tree] = [Path.join(home, "the project's"), Path.join(home, "tree")];
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "Lab", GIT_AUTHOR_EMAIL: "lab@example.com", GIT_COMMITTER_NAME: "Lab", GIT_COMMITTER_EMAIL: "lab@example.com" };
  const git = (folder, ...args) => execFileSync("git", ["-C", folder, ...args], { env, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const commit = (folder, file, text) => {
    FS.writeFileSync(Path.join(folder, file), text);
    git(folder, "add", ".");
    git(folder, "commit", "-qm", text);
  };
  const run = (script, ...folders) => execFileSync("sh", ["-c", script, "sh", ...(folders.length ? folders : [tree, base])], { env, encoding: "utf8" }).trim().split("\n");
  try {
    execFileSync("git", ["init", "-q", "-b", "main", base]);
    commit(base, "a.txt", "one");
    git(base, "worktree", "add", "-q", "-b", "feature", tree);
    assert.deepEqual(run(LOOK_SCRIPT), ["ahead 0", "behind 0", "dirty 0", "branch main"]);
    commit(tree, "b.txt", "two");
    commit(base, "c.txt", "three");
    assert.deepEqual(run(LOOK_SCRIPT), ["ahead 1", "behind 1", "dirty 0", "branch main"]);
    FS.writeFileSync(Path.join(base, "a.txt"), "changed");
    assert.deepEqual(run(MERGE_SCRIPT), ["dirty 1"]);
    git(base, "checkout", "-q", "a.txt");
    assert.deepEqual(run(MERGE_SCRIPT), ["merged main"]);
    assert.equal(FS.readFileSync(Path.join(base, "b.txt"), "utf8"), "two");
    commit(tree, "a.txt", "ours");
    commit(base, "a.txt", "theirs");
    const before = git(base, "rev-parse", "HEAD");
    assert.deepEqual(run(MERGE_SCRIPT), ["conflicts 1"]);
    assert.deepEqual([git(base, "rev-parse", "HEAD"), git(base, "status", "--porcelain")], [before, ""]);
    spawnSync("git", ["-C", base, "merge", "feature"], { env });
    assert.deepEqual(run(MERGE_SCRIPT), ["no merging"]);
    git(base, "merge", "--abort");
    git(base, "checkout", "-q", "--detach");
    assert.deepEqual(run(LOOK_SCRIPT), ["no detached"]);
    assert.deepEqual(run(LOOK_SCRIPT, Path.join(home, "none"), base), ["no worktree"]);
    assert.deepEqual(run(LOOK_SCRIPT, tree, home), ["no repository"]);
  } finally {
    FS.rmSync(home, { recursive: true, force: true });
  }
});

test("programs are read from ps on macOS and from top on Linux", () => {
  assert.deepEqual(["0:07.50", "125:01.00", "2-03:04:05", "01:02:03"].map(spentOf), [7_500, 7_501_000, 183_845_000, 3_723_000]);
  const mac = [
    "  PID  %CPU     RSS      TIME COMM",
    "  412  93.4 1048576   61:02.33 /Applications/My App.app/Contents/MacOS/My App",
    "  500   8.0    2048    0:00.01 ps",
    "  7      0.0   1024    0:01.00 /usr/sbin/syslogd",
  ];
  const [first, second, ...rest] = readProcesses(mac);
  assert.deepEqual([first.name, first.app, first.percent, first.bytes, first.spent], ["My App", "My App", 93.4, 2 ** 30, 3_662_330]);
  assert.deepEqual([second.name, second.app, rest.length], ["syslogd", null, 0]);
  const linux = [
    "top - 10:00:00 up 3 days",
    "Tasks: 100 total",
    "    PID USER      PR  NI    VIRT    RES    SHR S  %CPU  %MEM     TIME+ COMMAND",
    "   4242 pi        20   0   11.1g   1.5g  40000 R 187.5  12.0 125:01.00 node",
    "     17 root      20   0    9000   2048   1000 S   0.0   0.0   0:00.10 top",
  ];
  const [node, ...others] = readProcesses(linux);
  assert.deepEqual([node.name, node.pid, node.percent, node.bytes, node.spent, others.length], ["node", 4242, 187.5, 1.5 * 2 ** 30, 7_501_000, 0]);
  assert.deepEqual(readProcesses(["Mem: 1 used"]), []);
});

test("one account on many machines is one, and none is ever hidden by a guess", () => {
  const window = (usedPercent, more = {}) => ({ id: `w${usedPercent}`, kind: "weekly", label: "Weekly", usedPercent, ...more });
  const provider = (driver, auth, usageLimits, more = {}) => ({ instanceId: driver, driver, enabled: true, installed: true, status: "ready", auth, usageLimits, ...more });
  const source = (machine, providers, usageLimitSources) => ({ machine, server: { providers, usageLimitSources } });
  const at = (minute, windows, more = {}) => ({ checkedAt: `2026-01-01T00:${minute}:00Z`, windows, ...more });
  const accounts = readAccounts([
    source("A", [
      provider("codex", { email: "Me@x.com", workspaceId: "team" }, at("01", [window(40)])),
      provider("claudeAgent", { email: "me@x.com" }, at("01", [window(95), window(5, { kind: "session", label: "5h" })])),
      provider("cursor", {}, undefined),
      provider("opencode", {}, undefined, { enabled: false }),
      provider("copilot", {}, undefined, { installed: false }),
    ]),
    source("B", [
      provider("codex", { email: "me@x.com" }, at("09", [window(60)])),
      provider("claudeAgent", { email: "me@x.com" }, at("09", [])),
      provider("cursor", {}, undefined),
    ]),
    source("C", [provider("codex", { email: "own@x.com", workspaceId: "team" }, at("05", [window(1)]))], [
      { id: "hub", label: "Hub", checkedAt: at("01", []).checkedAt, error: "timeout", accounts: [{ id: "1", driver: "claudeAgent", email: "other@x.com", usageLimits: at("01", []) }] },
    ]),
  ]);
  const short = accounts.map(({ provider: name, name: who, machines, limits }) => [name, who, machines.join(""), limits[0]?.left ?? null]);
  assert.deepEqual(short, [
    ["Claude", "me@x.com", "AB", 5],
    ["Claude", "other@x.com", "C", null],
    ["Codex", "me@x.com", "AB", 40],
    ["Codex", "own@x.com", "C", 99],
    ["Cursor", "cursor", "A", null],
    ["Cursor", "cursor", "B", null],
  ]);
  assert.match(accounts[1].why, /Hub did not answer: timeout/);
  assert.equal(new Set(accounts.map(({ key }) => key)).size, accounts.length);
  // Two workspaces are known, so nothing says which one a machine without a workspace means.
  const open = readAccounts([
    source("A", [provider("codex", { email: "a", workspaceId: "1" }), provider("codex", { email: "a", workspaceId: "2" }, undefined, { instanceId: "codex2" })]),
    source("B", [provider("codex", { email: "a" })]),
  ]);
  assert.equal(open.length, 3);
});
