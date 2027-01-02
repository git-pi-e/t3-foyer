// What Home and the sidebar show, worked out from threads, projects and settings.
import assert from "node:assert/strict";
import { test } from "node:test";

import { greeting, webLink, when } from "../src/core/format.ts";
import {
  activity,
  addedProject,
  categoryStep,
  filterKeys,
  inbox,
  modelTrends,
  movedNotes,
  nextStep,
  nextStepFrom,
  nextWaiting,
  parseMetrics,
  projectBars,
  projectNamed,
  readyToReview,
  sparkline,
  swarmPrompt,
  workspaceOf,
  writableFolder,
} from "../src/core/model.ts";

const NOW = Date.parse("2026-12-24T16:00:00");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const thread = (id, change = {}) => ({
  key: `m:${id}`,
  environmentId: "m",
  id,
  projectRef: "m:a",
  title: id,
  state: "ready",
  createdAt: NOW - HOUR,
  updatedAt: NOW - HOUR,
  completedAt: NOW - HOUR,
  workingSince: null,
  unread: false,
  settled: false,
  pinned: false,
  snoozed: false,
  startedBy: "user",
  provider: "codex",
  model: "gpt",
  error: null,
  preview: "",
  runKey: null,
  ...change,
});
const project = (key, root = `/Users/me/${key}`) => ({
  key,
  title: key,
  pinned: false,
  scratch: false,
  updatedAt: 0,
  members: [{ ref: `m:${key}`, environmentId: "m", projectId: key, root }],
  webUrl: "",
  source: null,
});
const swarm = (prompt) => ({ swarm: { count: 3, prompt } });

test("requests lead the inbox and never expire, and failures leave it once they are old, settled or snoozed", () => {
  const items = inbox(
    [
      thread("old failure", { state: "failed", updatedAt: NOW - 30 * DAY }),
      thread("settled failure", { state: "failed", settled: true }),
      thread("snoozed stop", { state: "interrupted", snoozed: true }),
      thread("failure", { state: "failed" }),
      thread("old question", { state: "input", updatedAt: NOW - 90 * DAY, settled: true }),
      thread("approval", { state: "approval" }),
      thread("fine"),
    ],
    7,
    NOW,
  );
  assert.deepEqual(items.map((item) => item.thread.id), ["approval", "old question", "failure"]);
});

test("only unread, unsettled threads are ready to review", () => {
  const found = readyToReview([
    thread("read"),
    thread("new", { unread: true }),
    thread("settled", { unread: true, settled: true }),
    thread("working", { unread: true, state: "working" }),
  ]);
  assert.deepEqual(found.map(({ id }) => id), ["new"]);
});

test("activity counts a project's threads across its machines", () => {
  const shared = { ...project("a"), members: [...project("a").members, { ref: "n:a", environmentId: "n", projectId: "a", root: "/a" }] };
  const entries = activity([project("b"), shared], [
    thread("1"),
    thread("2", { projectRef: "n:a" }),
    thread("3", { updatedAt: NOW - 20 * DAY }),
  ]);
  assert.equal(entries[0].project.key, "a");
  assert.deepEqual(projectBars(entries, 7, NOW).items.map(({ label, value }) => [label, value]), [["a", 2]]);
});

test("nothing draws again while the lists are the same, and nothing old is shown once one is replaced", () => {
  const projects = [project("a")];
  const threads = [thread("1"), thread("2", { state: "failed" })];
  const first = workspaceOf(projects, threads);
  assert.equal(workspaceOf(projects, threads), first);
  assert.equal(inbox(threads, 7, NOW), inbox(threads, 7, NOW));
  const later = [thread("1", { state: "approval" }), threads[1]];
  assert.equal(workspaceOf(projects, later).projects[0].threads[0].state, "approval");
  assert.deepEqual(inbox(later, 7, NOW).map(({ thread: { id } }) => id), ["1", "2"]);
  assert.equal(inbox(threads, 7, NOW + 30 * DAY).length, 0);
});

test("trends place each thread on its local day and compare with the window before", () => {
  const { items } = modelTrends(
    [thread("today"), thread("yesterday", { createdAt: NOW - DAY }), thread("before", { createdAt: NOW - 8 * DAY })],
    7,
    NOW,
  );
  assert.deepEqual(items[0].points, [0, 0, 0, 0, 0, 1, 1]);
  assert.equal(items[0].delta, "+1 vs before");
  for (const points of [[], [4], [0, 0]]) assert.doesNotMatch(sparkline(points), /NaN/, "A line without a rise still draws");
});

test("the next step comes from a Next line, a Next section or an open box", () => {
  assert.equal(nextStepFrom("# Status\n\nNext: check the dates"), "Check the dates");
  assert.equal(nextStepFrom("**Next step:** `ship` it"), "Ship it");
  assert.equal(nextStepFrom("## Next steps\n\n- [x] done\n- [ ] write docs"), "Write docs");
  assert.equal(nextStepFrom("- [x] one\n- [ ] keep snake_case"), "Keep snake_case");
  assert.equal(nextStepFrom("The next release is far away."), "");
  assert.equal(nextStepFrom("## Next\n\n## Later\n- no"), "");
});

