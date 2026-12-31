import assert from "node:assert/strict";
import { test } from "node:test";

import { actsOf, allActs, allSteps, currentActs, foldersInside, foldersOf, foldersOutside, newActs, ownChange, placeIn, touchedFiles, unexplained, within } from "../src/core/activity.ts";

const ROOT = "/work/app";
const call = (fields) => ({ id: "call", run: "run", at: 1, command: null, files: [], ...fields });
const short = (acts) =>
  acts.map(({ act, path, label, guessed }) => `${label || act}${guessed ? "?" : ""} ${path || "."}`);
const run = (command) => short(actsOf(call({ command }), ROOT));
const change = (...files) => short(actsOf(call({ files }), ROOT));

test("shell commands show the files they read and change, marked as a guess", () => {
  assert.deepEqual(run("cat src/a.ts src/b.ts"), ["read? src/a.ts", "read? src/b.ts"]);
  assert.deepEqual(run("head -n 20 a.txt"), ["read? a.txt"]);
  assert.deepEqual(run("sed -n '1,200p' src/a.ts"), ["read? src/a.ts"]);
  assert.deepEqual(run("sed -i 's/a/b/' a.txt"), ["edit? a.txt"]);
  assert.deepEqual(run("touch new.txt"), ["write? new.txt"]);
  assert.deepEqual(run("mkdir -p a/b"), ["create? a/b"]);
  assert.deepEqual(run("rm -rf old"), ["delete? old"]);
  assert.deepEqual(run("mv a.txt b.txt"), ["delete? a.txt", "move? b.txt"]);
  assert.deepEqual(run("cp a.txt b.txt"), ["read? a.txt", "write? b.txt"]);
  assert.deepEqual(run("echo hello > notes/a.txt"), ["write? notes/a.txt"]);
  assert.deepEqual(run("printf 'a; b' >> a.txt"), ["write? a.txt"]);
  assert.deepEqual(run(`/bin/zsh -lc "cat 'my file.txt'"`), ["read? my file.txt"]);
  assert.deepEqual(run(`cat ${ROOT}/a.txt`), ["read? a.txt"]);
  assert.deepEqual(run("tail -20 a.txt"), ["read? a.txt"]);
  assert.deepEqual(run("head -c100 a.txt"), ["read? a.txt"]);
  assert.deepEqual(run("cat a.txt 2>/dev/null"), ["read? a.txt"]);
  assert.deepEqual(run("mv src/a.ts src/lib/"), ["delete? src/a.ts", "move? src/lib/a.ts"]);
  assert.deepEqual(run("rm -rf dist # clean old build"), ["delete? dist"]);
});

test("a target that may be a folder shows only the file that went there", () => {
  assert.deepEqual(run("mv src/a.ts src/lib"), ["delete? src/a.ts"]);
  assert.deepEqual(run("cp a.txt docs"), ["read? a.txt"]);
});

test("Windows paths keep their backslashes", () => {
  const windows = (command) => short(actsOf(call({ command }), "C:\\work\\app"));
  assert.deepEqual(windows("Get-Content src\\core\\a.ts"), ["read? src/core/a.ts"]);
  assert.deepEqual(windows('Remove-Item -Path "C:\\work\\app\\my file.ts"'), ["delete? my file.ts"]);
  assert.deepEqual(windows("type a.txt"), ["read? a.txt"]);
});

test("after a cd, only full paths are trusted until the shell is back", () => {
  const commands = [
    "cat a.txt",
    "cd packages/web; npm test",
    "cat a.txt",
    "git status",
    `cat ${ROOT}/b.txt`,
    `git -C ${ROOT}/web log`,
    `cd ${ROOT} && npm test`,
    "cat c.txt",
  ];
  const calls = commands.map((command, index) => call({ id: `call-${index}`, command }));
  assert.deepEqual(short(allActs(calls, ROOT)), ["read? a.txt", "git status? .", "read? b.txt", "git log web", "read? c.txt"]);
});

