import assert from "node:assert/strict";
import { test } from "node:test";

import { answerText, decisionsFrom, listed, merged, needsOlder } from "../src/core/decisions.ts";
import { guidesIn, leftOut } from "../src/core/guides.ts";
import { addedProject, categoryStep, filterKeys, movedNotes, movedTo, nextWaiting, projectNamed } from "../src/core/model.ts";
import { asDecision, draftFor, homeOf, movedAlong, readSaved, withSaved } from "../src/core/saved.ts";

const decision = (key, at, answer = "Yes") => ({ key, topic: "", question: `Question ${key}`, answer, asked: at - 1, at });

test("a question card gives one decision for each question that got an answer", () => {
  const found = decisionsFrom({
    id: "card",
    asked: 4,
    at: 5,
    questions: [
      { id: "0", header: "Paper", question: "Which paper?" },
      { id: "1", header: "Ink", question: "Which inks?" },
      { id: "2", header: "Size", question: "Which size?" },
    ],
    answers: { 0: " Bamboo\n\nonly 2 sheets ", 1: ["Blue", "Red"], 2: "" },
  });
  assert.deepEqual(
    found.map(({ key, topic, answer, at }) => [key, topic, answer, at]),
    [["card:0", "Paper", "Bamboo\n\nonly 2 sheets", 5], ["card:1", "Ink", "Blue, Red", 5]],
  );
  assert.equal(answerText({ answers: ["A", "B"] }), "A, B");
  assert.equal(answerText(null), "");
  assert.equal(answerText("a".repeat(900)).length, 900);
});

test("a second look adds to what is known, and a look at all of it replaces it", () => {
  const before = { mark: 1, until: 100, from: 0, whole: true, decisions: [decision("a", 10), decision("b", 20)] };
  const part = { mark: 2, until: 200, from: 15, whole: false, decisions: [decision("b", 20, "No"), decision("c", 30)] };
  assert.deepEqual(merged(before, part).decisions.map(({ key, answer }) => key + answer), ["aYes", "bNo", "cYes"]);
  assert.equal(merged(before, part).whole, true);
  // The thread was taken back to before b.
  const all = { mark: 3, until: 300, from: 0, whole: true, decisions: [decision("a", 10)] };
  assert.deepEqual(merged(before, all).decisions.map(({ key }) => key), ["a"]);
  // The same in a long thread, where only the last page was read. What came up before that page is still there.
  const page = { mark: 3, until: 300, from: 15, whole: false, decisions: [decision("c", 30)] };
  assert.deepEqual(merged(before, page).decisions.map(({ key }) => key), ["a", "c"]);
  assert.equal(needsOlder(undefined, 50), true);
  assert.equal(needsOlder({ ...before, whole: false }, 50), true);
  assert.equal(needsOlder(before, 50), false);
  assert.equal(needsOlder(before, 150), true);
});

test("decisions are listed once, newest first, and found by any of their words", () => {
  const all = [decision("a", 10, "Bamboo paper"), decision("b", 30, "Hemp"), decision("a", 10, "Bamboo paper")];
  const keys = (query) => listed(all, query).map(({ key }) => key);
  assert.deepEqual(keys(""), ["b", "a"]);
  assert.deepEqual(keys("PAPER question"), ["a"]);
  assert.deepEqual(keys("cotton"), []);
});

test("a saved decision starts from a message only when that is short", () => {
  assert.equal(draftFor(" Use oak. "), "Use oak.");
  assert.equal(draftFor("Use oak. ".repeat(100)), "");
});

test("a saved decision follows its thread and its repository, and is lost with neither", () => {
  const entry = { projectRef: "e:old", project: "repo:github.com/a/b" };
  const projects = [
    { key: "repo:github.com/a/b", members: [{ ref: "e:new" }, { ref: "f:b" }] },
    { key: "e:notes", members: [{ ref: "e:notes" }] },
  ];
  const home = (saved, current) => homeOf(saved, current, projects)?.key ?? null;
  // Removed and added again, or on another machine.
  assert.equal(home(entry), "repo:github.com/a/b");
  // The thread was moved, and the decision goes along.
  assert.equal(home(entry, "e:notes"), "e:notes");
  assert.equal(home({ projectRef: "e:notes", project: "e:notes" }), "e:notes");
  // A plain folder has no name that lasts.
  assert.equal(home({ projectRef: "e:gone", project: "e:gone" }), null);
  assert.equal(home({ projectRef: "e:gone" }), null);
});