test("the user's own next step wins over the vault and the last thread", () => {
  const notes = { nextStep: "Mine", nextStepAt: 5 };
  assert.equal(nextStep(notes, "Vault", [thread("t")]).text, "Mine");
  assert.equal(nextStep(undefined, "Vault", [thread("t")]).text, "Vault");
  assert.equal(nextStep(undefined, "", [thread("t")]).text, "Pick up “t”");
  assert.equal(nextStep(undefined, "", []).text, "");
});

test("swarm mode leaves commands and empty prompts alone", () => {
  assert.equal(swarmPrompt(swarm("Use {count}: {prompt}"), "go"), "Use 3: go");
  assert.equal(swarmPrompt(swarm("Use a team."), "go"), "Use a team.\n\ngo");
  assert.equal(swarmPrompt(swarm("{prompt}!"), "/compact"), "/compact");
  assert.equal(swarmPrompt(swarm("{prompt}!"), "  "), "  ");
  assert.equal(swarmPrompt(swarm("Do {prompt}"), "fill {count} $& {x}"), "Do fill {count} $& {x}");
});

test("metrics keep good rows and explain bad files", () => {
  const { bars, trends } = parseMetrics(
    JSON.stringify({
      bars: { items: [{ label: "a", value: 3, url: "javascript:alert(1)" }, "junk", { value: "x" }] },
      trends: { title: "T", items: [{ label: "b", value: 2, points: [1, "x", 3] }] },
    }),
  );
  assert.deepEqual(bars.items.map(({ label, value, url }) => [label, value, url]), [["a", 3, ""], ["Untitled", 0, ""]]);
  assert.deepEqual(trends.items[0].points, [1, 0, 3]);
  assert.throws(() => parseMetrics("{"), /not valid JSON/);
  assert.throws(() => parseMetrics("[]"), /one JSON object/);
  assert.throws(() => parseMetrics("{}"), /needs a bars/);
});

test("a folder is writable only inside a project on this machine", () => {
  const entries = activity([project("notes", "/Users/me/vault"), project("deep", "/Users/me/vault/work")], []);
  assert.equal(writableFolder(entries, "m", "~/vault")?.inside, "");
  assert.equal(writableFolder(entries, "m", "~/vault/work/a/")?.inside, "a");
  assert.equal(writableFolder(entries, "m", "/Users/me/vaulted"), null);
  assert.equal(writableFolder(entries, "other", "~/vault"), null);
  assert.equal(writableFolder(entries, "m", ""), null);
});

test("the greeting follows the clock, and only what is from today shows a time", () => {
  assert.equal(greeting(" Ada ", new Date(2026, 0, 1, 9)), "Good morning, Ada.");
  assert.equal(greeting("", new Date(2026, 0, 1, 2)), "Good evening.");
  // Some languages count the hours to 12 and others to 24.
  assert.match(when(NOW - HOUR, NOW), /\b(3|15)\D00/);
  assert.match(when(NOW - 3 * DAY, NOW), /21/);
});

test("links from settings can only open web pages", () => {
  assert.equal(webLink("https://a.example"), "https://a.example");
  assert.equal(webLink("a.example/x"), "https://a.example/x");
  for (const unsafe of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "file:///etc/hosts"]) {
    assert.match(webLink(unsafe), /^https:\/\//);
  }
});

test("the next waiting thread is the one after this, and after the last the first again", () => {
  const item = (key, severity = "ask") => ({ severity, thread: { key } });
  const items = [item("a"), item("b"), item("broken", "bad"), item("c")];
  const next = (list, current) => nextWaiting(list, current)?.key ?? null;
  assert.deepEqual(["a", "b", "c", "elsewhere"].map((current) => next(items, current)), ["b", "c", "a", "a"]);
  assert.equal(next([item("a")], "a"), null);
  assert.equal(next([item("broken", "bad")], ""), null);
});

test("the project that T3's dialog added is told apart from others", () => {
  const added = (now, shown, hasLanded = false) => addedProject({ known: new Set(["a", "b"]), now, shown, hasLanded });
  // T3 shows it before the list has it.
  assert.equal(added(["a", "b"], "new", true), null);
  // An agent or another machine brings one, and nobody asked for that.
  assert.equal(added(["a", "b", "x"], null), null);
  assert.equal(added(["a", "b", "x"], "a"), null);
  assert.equal(added(["a", "b", "x", "new"], "new"), "new");
  // The folder was a project already. Without the dialog having gone there, it is only a page the person opened.
  assert.equal(added(["a", "b"], "b", true), "b");
  assert.equal(added(["a", "b"], "b", false), null);
});

