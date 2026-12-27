// Starts a throwaway T3 server with demo projects and scripted threads, then serves a Foyer build.
// node test/lab/start.mjs <build folder>
// With --seed in place of a folder it only creates the demo data.
// It has its own data folder, opens no window, and never touches ~/.t3/userdata.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { installThemes, THEMES } from "../../engine/themes.mjs";

const here = Path.dirname(fileURLToPath(import.meta.url));
const build = Path.resolve(process.argv[2] ?? Path.join(OS.homedir(), ".t3/frontends/t3-foyer"));
const lab = process.env.LAB_HOME ?? "/tmp/foyer-lab";
const base = Path.join(lab, "t3");
const t3 = process.env.LAB_T3 ?? Path.join(OS.homedir(), ".local/bin/t3");
const port = Number(process.env.LAB_PORT ?? 3_988);
const backend = port - 1;
const env = {
  ...process.env,
  // T3 reads PATH from the login shell, and a long shell profile makes that time out after 20 seconds.
  SHELL: "/bin/sh",
  T3CODE_HOME: base,
  T3CODE_NO_BROWSER: "1",
  LAB_LOG: Path.join(lab, "prompts.log"),
};
// A parent T3 thread sets these, and they would point the lab at the real server.
for (const name of Object.keys(env)) {
  if (/^T3CODE_(?!HOME|NO_BROWSER)|^T3_/.test(name)) delete env[name];
}