test("a command that could mean two things shows nothing", () => {
  for (const command of [
    "cat a.txt || rm b.txt",
    "cat a.txt 2>/dev/null || true",
    "cat a.txt && rm b.txt &",
    "if test -f a.txt; then cat a.txt; else rm b.txt; fi",
    'for file in a b; do cat "$file.txt"; done',
    "case $1 in a) cat a.txt ;; (b) rm b.txt ;; esac",
    "tidy() { rm b.txt; }",
    'echo "$(cd web && cat a.txt)"',
    "echo $((3 > 2))",
    "[[ a > b.txt ]]",
    "node - <<'EOF'\nx && rm b.txt\ncat a.txt\nEOF",
    "cat $FILE",
    'cat "${FILE:-a.txt}"',
    "cat `which node`",
    'cat "$HOME/a.txt"',
    "cat *.txt",
    "rm -i a.txt",
    "echo a 2> b.txt",
    "head -n a.txt",
    "sed 's/a/b/' a.txt",
    "sed -n 's/a/b/w c.txt' a.txt",
    "mv a b c",
    "cat 'a.txt",
    "bash script.sh",
    "docker run app bash -c 'cat a.txt'",
    "cat a.txt; (rm b.txt",
    "rg needle src",
    "ls src/a.ts",
    "node build.mjs",
    "type node",
    "",
    `cat ${"a".repeat(20_000)}`,
  ]) {
    assert.deepEqual(run(command), [], command.slice(0, 40));
  }
});

test("each command of a joined line counts, in the folder it ran in", () => {
  assert.deepEqual(run("cat a.txt && rm b.txt"), ["read? a.txt", "delete? b.txt"]);
  assert.deepEqual(run("cd web && cat a.txt && git add . && git commit -m 'x && y'"), ["read? web/a.txt", "git add web", "git commit web"]);
  assert.deepEqual(run("cd /work/two && git status && cat src/a.ts"), ["git status /work/two", "read? /work/two/src/a.ts"]);
  assert.deepEqual(run(`cd /work/two && cd ${ROOT}/web && cat a.txt`), ["read? web/a.txt"]);
  assert.deepEqual(run("npm test 2>&1 && cat a.txt # done && rm b.txt"), ["read? a.txt"]);
  assert.deepEqual(run('/bin/zsh -lc "cd web && cat a.txt"'), ["read? web/a.txt"]);
  // One line reads as one command, also with signs that would join or group others.
  assert.deepEqual(run("git log @{u}..HEAD"), ["git log ."]);
  assert.deepEqual(run("git fetch && git stash pop stash@{0}"), ["git fetch .", "git stash ."]);
  assert.deepEqual(run("cat a.txt\n"), ["read? a.txt"]);
  assert.deepEqual(run("{ cat a.txt && rm b.txt; }"), ["read? a.txt", "delete? b.txt"]);
  assert.deepEqual(run("(cd web && cat a.txt); cat b.txt"), ["read? web/a.txt", "read? b.txt"]);
  assert.deepEqual(run("cat a.txt; rm b.txt\nhead -3 c.txt | tee d.txt >/dev/null"), ["read? a.txt", "delete? b.txt", "read? c.txt", "write? d.txt"]);
  assert.deepEqual(run("cat < a.txt > b.txt 2> c.txt"), ["read? a.txt", "write? b.txt"]);
  assert.deepEqual(run("cat > a.py <<'PY'\nrm('b.txt')\nPY\ncat c.txt"), ["write? a.py", "read? c.txt"]);
  // A loop may have moved the shell or not. A subshell can't.
  assert.deepEqual(run("for d in a b; do cd $d; done; cat a.txt"), []);
  assert.deepEqual(run("for d in a b; do ls $d; done > a.txt; cat b.txt"), ["write? a.txt", "read? b.txt"]);
  // The line starts where the shell was before it.
  const lines = ["cd web && cat a.txt", "cat b.txt", `cd ${ROOT} && cat c.txt`, "cat d.txt"];
  const calls = lines.map((command, index) => call({ id: `line-${index}`, command }));
  assert.deepEqual(short(allActs(calls, ROOT)), ["read? web/a.txt", "read? c.txt", "read? d.txt"]);
  // Nobody can say where these went, so only a full path still counts.
  for (const move of ['cd "$DIR"', "cd -", "cd", "pushd web", "Set-Location web", ". ./env.sh"]) {
    assert.deepEqual(run(`${move} && cat a.txt && cat ${ROOT}/b.txt`), ["read? b.txt"], move);
  }
});

