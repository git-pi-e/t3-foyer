import assert from "node:assert/strict";
import { test } from "node:test";

import { writtenAsk } from "../src/core/ask.ts";
import { clashes } from "../src/core/clash.ts";
import { changesIn, flip, linesToday, stateOf } from "../src/core/edits.ts";
import { cacheState, shortCount, totals } from "../src/core/usage.ts";

test("a question that closes a reply is found, in any of the usual shapes", () => {
  assert.equal(writtenAsk("All tests pass.\n\nShould I push this to main?"), "Should I push this to main?");
  assert.equal(writtenAsk("Done.\n\n**Which one do you want?**"), "Which one do you want?");
  assert.equal(writtenAsk("Two ways work. Do you want the small fix or the rewrite? [Likely]"), "Do you want the small fix or the rewrite?");
  assert.equal(writtenAsk("Which one should I build?\n\n1. The small fix\n2. The rewrite"), "Which one should I build?");
  assert.equal(writtenAsk("Both are ready.\n\nLet me know which one to merge."), "Let me know which one to merge.");
  assert.equal(writtenAsk('Both drafts are done.\n\nNext: reply "post", or name the ones to drop.'), 'Next: reply "post", or name the ones to drop.');
  assert.equal(writtenAsk("どちらにしますか？"), "どちらにしますか？");
  assert.equal(writtenAsk(`Ready.\n\n${"a".repeat(300)}?`).length, 160);
});

test("a reply that asks for nothing stays out", () => {
  for (const reply of [
    "",
    "Done. All 56 tests pass.",
    "Why did it fail? The key was missing.\n\nI added the key and it works now.",
    "The check was:\n\n```sh\ntest -f a.txt && echo yes?\n```",
    "Fixed the menu.\n\nAnything else?",
    "That is how it works. Does that make sense?",
    "The replies were:\n\n| From | Text |\n| --- | --- |\n| Sam | Please confirm the date |",
    "Is it fast? Yes. It takes 2 ms. I measured it five times. The rest is unchanged.",
  ]) {
    assert.equal(writtenAsk(reply), null, reply.slice(0, 40));
  }
});

const DIFF = `--- a/guide.md
+++ b/guide.md
@@ -1,6 +1,7 @@
 # Guide

-Open Monday to Friday.
+Open Thursday to Sunday.
+Closed on holidays.

 ## Tickets
 Free for children.
@@ -20,4 +21,3 @@
 Bring water.
-Bring a hat.
 Dogs are welcome.
 The end.`;
const AFTER = "# Guide\n\nOpen Thursday to Sunday.\nClosed on holidays.\n\n## Tickets\nFree for children.\n\nBring water.\nDogs are welcome.\nThe end.\n";

test("each change of an edit can be undone on its own, and made again", () => {
  const [hours, hat] = changesIn(DIFF, "edit");
  assert.deepEqual([hours.before, hours.after], [["Open Monday to Friday."], ["Open Thursday to Sunday.", "Closed on holidays."]]);
  assert.deepEqual([hat.before, hat.after], [["Bring a hat."], []]);
  const undone = flip(AFTER, hours, "undone");
  assert.equal(undone, AFTER.replace("Open Thursday to Sunday.\nClosed on holidays.", "Open Monday to Friday."));
  assert.equal(stateOf(undone, hours), "undone");
  assert.equal(stateOf(undone, hat), "made");
  assert.equal(flip(undone, hours, "made"), AFTER);
  assert.match(flip(AFTER, hat, "undone"), /Bring water\.\nBring a hat\.\nDogs are welcome\./);
});