const cli = (...args) =>
  CP.execFileSync(t3, [...args, "--base-dir", base], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

FS.rmSync(lab, { recursive: true, force: true });
FS.mkdirSync(Path.join(base, "userdata"), { recursive: true });
FS.writeFileSync(
  Path.join(base, "userdata/settings.json"),
  JSON.stringify({
    onboardingCompleted: true,
    defaultRuntimeMode: "approval-required",
    providerInstances: {
      lab: {
        driver: "acpRegistry",
        displayName: "Lab agent",
        config: { source: "local", commandPath: process.execPath, commandArgs: [Path.join(here, "agent.mjs")] },
      },
      codex: { driver: "codex", enabled: false },
      claudeAgent: { driver: "claudeAgent", enabled: false },
    },
  }),
);

// Copies of the user's own themes, so the theme check covers them too.
const themes = Path.join(OS.homedir(), ".t3/userdata/themes");
if (FS.existsSync(themes)) FS.cpSync(themes, Path.join(base, "userdata/themes"), { recursive: true });
installThemes(Path.join(base, "userdata/themes"));

// A theme whose own picture shows through its page colour, in both appearances. Its bands are as uneven as clouds.
const { colors: day, variants } = THEMES[0].file;
const seeThrough = (dark) => {
  const [page, veil] = dark ? ["#000", "#0000008c"] : ["#fff", "#ffffffa6"];
  return [
    `:root { --theme-background-image: repeating-linear-gradient(20deg, #5b7f92 0 90px, #e8eef0 90px 200px); }`,
    `html[data-theme-id] { background: linear-gradient(${veil} 0 0), ${page} var(--theme-background-image) !important; --background: transparent !important; }`,
    `body, #root, [data-workspace-area="conversation"], [data-chat-header], [data-slot="sidebar-inner"] { background: transparent !important; }`,
    `[data-slot="sidebar-container"] { background: ${veil} !important; }`,
  ].join("\n");
};
for (const [appearance, colors] of [["light", day], ["dark", variants.dark.colors ?? variants.dark]]) {
  FS.writeFileSync(
    Path.join(base, "userdata/themes", `see-through-${appearance}.json`),
    JSON.stringify({ version: 1, name: `See-through ${appearance}`, appearance, colors, css: seeThrough(appearance === "dark") }),
  );
}

// Themes with random colours, for LAB_FUZZ=<how many>. The same number always gives the same themes.
let seed = 7;
const random = () => {
  seed = (seed * 1_664_525 + 1_013_904_223) % 4_294_967_296;
  return seed / 4_294_967_296;
};
for (let index = 0; index < Number(process.env.LAB_FUZZ ?? 0); index += 1) {
  const colors = Object.fromEntries(
    Object.keys(THEMES[0].file.colors).map((role) => [
      role,
      `#${Array.from({ length: 3 }, () => Math.floor(random() * 256).toString(16).padStart(2, "0")).join("")}`,
    ]),
  );
  FS.writeFileSync(
    Path.join(base, "userdata/themes", `random-${index}.json`),
    JSON.stringify({ version: 1, name: `Random ${index}`, appearance: index % 2 ? "light" : "dark", colors }),
  );
}

const PROJECTS = {
  "Gallery Guide": "Next: check this weekend’s exhibition dates before updating the map.",
  "Trail Notes": "- [x] import the old routes\n- [ ] write the packing list",
  "Paper Shop": "",
};
for (const [title, status] of Object.entries(PROJECTS)) {
  const slug = title.toLowerCase().replace(/ /g, "-");
  const folder = Path.join(lab, slug);
  FS.mkdirSync(folder, { recursive: true });
  FS.writeFileSync(Path.join(folder, "README.md"), `# ${title}\n\nA demo project.\n`);
  FS.writeFileSync(Path.join(folder, "AGENTS.md"), "Keep changes small.\n");
  CP.execFileSync("git", ["init", "-q", "-b", "main", folder]);
  CP.execFileSync("git", ["-C", folder, "add", "."]);
  CP.execFileSync("git", ["-C", folder, "-c", "user.name=Lab", "-c", "user.email=lab@example.com", "commit", "-qm", "Start"]);
  const notes = Path.join(lab, "vault/20-projects", slug);
  FS.mkdirSync(notes, { recursive: true });
  FS.writeFileSync(Path.join(notes, "overview.md"), `# ${title}\n`);
  if (status) FS.writeFileSync(Path.join(notes, "status.md"), `# Status\n\n${status}\n`);
}
for (const folder of ["00-inbox", "10-identity", "30-areas", "50-decisions", "60-sources"]) {
  FS.mkdirSync(Path.join(lab, "vault", folder), { recursive: true });
}
FS.writeFileSync(Path.join(lab, "vault/10-identity/now.md"), "# Now\n\nTesting.\n");
FS.writeFileSync(
  Path.join(lab, "metrics.json"),
  JSON.stringify({
    bars: {
      title: "What’s working",
      subtitle: "Site visitors · 7 days",
      items: [
        { label: "gallery.example.com", value: 352, url: "https://gallery.example.com" },
        { label: "trails.example.com", value: 263 },
        { label: "paper.example.com", value: 257 },
        { label: "notes.example.com", value: 41 },
      ],
    },
    trends: {
      title: "Growth",
      subtitle: "+25 net in 7 days",
      items: [
        { label: "Newsletter", sub: "weekly", badge: "Main", value: 16301, delta: "131 new", points: [1, 3, 4, 4, 5, 7, 6] },
        { label: "Video", sub: "@demo", value: 220, delta: "+4", points: [1, 1, 1, 2, 3, 5, 6] },
      ],
    },
    insights: ["gallery.example.com had 89 more visitors than trails.example.com"],
  }),
);

const server = CP.spawn(t3, ["serve", "--base-dir", base, "--host", "127.0.0.1", "--port", String(backend), "--no-browser", lab], {
  env,
  stdio: ["ignore", FS.openSync(Path.join(lab, "server.log"), "w"), FS.openSync(Path.join(lab, "server.err"), "w")],
});
let proxy;
const stop = () => {
  proxy?.kill();
  server.once("exit", () => process.exit());
  server.kill();
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

for (let attempt = 0; attempt < 120; attempt += 1) {
  // T3 answers on its port a little before its own commands can find it.
  if (FS.existsSync(Path.join(base, "userdata/server-runtime.json"))) break;
  await new Promise((resolve) => setTimeout(resolve, 500));
}

for (const title of Object.keys(PROJECTS)) {
  cli("project", "add", Path.join(lab, title.toLowerCase().replace(/ /g, "-")), "--title", title);
}
cli("project", "add", Path.join(lab, "vault"), "--title", "Vault");
const THREADS = [
  ["gallery-guide", "Museum map filters", "Add filters to the museum map"],
  ["gallery-guide", "Write the gallery guide", "[edit] Write the gallery guide"],
  ["gallery-guide", "Weekend exhibitions", "List weekend exhibitions"],
  ["trail-notes", "Packing list", "Draft a packing list"],
  ["trail-notes", "Sync the route file", "[fail] Sync the route file"],
  ["paper-shop", "Publish the price list", "[approve] Publish the price list"],
  ["paper-shop", "Index new stock", "[slow] Index new stock"],
];
for (const [folder, title, message] of THREADS) {
  try {
    cli("thread", "start", Path.join(lab, folder), message, "--title", title, "--provider", "lab", "--model", "default");
  } catch (error) {
    console.error(`Could not start ${title}: ${String(error.stderr ?? error.message).trim().split("\n").at(-1)}`);
  }
}

if (process.argv.includes("--seed")) {
  // The scripted agent needs a moment to finish the short threads.
  await new Promise((resolve) => setTimeout(resolve, 8_000));
  stop();
  // The process ends as soon as the server has, so nothing below may run.
  await new Promise(() => {});
}
proxy = CP.spawn(process.execPath, [Path.join(here, "proxy.mjs"), build, String(backend), String(port)], { stdio: "inherit" });
const pairing = cli("pair", "--ttl", "12h", "--label", "lab");
FS.writeFileSync(Path.join(lab, "pair.txt"), pairing);
console.log(`ready ${port}`);