test("a saved decision takes over the new project of its thread, before the thread is gone", () => {
  const entry = { key: "a", environmentId: "e", threadId: "t", projectRef: "e:old", project: "e:old", projectTitle: "Old", at: 5 };
  const projects = [{ key: "e:new", title: "New", members: [{ ref: "e:new" }] }];
  const thread = (projectRef) => [{ environmentId: "e", id: "t", projectRef }];
  assert.deepEqual(movedAlong([entry], thread("e:new"), projects), [{ ...entry, projectRef: "e:new", project: "e:new", projectTitle: "New" }]);
  assert.deepEqual(movedAlong([entry], thread("e:old"), projects), []);
  // Not while T3 has not loaded the project, and not without the thread.
  assert.deepEqual(movedAlong([entry], thread("e:other"), projects), []);
  assert.deepEqual(movedAlong([entry], [], projects), []);
});

test("saved decisions are never dropped by a second save, an import or a damaged entry", () => {
  const entry = (key, at, text = "Oak") => ({ key, projectRef: "e:p", environmentId: "e", threadId: "t", thread: "Frames", text, by: "you", at });
  const known = [entry("a", 1), entry("b", 2)];
  assert.deepEqual(withSaved(known, [entry("b", 5, "Pine"), entry("c", 3)]).map(({ key, text }) => key + text), ["aOak", "bPine", "cOak"]);
  // An old backup must not undo a newer change.
  assert.deepEqual(withSaved(known, [entry("b", 1, "Old")]).map(({ text }) => text), ["Oak", "Oak"]);
  // What this version does not know is kept apart, so that it can be written back.
  assert.deepEqual(readSaved(JSON.stringify([entry("a", 1), null, { key: "b" }, 7])), { entries: [entry("a", 1)], others: [null, { key: "b" }, 7] });
  assert.equal(readSaved('{"version":1}'), null);
  assert.equal(readSaved("{"), null);
  assert.deepEqual([asDecision(known[0]).answer, asDecision(known[0]).question], ["Oak", "Saved from your message"]);
});

test("guides are found in every folder of a project, and not in installed packages", () => {
  assert.deepEqual(
    guidesIn([
      "web/README.md",
      "web/AGENTS.md",
      "api/docs/guide/README.txt",
      "api/CLAUDE.md",
      "GEMINI.md",
      "README.md",
      "README.md",
      "api/.github/copilot-instructions.md",
      "api/.claude/CLAUDE.md",
      "web/node_modules/left-pad/README.md",
      "web/.upstream/t3code/AGENTS.md",
      "api/dist/README.md",
      "api/src/readme-parser.ts",
      "api/src/agents.md.ts",
      "web/README.zh-CN.md",
      "web/.claude/worktrees/fix/README.md",
    ]),
    [
      { folder: "", paths: ["GEMINI.md", "README.md"] },
      { folder: "api", paths: ["api/CLAUDE.md", "api/.claude/CLAUDE.md", "api/.github/copilot-instructions.md", "api/docs/guide/README.txt"] },
      { folder: "web", paths: ["web/AGENTS.md", "web/README.md", "web/README.zh-CN.md"] },
    ],
  );
});

test("a search counts as cut only when guides were still coming at its end", () => {
  const noise = Array.from({ length: 199 }, (_, index) => `src/reads/made-${index}.ts`);
  assert.equal(leftOut(["README.md", ...noise]), false);
  assert.equal(leftOut(Array.from({ length: 200 }, (_, index) => `part-${index}/README.md`)), true);
  assert.equal(leftOut(["a/.cursorrules"]), true);
  // Neither source files with such a name nor guides that are never listed.
  assert.equal(leftOut(["src/AgentsTool.ts", "src/ClaudeSkills.ts", ".repos/effect/README.md"]), false);
});

