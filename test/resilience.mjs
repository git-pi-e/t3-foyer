// Breaks a copy of T3 Code in ways a future release might, then builds Foyer against it.
// Each case must still build, still start, and switch off only the part that lost its footing.
// Run after `foyer update`: node test/resilience.mjs
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";

const root = Path.resolve(import.meta.dirname, "..");
const work = "/tmp/foyer-resilience";
const source = Path.join(root, ".upstream/t3code");
const copy = Path.join(work, "t3code");
const web = Path.join(copy, "apps/web/src");
const target = Path.join(work, "published");
const env = {
  ...process.env,
  FOYER_UPSTREAM: copy,
  FOYER_STATE: Path.join(work, "state"),
  FOYER_TARGET: target,
};

const edit = (file, change) => {
  const path = file.startsWith("packages/") ? Path.join(copy, file) : Path.join(web, file);
  const before = FS.readFileSync(path, "utf8");
  const after = change(before);
  assert.notEqual(after, before, `The edit to ${file} did nothing`);
  FS.writeFileSync(path, after);
};
const renameEverywhere = (from, to) => {
  const files = CP.execFileSync("git", ["grep", "-lw", from, "--", "apps/web/src"], { cwd: copy, encoding: "utf8" });
  for (const file of files.trim().split("\n")) {
    const path = Path.join(copy, file);
    // Import paths keep the old file name.
    const code = FS.readFileSync(path, "utf8").replaceAll(new RegExp(`(?<!/)\\b${from}\\b`, "g"), to);
    FS.writeFileSync(path, code);
  }
};

const CASES = [
  {
    name: "a wrapped component is renamed",
    change: () => renameEverywhere("DraftHeroHeadline", "NewThreadHeadline"),
    off: ["hero"],
  },
  {
    name: "a wrapped component moves to another file",
    change: () => {
      FS.renameSync(Path.join(web, "components/chat/ChatHeader.tsx"), Path.join(web, "components/chat/ThreadHeader.tsx"));
      for (const file of ["components/ChatView.tsx"]) {
        edit(file, (code) => code.replaceAll("chat/ChatHeader", "chat/ThreadHeader"));
      }
    },
    off: ["header"],
  },
  {
    name: "a prop Foyer reads is renamed",
    change: () => {
      edit("components/chat/ComposerControlsBar.tsx", (code) =>
        code.replaceAll("multipleModelSelections", "modelTeam"),
      );
      edit("components/chat/ChatComposer.tsx", (code) =>
        code.replace("multipleModelSelections={multipleModelSelections}\n        onMultiple", "modelTeam={multipleModelSelections}\n        onMultiple"),
      );
    },
    off: ["composerBar"],
  },
  {
    name: "a data hook disappears",
    change: () => renameEverywhere("useQuietThreadShells", "useCalmThreads"),
    off: ["threads"],
  },
  {
    name: "a data hook changes its result",
    change: () =>
      edit("hooks/useTheme.ts", (code) => code.replace("    setAppearanceMode,\n    setFollowSystem,", "    setFollowSystem,")),
    off: ["appearance"],
  },
  {
    name: "a styling hook is dropped from the markup",
    change: () => edit("components/ChatView.tsx", (code) => code.replace("            data-chat-header\n", "")),
    off: [],
  },
];

if (!FS.existsSync(copy)) {
  console.log("Cloning T3 Code and installing its packages once.");
  FS.mkdirSync(work, { recursive: true });
  CP.execFileSync("git", ["clone", "--quiet", "--no-hardlinks", source, copy]);
}
const reset = () => {
  CP.execFileSync("git", ["checkout", "--quiet", "--force", "HEAD"], { cwd: copy });
  CP.execFileSync("git", ["clean", "-fdq", "apps/web/src", "packages"], { cwd: copy });
};

let failures = 0;
for (const { name, change, off } of CASES) {
  reset();
  try {
    change();
    const run = CP.spawnSync(process.execPath, [Path.join(root, "bin/foyer.mjs"), "update"], { env, encoding: "utf8" });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const build = JSON.parse(FS.readFileSync(Path.join(target, ".foyer-build.json"), "utf8"));
    const lost = [...build.offSlots, ...build.offCapabilities].map(({ id }) => id);
    assert.deepEqual(lost.sort(), [...off].sort());
    console.log(`ok    ${name}: ${off.length === 0 ? "nothing switched off" : `only ${off.join(", ")} off`}`);
  } catch (error) {
    failures += 1;
    console.log(`FAIL  ${name}\n${String(error.message).split("\n").slice(0, 14).join("\n")}`);
  }
}

// A release that cannot build at all must leave the published frontend as it was.
reset();
const before = FS.readFileSync(Path.join(target, ".foyer-build.json"), "utf8");
FS.writeFileSync(Path.join(web, "main.tsx"), "this is not a program (");
const broken = CP.spawnSync(process.execPath, [Path.join(root, "bin/foyer.mjs"), "update"], { env, encoding: "utf8" });
const kept = FS.readFileSync(Path.join(target, ".foyer-build.json"), "utf8") === before;
if (broken.status !== 0 && kept) {
  console.log("ok    a release that cannot build leaves the last good build in place");
} else {
  failures += 1;
  console.log(`FAIL  a release that cannot build: exit ${broken.status}, kept ${kept}`);
}

console.log(failures === 0 ? "\nAll cases held." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