test("a folder that had to be there counts, and one that may not have been doesn't", () => {
  // The lines Codex began with in the thread where the panel stayed on the wrong folder.
  const script = 'cd "/home/me/lab.x1" || exit 1\ncd runs/one; ls analysis; cat analysis/a.py|head -36; jq -r \'.out[:9]\' ../two/b.json; date -u';
  const steps = allSteps([call({ command: `/bin/zsh -lc "${script.replace(/["\\$`]/g, "\\$&")}"`, shell: "fresh" })], ROOT);
  assert.deepEqual(short(steps), [
    "visit /home/me/lab.x1/",
    "visit /home/me/lab.x1/runs/one/",
    "read? /home/me/lab.x1/runs/one/analysis/a.py",
    "read? /home/me/lab.x1/runs/two/b.json",
  ]);
  assert.deepEqual(foldersOutside(steps), ["/home/me/lab.x1", "/home/me/lab.x1/runs/one"]);
  assert.deepEqual(run("cd web || { echo no; exit 1; }; cat a.txt"), ["read? web/a.txt"]);
  assert.deepEqual(run("cd web || cd docs; cat a.txt"), []);
  assert.deepEqual(run("cd web || true; cat a.txt"), []);
});

test("variables a script sets itself are filled in", () => {
  assert.deepEqual(run('D=/work/two; cat "$D/a.txt" ${D}/b.txt'), ["read? /work/two/a.txt", "read? /work/two/b.txt"]);
  assert.deepEqual(run("export W=web && cd $W && cat a.txt"), ["read? web/a.txt"]);
  // Only for that one command, or not known at all.
  assert.deepEqual(run("D=web node x.mjs; cat $D/a.txt"), []);
  assert.deepEqual(run("D=$(pwd); cat $D/a.txt"), []);
  assert.deepEqual(run("D='a b'; cat $D"), []);
  const mine = (command) => short(actsOf(call({ command }), "/Users/me/app"));
  assert.deepEqual(mine('cat ~/app/a.txt "$HOME/b.txt"'), ["read? a.txt", "read? /Users/me/b.txt"]);
});

test("searches show the files they were pointed at, and no folders", () => {
  assert.deepEqual(run("grep -n 'a b' src/a.ts src"), ["read? src/a.ts"]);
  assert.deepEqual(run("rg -A 3 -e one -g '*.ts' src/a.ts lib/b.ts"), ["read? src/a.ts", "read? lib/b.ts"]);
  assert.deepEqual(run("jq --arg a b '.x' a.json"), ["read? a.json"]);
  assert.deepEqual(run("sed -i '' 's/a/b/' a.txt b.txt"), ["edit? a.txt", "edit? b.txt"]);
});

test("each agent's shell starts where that agent starts it", () => {
  const line = (shell, ...commands) => commands.map((command, index) => call({ id: `${shell}-${index}`, command, shell }));
  const lines = ["cd web && ls", "cat a.txt", "cd /work/two && ls", "cat b.txt"];
  // Codex begins every command in the project, and Claude goes on where it was.
  assert.deepEqual(short(allActs(line("fresh", ...lines), ROOT)), ["read? a.txt", "read? b.txt"]);
  assert.deepEqual(short(allActs(line("kept", ...lines), ROOT)), ["read? web/a.txt"]);
  // A helper of Claude begins where its parent was, and nobody knows where that is.
  assert.deepEqual(short(allActs(line("kept", "cat a.txt", `cat ${ROOT}/b.txt`, "cd /work/two && cat c.txt"), ROOT, { helper: true })), [
    "read? b.txt",
    "read? /work/two/c.txt",
  ]);
});

test("the current steps say what the agent is on", () => {
  const past = [call({ id: "a", command: "cd web && ls", shell: "kept" })];
  const now = (running) => short(currentActs(past, running, ROOT));
  assert.deepEqual(now([]), []);
  assert.deepEqual(now([call({ id: "b", files: [{ operation: "edit", path: `${ROOT}/a.ts` }] })]), ["edit a.ts"]);
  // In the folder the last command left the shell in.
  assert.deepEqual(now([call({ id: "b", command: "sed -i 's/a/b/' x.ts && git add .", shell: "kept" })]), ["edit? web/x.ts"]);
  assert.deepEqual(now([call({ id: "b", command: "cd /work/two/api && npm test", shell: "kept" })]), ["visit /work/two/api/"]);
  assert.deepEqual(now([call({ id: "b", command: "npm test", shell: "kept" })]), []);
});

test("Git's changes fill in only what no step explains", () => {
  const acts = actsOf(call({ files: [{ operation: "edit", path: "a.ts" }, { operation: "read", path: "b.ts" }] }), ROOT);
  const seen = ["a.ts", "b.ts", "c.ts"].map((path) => ({ key: `git ${path}:0`, run: "", at: 0, act: "changed", path, label: "+1 −0", guessed: false }));
  const rest = unexplained(acts, seen);
  assert.deepEqual(rest.map(({ path }) => path), ["b.ts", "c.ts"]);
  assert.deepEqual(touchedFiles([...acts, ...rest]).map(({ last }) => `${last.act} ${last.path}`), ["changed c.ts", "changed b.ts", "edit a.ts"]);
  // Old changes stand first and stay dark. Only one that came up just now lights up.
  const fresh = { ...seen[2], key: "git c.ts +2:0", at: 100_000 };
  assert.deepEqual(newActs([...rest, ...acts], new Set(acts.map(({ key }) => key)), 101_000).map(({ path }) => path), []);
  assert.deepEqual(newActs([fresh, ...acts], new Set(acts.map(({ key }) => key)), 101_000).map(({ path }) => path), ["c.ts"]);
});

test("a change counts for the folder it lies in, however that folder was opened", () => {
  assert.equal(ownChange("/work/app", "/work/app", "src/a.ts"), "src/a.ts");
  assert.equal(ownChange("/work/app/web", "/work/app", "web/src/a.ts"), "src/a.ts");
  assert.equal(ownChange("/work/app/web", "/work/app", "api/a.ts"), null);
  assert.equal(ownChange("/var/x/app", "/private/var/x/app", "a.ts"), "a.ts");
  assert.equal(ownChange("/home/me/link", "/data/app", "a.ts"), "a.ts");
  assert.equal(ownChange("/work/app", "/work/app", "made/"), "made/");
  // A new folder needs no mention of its own once a step named a file in it.
  const made = { key: "git made/:0", run: "", at: 0, act: "changed", path: "made/", label: "new files", guessed: false };
  const write = (path) => actsOf(call({ files: [{ operation: "add", path }] }), ROOT);
  assert.deepEqual(unexplained(write("made/a.ts"), [made]), []);
  assert.deepEqual(unexplained(write("other/a.ts"), [made]), [made]);
});

test("folders inside the project count when the agent went there or changed something", () => {
  const steps = allSteps(
    [call({ id: "a", command: "cd web && cat ../docs/x.md && rm y.md" }), call({ id: "b", files: [{ operation: "edit", path: "api/src/a.ts" }, { operation: "read", path: "lib/b.ts" }] })],
    ROOT,
  );
  assert.deepEqual(foldersInside(steps), ["web", "api/src"]);
});

test("a short path belongs to the folder the agent's edits were in", () => {
  const edit = (path) => call({ id: path, files: [{ operation: "edit", path: `${ROOT}/${path}` }] });
  const cat = (path) => call({ id: `cat ${path}`, command: `cat ${path}`, shell: "fresh" });
  const read = (calls, top) => short(allActs(calls, ROOT, { top: top && new Set(top) })).filter((act) => act.startsWith("read"));
  assert.deepEqual(read([edit("api/src/a.ts"), cat("src/b.ts")]), ["read? api/src/b.ts"]);
  assert.deepEqual(read([edit("api/src/a.ts"), edit("src/c.ts"), cat("src/b.ts")]), ["read? src/b.ts"]);
  assert.deepEqual(read([edit("api/src/x/a.ts"), edit("web/src/y/a.ts"), cat("src/y/b.ts")]), ["read? web/src/y/b.ts"]);
  assert.deepEqual(read([edit("api/src/a.ts"), edit("web/src/a.ts"), cat("src/b.ts")]), []);
  // Without an edit to go by, the project's own list has to know the name.
  assert.deepEqual(read([cat("src/b.ts")]), ["read? src/b.ts"]);
  assert.deepEqual(read([cat("src/b.ts")], ["src"]), ["read? src/b.ts"]);
  assert.deepEqual(read([cat("src/b.ts")], ["api"]), []);
});

test("a file outside the project keeps its full path", () => {
  assert.deepEqual(run("cat ../secret.txt"), ["read? /work/secret.txt"]);
  assert.deepEqual(run("cat /etc/hosts"), ["read? /etc/hosts"]);
  assert.deepEqual(run("cat ~/.ssh/config"), []);
  assert.deepEqual(run("cat /work/app-two/a.txt"), ["read? /work/app-two/a.txt"]);
  assert.equal(placeIn(ROOT, "../../../a.txt"), null);
  assert.equal(placeIn(ROOT, "/"), null);
  assert.equal(placeIn(ROOT, "/private/tmp/x/a.txt"), "/tmp/x/a.txt");
  assert.equal(placeIn("C:\\work\\app", "C:\\work\\other\\a.ts"), "C:/work/other/a.ts");
  const acts = actsOf(
    call({
      files: [
        { operation: "edit", path: "/work/two/src/a.ts" },
        { operation: "read", path: "/work/three/a.ts" },
        { operation: "edit", path: "b.ts" },
        { operation: "write", path: "/work/two/src/c.ts" },
      ],
    }),
    ROOT,
  );
  assert.deepEqual(foldersOutside(acts), ["/work/two/src"]);
  assert.equal(within(ROOT, "src/../a.txt"), "a.txt");
  assert.equal(within(ROOT, "src/../../a.txt"), null);
  assert.equal(within("/tmp/lab", "/private/tmp/lab/a.txt"), "a.txt");
  assert.equal(within("C:\\work\\app", "c:\\work\\app\\src\\a.ts"), "src/a.ts");
  assert.equal(within("C:\\work\\app", "C:\\work\\other\\a.ts"), null);
  assert.deepEqual(actsOf(call({ command: "cat a.txt" }), ""), []);
});

test("Git commands show their name and folder, and never their arguments", () => {
  assert.deepEqual(run("/bin/zsh -lc 'git -C service status --short'"), ["git status service"]);
  assert.deepEqual(run("git -C 'web app' commit -m 'private message'"), ["git commit web app"]);
  assert.deepEqual(run("git commit -m 'one; two & three (four)'"), ["git commit ."]);
  assert.deepEqual(run("git -C a -C b --no-pager -c color.ui=never log"), ["git log a/b"]);
  assert.deepEqual(run(`git -C${ROOT}/a diff`), ["git diff a"]);
  assert.deepEqual(run("git -C ../outside status"), ["git status /work/outside"]);
  assert.deepEqual(run("git deploy"), []);
  assert.deepEqual(run("git --version"), []);
  assert.deepEqual(run("git diff > a.patch"), ["git diff .", "write? a.patch"]);
  // It ran, whether it worked or not.
  assert.deepEqual(run("git diff --quiet || echo changed"), ["git diff ."]);
  assert.deepEqual(run("git add . && git commit -m x"), ["git add .", "git commit ."]);
});

test("file changes keep the operation the agent named", () => {
  assert.deepEqual(
    change(
      { operation: "add", path: `${ROOT}/a.ts` },
      { operation: "Edit", path: "b.ts" },
      { operation: "delete", path: "c.ts" },
      { operation: "Read", path: "d.ts" },
      { operation: "", path: "e.ts" },
      { operation: "update", path: "/elsewhere/f.ts" },
    ),
    ["create a.ts", "edit b.ts", "delete c.ts", "read d.ts", "write e.ts", "edit /elsewhere/f.ts"],
  );
  assert.deepEqual(change({ operation: "update", path: "new.ts", from: "old.ts" }), [
    "delete old.ts",
    "move new.ts",
  ]);
});

test("each file is listed once with its last act, newest first", () => {
  const acts = ["a.ts", "b.ts", "a.ts"].flatMap((path, index) =>
    actsOf(call({ id: `call-${index}`, files: [{ operation: index === 2 ? "edit" : "read", path }] }), ROOT),
  );
  assert.deepEqual(
    touchedFiles(acts).map(({ last, times }) => [last.path, last.act, times]),
    [["a.ts", "edit", 2], ["b.ts", "read", 1]],
  );
  assert.deepEqual(foldersOf("a/b/c.ts"), ["a", "a/b"]);
  assert.deepEqual(foldersOf("c.ts"), []);
});

test("only new acts light up", () => {
  const at = (id, time) => actsOf(call({ id, at: time, files: [{ operation: "read", path: id }] }), ROOT);
  const acts = [...at("old", 0), ...at("mid", 100_000), ...at("new", 101_000)];
  const paths = (found) => found.map(({ path }) => path);
  const seen = (...ids) => new Set(ids.map((id) => `${id}:0`));
  assert.deepEqual(paths(newActs(acts, seen(), 102_000)), ["mid", "new"]);
  assert.deepEqual(paths(newActs(acts, seen("old", "mid"), 900_000)), ["new"]);
  assert.deepEqual(paths(newActs([...at("older", 0), ...acts], seen("old", "mid", "new"), 102_000)), []);
  // A slow call that started first takes its place before one that was seen already.
  assert.deepEqual(paths(newActs(acts, seen("old", "new"), 102_000)), ["mid"]);
});