test("the project that T3's dialog added is told apart from others", () => {
  const added = (now, shown, hasLanded = false) => addedProject({ known: new Set(["a", "b"]), now, shown, hasLanded });
  assert.equal(added(["a", "b", "new"], "new"), "new");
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

test("an entry moves to another place and nothing else changes", () => {
  assert.deepEqual(movedTo(["a", "b", "c"], "a", 1), ["b", "a", "c"]);
  assert.deepEqual(movedTo(["a", "b", "c"], "c", 0), ["c", "a", "b"]);
  assert.deepEqual(movedTo(["a", "b", "c"], "a", 9), ["b", "c", "a"]);
  assert.deepEqual(movedTo(["a", "b"], "x", 0), ["a", "b"]);
});

test("project settings follow a project when Git names it", () => {
  const notes = (category, more = {}) => ({ category, tags: [], link: "", nextStep: "", nextStepAt: 0, ...more });
  const repo = { key: "repo:x", members: [{ ref: "mac:1" }, { ref: "server:2" }] };
  assert.deepEqual(movedNotes([repo], { "mac:1": notes("work"), other: notes("fun") }, ["work", "fun"]), { notes: { "repo:x": notes("work"), other: notes("fun") }, copies: [] });
  // What is known under the lasting name wins, and gaps are filled.
  assert.deepEqual(movedNotes([repo], { "mac:1": notes("work", { link: "l" }), "repo:x": notes("fun") }, ["work", "fun"]), { notes: { "repo:x": notes("fun", { link: "l" }) }, copies: [{ key: "repo:x", category: "fun" }] });
  assert.deepEqual(movedNotes([repo], { "mac:1": notes("work"), "repo:x": notes("") }, ["work", "fun"]), { notes: { "repo:x": notes("work") }, copies: [] });
  // A category that was removed does not count, and the one that was just chosen does.
  assert.deepEqual(movedNotes([repo], { "mac:1": notes("work"), "repo:x": notes("gone") }, ["work", "fun"]), { notes: { "repo:x": notes("work") }, copies: [] });
  // What was stored under the old name still finds the project.
  assert.equal(projectNamed([{ project: repo }], "mac:1")?.project, repo);
  assert.equal(projectNamed([{ project: repo }], "mac:9"), undefined);
  assert.equal(movedNotes([repo], { "repo:x": notes("fun") }, ["work", "fun"]), null);
  // A plain folder keeps its id as its name.
  assert.equal(movedNotes([{ key: "mac:3", members: [{ ref: "mac:3" }] }], { "mac:3": notes("work") }, ["work", "fun"]), null);
});

test("a category filters by every group of T3's that holds one of its projects and is in its list", () => {
  const groups = [
    { key: "repo", refs: ["mac:1", "server:9"], listed: true },
    { key: "notes", refs: ["mac:2"], listed: true },
    { key: "archived", refs: ["mac:3"], listed: false },
  ];
  assert.deepEqual(filterKeys(groups, ["server:9", "mac:1", "mac:2", "mac:3"]), ["repo", "notes"]);
  assert.deepEqual(filterKeys(groups, ["mac:7"]), []);
  assert.deepEqual(filterKeys(groups, []), []);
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
  assert.deepEqual(step(["a"], ["a"], ["a", "b"]), plain(["a", "b"]));
  // The only machine was hidden while a thread from elsewhere was in the list. The category waits for it.
  assert.deepEqual(step(["a"], ["a", "x"], []), plain([]));
  assert.deepEqual(step(["a"], ["x"], []), plain([]));
  assert.deepEqual(step([], [], ["a"]), plain(["a"]));
  // With a machine offline, only what nobody has heard of stays. What was sorted out or archived goes.
  const offline = { loaded: ["a", "c"], ready: false };
  assert.equal(step(["a", "b"], ["a", "b"], ["a"], offline), null);
  assert.deepEqual(step(["a", "c"], ["a", "c"], ["a"], offline), plain(["a"]));
  assert.deepEqual(step(["a"], ["a"], [], offline), plain([]));
  assert.equal(step(["a"], ["a"], [], { loaded: [], ready: false }), null);
  // The category was deleted.
  assert.equal(step(["a"], ["a"], null), "clear");
  assert.equal(step(["a"], ["x"], null), "leave");
});

test("the next waiting thread is the one after this, and after the last the first again", () => {
  const item = (key, severity = "ask") => ({ severity, thread: { key } });
  const items = [item("a"), item("b"), item("broken", "bad"), item("c")];
  const next = (list, current) => nextWaiting(list, current)?.key ?? null;
  assert.deepEqual([next(items, "a"), next(items, "b"), next(items, "c"), next(items, "elsewhere")], ["b", "c", "a", "a"]);
  assert.equal(next([item("a")], "a"), null);
  assert.equal(next([item("broken", "bad")], ""), null);
});
