// Breaks copies of T3 Code in ways a future release might, then builds Foyer against them.
// Each case must still build, still start, and switch off only the part that lost its footing.
// Run after `foyer update`: node test/resilience.mjs [--at-once 2]
import assert from "node:assert/strict";
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as Path from "node:path";

const root = Path.resolve(import.meta.dirname, "..");
const work = "/tmp/foyer-resilience";
const source = Path.join(root, ".upstream/t3code");
const flag = process.argv.indexOf("--at-once");
const atOnce = flag < 0 ? 2 : Number(process.argv[flag + 1]);

/** One copy of T3 Code, with the ways a case may change it. */
class Copy {
  constructor(index) {
    this.folder = Path.join(work, `copy-${index}`);
    this.t3 = Path.join(this.folder, "t3code");
    this.web = Path.join(this.t3, "apps/web/src");
    this.target = Path.join(this.folder, "published");
    if (!FS.existsSync(this.t3)) {
      FS.mkdirSync(this.folder, { recursive: true });
      CP.execFileSync("git", ["clone", "--quiet", "--no-hardlinks", source, this.t3]);
    }
  }

  edit(file, change) {
    const path = Path.join(this.web, file);
    const before = FS.readFileSync(path, "utf8");
    const after = change(before);
    assert.notEqual(after, before, `The edit to ${file} did nothing`);
    FS.writeFileSync(path, after);
  }

  renameEverywhere(from, to) {
    const files = CP.execFileSync("git", ["grep", "-lw", from, "--", "apps/web/src"], { cwd: this.t3, encoding: "utf8" });
    for (const file of files.trim().split("\n")) {
      const path = Path.join(this.t3, file);
      // Import paths keep the old file name.
      const code = FS.readFileSync(path, "utf8").replaceAll(new RegExp(`(?<!/)\\b${from}\\b`, "g"), to);
      FS.writeFileSync(path, code);
    }
  }

  reset() {
    CP.execFileSync("git", ["checkout", "--quiet", "--force", "HEAD"], { cwd: this.t3 });
    CP.execFileSync("git", ["clean", "-fdq", "apps/web/src", "packages"], { cwd: this.t3 });
  }

  update() {
    const env = {
      ...process.env,
      FOYER_UPSTREAM: this.t3,
      FOYER_STATE: Path.join(this.folder, "state"),
      FOYER_TARGET: this.target,
    };
    const child = CP.spawn(process.execPath, [Path.join(root, "bin/foyer.mjs"), "update"], { env });
    let out = "";
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (data) => (out += data));
    return new Promise((resolve) => child.on("close", (status) => resolve({ status, out })));
  }

  build() {
    return FS.readFileSync(Path.join(this.target, ".foyer-build.json"), "utf8");
  }
}

const CASES = [
  {
    name: "a wrapped component is renamed",
    change: (copy) => copy.renameEverywhere("DraftHeroHeadline", "NewThreadHeadline"),
    off: ["hero"],
  },
  {
    name: "a wrapped component moves to another file",
    change: (copy) => {
      FS.renameSync(
        Path.join(copy.web, "components/chat/ChatHeader.tsx"),
        Path.join(copy.web, "components/chat/ThreadHeader.tsx"),
      );
      copy.edit("components/ChatView.tsx", (code) => code.replaceAll("chat/ChatHeader", "chat/ThreadHeader"));
    },
    off: ["header"],
  },
  {
    name: "a prop Foyer reads is renamed",
    change: (copy) => {
      copy.edit("components/chat/ComposerControlsBar.tsx", (code) =>
        code.replaceAll("multipleModelSelections", "modelTeam"),
      );
      copy.edit("components/chat/ChatComposer.tsx", (code) =>
        code.replace("multipleModelSelections={multipleModelSelections}\n        onMultiple", "modelTeam={multipleModelSelections}\n        onMultiple"),
      );
    },
    off: ["composerBar"],
  },
  {
    name: "a data hook disappears",
    change: (copy) => copy.renameEverywhere("useQuietThreadShells", "useCalmThreads"),
    off: ["threads"],
  },
  {
    name: "a data hook changes its result",
    change: (copy) =>
      copy.edit("hooks/useTheme.ts", (code) => code.replace("    setAppearanceMode,\n    setFollowSystem,", "    setFollowSystem,")),
    off: ["appearance"],
  },
  {
    name: "a styling hook is dropped from the markup",
    change: (copy) => copy.edit("components/ChatView.tsx", (code) => code.replace("            data-chat-header\n", "")),
    off: [],
  },
];

async function survives(copy, { name, change, off }) {
  change(copy);
  const { status, out } = await copy.update();
  assert.equal(status, 0, out);
  const build = JSON.parse(copy.build());
  const lost = [...build.offSlots, ...build.offCapabilities].map(({ id }) => id);
  assert.deepEqual(lost.sort(), [...off].sort());
  return `${name}: ${off.length === 0 ? "nothing switched off" : `only ${off.join(", ")} off`}`;
}

/** A release that cannot build at all must leave the published frontend as it was. */
async function keepsLastBuild(copy) {
  if (!FS.existsSync(copy.target)) {
    FS.mkdirSync(copy.target);
    FS.writeFileSync(Path.join(copy.target, ".foyer-build.json"), "{}");
  }
  const before = copy.build();
  FS.writeFileSync(Path.join(copy.web, "main.tsx"), "this is not a program (");
  const { status } = await copy.update();
  assert.notEqual(status, 0, "The broken release was published");
  assert.equal(copy.build(), before, "The last good build changed");
  return "a release that cannot build leaves the last good build in place";
}

const waiting = [keepsLastBuild, ...CASES.map((entry) => (copy) => survives(copy, entry))];
let failures = 0;
await Promise.all(
  Array.from({ length: atOnce }, async (_, index) => {
    const copy = new Copy(index);
    for (let work = waiting.shift(); work; work = waiting.shift()) {
      copy.reset();
      try {
        console.log(`ok    ${await work(copy)}`);
      } catch (error) {
        failures += 1;
        console.log(`FAIL  ${String(error.message).split("\n").slice(0, 14).join("\n")}`);
      }
    }
  }),
);
FS.rmSync(work, { recursive: true, force: true });
console.log(failures === 0 ? "\nAll cases held." : `\n${failures} failed.`);
process.exitCode = failures === 0 ? 0 : 1;
