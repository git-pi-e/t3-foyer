import assert from "node:assert/strict";
import { test } from "node:test";

import { answerText, decisionsFrom, listed, merged, needsOlder } from "../src/core/decisions.ts";
import { guidesIn, leftOut } from "../src/core/guides.ts";
import { nextWaiting } from "../src/core/model.ts";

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

test("the next waiting thread is the one after this, and after the last the first again", () => {
  const item = (key, severity = "ask") => ({ severity, thread: { key } });
  const items = [item("a"), item("b"), item("broken", "bad"), item("c")];
  const next = (list, current) => nextWaiting(list, current)?.key ?? null;
  assert.deepEqual([next(items, "a"), next(items, "b"), next(items, "c"), next(items, "elsewhere")], ["b", "c", "a", "a"]);
  assert.equal(next([item("a")], "a"), null);
  assert.equal(next([item("broken", "bad")], ""), null);
});