test("project settings follow a project when Git names it", () => {
  const notes = (category, more = {}) => ({ category, tags: [], link: "", nextStep: "", nextStepAt: 0, ...more });
  const repo = { key: "repo:x", members: [{ ref: "mac:1" }, { ref: "server:2" }] };
  const moved = (saved, projects = [repo]) => movedNotes(projects, saved, ["work", "fun"]);
  assert.deepEqual(moved({ "mac:1": notes("work"), other: notes("fun") }), { notes: { "repo:x": notes("work"), other: notes("fun") }, copies: [] });
  // What is known under the lasting name wins, and gaps are filled.
  assert.deepEqual(moved({ "mac:1": notes("work", { link: "l" }), "repo:x": notes("fun") }), { notes: { "repo:x": notes("fun", { link: "l" }) }, copies: [{ key: "repo:x", category: "fun" }] });
  assert.deepEqual(moved({ "mac:1": notes("work"), "repo:x": notes("") }), { notes: { "repo:x": notes("work") }, copies: [] });
  // A category that was removed does not count, and the one that was just chosen does.
  assert.deepEqual(moved({ "mac:1": notes("work"), "repo:x": notes("gone") }), { notes: { "repo:x": notes("work") }, copies: [] });
  assert.equal(moved({ "repo:x": notes("fun") }), null);
  // A plain folder keeps its id as its name.
  assert.equal(moved({ "mac:3": notes("work") }, [{ key: "mac:3", members: [{ ref: "mac:3" }] }]), null);
  // What was stored under the old name still finds the project.
  assert.equal(projectNamed([{ project: repo }], "mac:1")?.project, repo);
  assert.equal(projectNamed([{ project: repo }], "mac:9"), undefined);
});

test("a category filters by every group of T3's that holds one of its projects and is in its list", () => {
  const groups = [
    { key: "repo", refs: ["mac:1", "server:9"], listed: true },
    { key: "notes", refs: ["mac:2"], listed: true },
    { key: "archived", refs: ["mac:3"], listed: false },
  ];
  assert.deepEqual(filterKeys(groups, ["server:9", "mac:1", "mac:2", "mac:3"]), ["repo", "notes"]);
  assert.deepEqual(filterKeys(groups, ["mac:7"]), []);
});

test("a category follows its projects, and gives way to a filter chosen in T3", () => {
  const step = (set, current, wanted, { loaded = ["a", "b", "c", "x"], ready = true } = {}) => categoryStep({ set, current, wanted, loaded, ready });
  const plain = (keys) => ({ own: keys, filter: keys });
  assert.equal(step(["a", "b"], ["b", "a"], ["a", "b"]), null);
  assert.deepEqual(step(["a"], ["a"], ["a", "b"]), plain(["a", "b"]));
  assert.deepEqual(step(["a", "b"], ["a", "b"], ["a"]), plain(["a"]));
  assert.deepEqual(step(["a"], ["a"], []), plain([]));
  // Another choice in T3's menu, or its cross.
  assert.equal(step(["a", "b"], ["a"], ["a", "b"]), "leave");
  assert.equal(step(["a"], [], ["a"]), "leave");
  assert.equal(step(["a"], ["x"], ["a"]), "leave");
  assert.equal(step([], ["x"], []), "leave");
  // T3 added the project of a thread that was opened. The category still follows its own projects.
  assert.equal(step(["a"], ["a", "x"], ["a"]), null);
  assert.deepEqual(step(["a"], ["a", "x"], ["a", "b"]), { own: ["a", "b"], filter: ["a", "b", "x"] });
  assert.deepEqual(step(["a", "b"], ["a", "b", "x"], ["a"]), { own: ["a"], filter: ["a", "x"] });
  assert.deepEqual(step(["a"], ["a", "x"], ["a", "x"]), { own: ["a", "x"], filter: ["a", "x"] });
  // A machine was hidden in T3, and shown again.
  assert.deepEqual(step(["a", "b"], ["a"], ["a"]), plain(["a"]));
  assert.deepEqual(step(["a", "b"], ["a", "x"], ["a"]), { own: ["a"], filter: ["a", "x"] });
  // The only machine was hidden while a thread from elsewhere was in the list. The category waits for it.
  assert.deepEqual(step(["a"], ["a", "x"], []), plain([]));
  assert.deepEqual(step(["a"], ["x"], []), plain([]));
  assert.deepEqual(step([], [], ["a"]), plain(["a"]));
  // With a machine offline, only what nobody has heard of stays. What was sorted out or archived goes.
  const offline = { loaded: ["a", "c"], ready: false };
  assert.equal(step(["a", "b"], ["a", "b"], ["a"], offline), null);
  assert.deepEqual(step(["a", "c"], ["a", "c"], ["a"], offline), plain(["a"]));
  assert.equal(step(["a"], ["a"], [], { loaded: [], ready: false }), null);
  // The category was deleted.
  assert.equal(step(["a"], ["a"], null), "clear");
  assert.equal(step(["a"], ["x"], null), "leave");
});
