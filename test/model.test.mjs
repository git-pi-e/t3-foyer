import assert from "node:assert/strict";
import { test } from "node:test";

import { greeting, joinPath, slug, webLink, when } from "../src/core/format.ts";
import {
  activity,
  inbox,
  modelTrends,
  nextStep,
  nextStepFrom,
  parseMetrics,
  projectBars,
  readyToReview,
  running,
  sparkline,
  swarmPrompt,
  workspaceOf,
  writableFolder,
} from "../src/core/model.ts";
import { lastOf } from "../src/core/once.ts";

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
  links: [],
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

test("requests lead the inbox and never expire", () => {
  const items = inbox(
    [
      thread("old failure", { state: "failed", updatedAt: NOW - 30 * DAY }),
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

test("settled and snoozed failures leave the inbox", () => {
  const items = inbox(
    [thread("a", { state: "failed", settled: true }), thread("b", { state: "interrupted", snoozed: true })],
    7,
    NOW,
  );
  assert.equal(items.length, 0);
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

test("the last answer is kept for the same values, and worked out again for any other", () => {
  let runs = 0;
  const total = lastOf((list, extra = 0) => {
    runs += 1;
    return { sum: list.reduce((sum, value) => sum + value, extra) };
  });
  const list = [1, 2];
  const first = total(list);
  assert.equal(total(list), first, "the same object for the same list");
  assert.equal(runs, 1);
  // A list with the same numbers is another list, because nobody says it was not edited.
  assert.notEqual(total([1, 2]), first);
  assert.deepEqual(total(list, 5), { sum: 8 });
  // One more value is another question, also when it is the default.
  assert.deepEqual(total(list), { sum: 3 });
  assert.equal(runs, 4);
});

test("everyone gets the same workspace until a list is replaced", () => {
  const projects = [project("a"), project("b")];
  const threads = [thread("1"), thread("2", { projectRef: "m:b", state: "failed" })];
  const first = workspaceOf(projects, threads);
  assert.equal(workspaceOf(projects, threads), first);
  assert.equal(first.projectOf(threads[1]).key, "b");
  assert.equal(inbox(threads, 7, NOW), inbox(threads, 7, NOW));
  // A thread that changes arrives in a new list, and then nothing old may be handed out.
  const later = [thread("1", { state: "approval" }), threads[1]];
  const second = workspaceOf(projects, later);
  assert.notEqual(second, first);
  assert.equal(second.projects.find(({ project: { key } }) => key === "a").threads[0].state, "approval");
  assert.deepEqual(inbox(later, 7, NOW).map(({ thread: { id } }) => id), ["1", "2"]);
  assert.deepEqual(inbox(threads, 7, NOW).map(({ thread: { id } }) => id), ["2"]);
  // The clock and the written questions count as well.
  assert.equal(inbox(threads, 7, NOW + 30 * DAY).length, 0);
  assert.deepEqual(inbox([thread("1")], 7, NOW, new Map([["m:1", "Blue or green?"]])).map(({ tag }) => tag), ["Question"]);
  assert.equal(running(later), running(later));
  assert.deepEqual(running([thread("w", { state: "working" })]).map(({ id }) => id), ["w"]);
});

test("trends place each thread on its local day and compare with the window before", () => {
  const { items } = modelTrends(
    [thread("today"), thread("yesterday", { createdAt: NOW - DAY }), thread("before", { createdAt: NOW - 8 * DAY })],
    7,
    NOW,
  );
  assert.deepEqual(items[0].points, [0, 0, 0, 0, 0, 1, 1]);
  assert.equal(items[0].delta, "+1 vs before");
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
  assert.equal(nextStep(notes, "Vault", [thread("t")]).source, "note");
  assert.equal(nextStep(undefined, "Vault", [thread("t")]).source, "vault");
  assert.equal(nextStep(undefined, "", [thread("t")]).text, "Pick up “t”");
  assert.equal(nextStep(undefined, "", []).source, "none");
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

test("sparklines handle flat, single and empty series", () => {
  assert.equal(sparkline([]), "");
  assert.equal(sparkline([4]), "M0.0 14.0L100.0 14.0");
  assert.equal(sparkline([0, 1]), "M0.0 26.0L100.0 2.0");
});

test("links from settings can only open web pages", () => {
  assert.equal(webLink("https://a.example"), "https://a.example");
  assert.equal(webLink("a.example/x"), "https://a.example/x");
  for (const unsafe of ["javascript:alert(1)", " JavaScript:alert(1)", "data:text/html,x", "file:///etc/hosts"]) {
    assert.match(webLink(unsafe), /^https:\/\//);
  }
});

test("text helpers", () => {
  assert.equal(greeting(" Ada ", new Date(2026, 0, 1, 9)), "Good morning, Ada.");
  assert.equal(greeting("", new Date(2026, 0, 1, 2)), "Good evening.");
  assert.equal(slug("Gallery Guide!"), "gallery-guide");
  assert.equal(joinPath("/a/", "/b/", "", "c.md"), "/a/b/c.md");
  assert.match(when(NOW - HOUR, NOW), /3:00/);
  assert.match(when(NOW - 3 * DAY, NOW), /21/);
});