test("an undo survives edits elsewhere, and refuses a place it cannot be sure of", () => {
  const [hours, hat] = changesIn(DIFF, "edit");
  const moved = `Intro\n\n${AFTER.replace("The end.", "The very end.")}`;
  assert.match(flip(moved.replace("# Guide", "Text\n# Guide"), hours, "undone"), /# Guide\n\nOpen Monday to Friday\.\n\n## Tickets/);
  // A line right beside it changed, so this may be another place that only looks like it.
  assert.equal(flip(AFTER.replace("# Guide", "# The guide"), hours, "undone"), null);
  assert.equal(flip(AFTER.replace("Closed on holidays.", "Closed in May."), hours, "undone"), null);
  assert.equal(stateOf("Something else entirely.\n", hours), "gone");
  // The removed line could belong after either of two equal pairs.
  const twice = "Bring water.\nDogs are welcome.\nThe end.\nBring water.\nDogs are welcome.\nThe end.\n";
  assert.equal(flip(twice, hat, "undone"), null);
  assert.equal(flip("Nothing left.\n", hat, "undone"), null);
  // The only blank line of another text is not the one the agent left.
  const [blank] = changesIn("@@ -1,3 +1,3 @@\n One\n-Two\n+\n Three\n", "blank");
  assert.equal(flip("Four\n\nFive", blank, "undone"), null);
  assert.equal(flip("One\n\nThree\n", blank, "undone", 1), "One\nTwo\nThree\n");
});

test("the same words in another section are never taken for the change", () => {
  const [status] = changesIn(
    "@@ -1,7 +1,7 @@\n # Plan\n \n ## API\n-Status: open\n+Status: done\n \n ## Docs\n Written by Ana.\n",
    "status",
  );
  const file = (api) => `# Plan\n\n## API\n${api}## Docs\nWritten by Ana.\n\nStatus: done\n`;
  assert.equal(stateOf(file("Status: open\n\n"), status), "undone");
  assert.equal(stateOf(file("Status: reopened\n\n"), status), "gone");
  assert.equal(flip(file("Status: reopened\n\n"), status, "undone"), null);
  const [bullet] = changesIn("@@ -1,2 +1,3 @@\n ## API\n - Write docs\n+- Add tests\n", "bullet");
  const removed = "## API\n- Write docs\n\n## Web\n- Add tests\n";
  assert.equal(stateOf(removed, bullet), "gone");
  assert.equal(flip(removed, bullet, "undone"), null);
});

test("sections that repeat are told apart, or left alone", () => {
  const list = (heading, middle) => `## ${heading}\n\n- Write docs\n${middle}- Ship it\n\n`;
  const [bullet] = changesIn("@@ -1,5 +1,6 @@\n ## API\n \n - Write docs\n+- Add tests\n - Ship it\n \n", "bullet");
  const file = (middle) => list("API", middle) + list("Web", "- Add tests\n");
  assert.equal(flip(file("- Add tests\n"), bullet, "undone"), file(""));
  assert.equal(flip(file("- Add integration tests\n"), bullet, "undone"), null);
  const [letter] = changesIn("@@ -1,7 +1,7 @@\n a\n b\n c\n-Y\n+X\n d\n e\n f\n", "letter");
  const blocks = (first, second) => `a\nb\nc\n${first}\nd\ne\nf\na\nb\nc\n${second}\nd\ne\nf\n`;
  assert.equal(stateOf(blocks("Y", "X"), letter), "gone");
  assert.equal(stateOf(blocks("X", "X"), letter), "gone");
});

test("with one line of context, the line number says which place is meant", () => {
  const [bullet] = changesIn("@@ -3,2 +3,3 @@\n - Write docs\n+- Add tests\n - Ship it\n", "bullet");
  const list = (heading, middle) => `## ${heading}\n\n- Write docs\n${middle}- Ship it\n\n`;
  const file = (middle) => list("API", middle) + list("Web", "- Add tests\n");
  assert.equal(bullet.newLine, 3);
  assert.equal(flip(file("- Add tests\n"), bullet, "undone", 3), file(""));
  assert.equal(flip(file("- Add integration tests\n"), bullet, "undone", 3), null);
  assert.equal(flip(file("- Add tests\n"), bullet, "undone"), null);
  // Blank lines around a paragraph prove nothing, and its line does.
  const [hours] = changesIn("@@ -2,3 +2,3 @@\n \n-Open Monday.\n+Open Tuesday.\n \n", "hours");
  const guide = "# Guide\n\nOpen Tuesday.\n\nMore.\n";
  assert.equal(flip(guide, hours, "undone", 2), guide.replace("Tuesday", "Monday"));
  assert.equal(flip(`Intro\n${guide}`, hours, "undone", 2), null);
});

test("a change is followed through the edits after it", () => {
  const first = changesIn("@@ -5 +5 @@\n-a\n+b\n@@ -9 +9,2 @@\n-c\n+d\n+e\n", "first");
  const above = changesIn("@@ -1,0 +2,3 @@\n+x\n+\n+y\n", "above");
  const over = changesIn("@@ -12,1 +12,1 @@\n-d\n+D\n", "over");
  const today = (undone, ...edits) => Object.fromEntries(linesToday(edits, new Set(undone)));
  assert.deepEqual(today([], first, above), { "first:0": 7, "first:1": 11, "above:0": 1 });
  assert.deepEqual(today(["above:0"], first, above), { "first:0": 4, "first:1": 8, "above:0": 1 });
  assert.deepEqual(today([], first, above, over), { "first:0": 7, "above:0": 1, "over:0": 11 });
});

test("a diff that T3 cut short never offers half a change", () => {
  const cut = "@@ -1,9 +1,9 @@\n # Plan\n-One\n+Two\n Text\n ## More\n-Old sentence 1\n-Old sent\n… output truncated for transport";
  const changes = changesIn(cut, "cut");
  assert.deepEqual(changes.map(({ before, after }) => [before, after]), [[["One"], ["Two"]]]);
  assert.deepEqual(changesIn("@@ -1,3 +1,3 @@\n A\n-B\n+C", "short"), []);
});

test("every line keeps the ending it had", () => {
  const [change] = changesIn("@@ -1,3 +1,3 @@\n # Plan\n-Status: open\n+Status: done\n A\n", "mixed");
  assert.equal(flip("# Plan\nStatus: done\nA\nB\r\nC\n", change, "undone", 1), "# Plan\nStatus: open\nA\nB\r\nC\n");
  const [last] = changesIn("@@ -1,2 +1,2 @@\n A\n-B\n+C\n\\ No newline at end of file\n", "last");
  assert.equal(flip("A\nC", last, "undone", 1), "A\nB");
  const [gone] = changesIn("@@ -1,3 +1,2 @@\n # Plan\n - One\n-- Two\n", "gone");
  assert.equal(flip("# Plan\r\n- One", gone, "undone"), "# Plan\r\n- One\r\n- Two");
  const [added] = changesIn("@@ -1,2 +1,3 @@\n A\n B\n+C\n", "added");
  assert.equal(flip("A\nB\nC", added, "undone"), "A\nB");
  assert.equal(flip("A\nB", added, "made"), "A\nB\nC");
});

test("an edit of several files gives only the changes of the file that is meant", () => {
  const file = (name, from, to) => `--- "a/${name}"\n+++ "b/${name}"\n@@ -1 +1 @@\n-${from}\n+${to}\n`;
  const diff = file("/work/README.md", "one", "two") + file("/work/docs/README.md", "Node 20", "Node 22");
  const only = (wanted) => changesIn(diff, "many", (path) => path === wanted).map(({ after }) => after[0]);
  assert.deepEqual(only("/work/README.md"), ["two"]);
  assert.deepEqual(only("/work/docs/README.md"), ["Node 22"]);
  // A removed line of a list can look like a header.
  const [change] = changesIn("--- a/x.md\n+++ b/x.md\n@@ -1,2 +1,1 @@\n--- a rule\n keep\n", "rule");
  assert.deepEqual([change.before, change.after], [["-- a rule"], []]);
});

test("line endings stay as they are, and a new file is one change", () => {
  const [hours] = changesIn(DIFF.replaceAll("\n", "\r\n"), "edit");
  const windows = AFTER.replaceAll("\n", "\r\n");
  assert.equal(flip(windows, hours, "undone").includes("Open Monday to Friday.\r\n\r\n## Tickets"), true);
  const [added, ...rest] = changesIn("--- /dev/null\n+++ b/a.md\n@@ -0,0 +1,2 @@\n+# New\n+Text\n", "new");
  assert.deepEqual([added.before, added.after, rest.length], [[], ["# New", "Text"], 0]);
  assert.deepEqual(changesIn("@@ -1 +1 @@\n-same\n+same\n", "x"), []);
  // A removed rule looks like the header of a file.
  assert.deepEqual(changesIn("@@ -1,2 +1,1 @@\n text\n---- a\n", "x")[0].before, ["--- a"]);
});

const act = (path, at, fields = {}) => ({ key: `${path}:${at}`, run: "", at, act: "edit", path, label: "", guessed: false, ...fields });

test("two agents on one file within five minutes clash, and one agent never does", () => {
  const minute = 60_000;
  const agents = [
    { id: "a", name: "Parser", acts: [act("src/a.ts", 0), act("src/b.ts", 0), act("src/c.ts", 0), act("src/d.ts", minute)] },
    { id: "b", name: "Tests", acts: [act("src/a.ts", 2 * minute), act("src/b.ts", 6 * minute), act("src/c.ts", minute, { act: "read" })] },
    { id: "c", name: "Docs", acts: [act("src/d.ts", 2 * minute, { guessed: true })] },
  ];
  assert.deepEqual(
    clashes(agents, 7 * minute).map(({ path, agents: [first, last] }) => [path, first, last]),
    [["src/a.ts", "Parser", "Tests"]],
  );
  assert.deepEqual(clashes(agents, 60 * minute), []);
  assert.deepEqual(clashes([agents[0]], 0), []);
});

test("token counts keep each model and the subagents apart", () => {
  const turn = { model: "opus", input: 1_000, cached: 900, output: 50, others: 0, complete: true };
  const sum = totals([turn, { ...turn, others: 700 }, { ...turn, model: "haiku", input: 10, cached: 0, output: 1, complete: false }]);
  assert.deepEqual(sum.models[0], { model: "opus", fresh: 200, cached: 1_800, output: 100 });
  assert.deepEqual([sum.own, sum.others, sum.complete], [2_111, 700, false]);
  assert.deepEqual(["950", "1.2k", "865k", "1.2M", "1M"], [950, 1_249, 865_372, 1_225_280, 999_900].map(shortCount));
});

test("the cache is warm, nearly cold or cold", () => {
  const hour = 3_600_000;
  assert.deepEqual(cacheState(null, hour, 0), { state: "none" });
  assert.deepEqual(cacheState(hour, hour, 0), { state: "warm", left: hour });
  assert.equal(cacheState(hour, hour, hour - 9 * 60_000).state, "soon");
  assert.deepEqual(cacheState(hour, hour, hour + 5), { state: "cold", since: 5 });
});
