// Starts a throwaway T3 server with demo projects and scripted threads, then serves a Foyer build.
// node test/lab/start.mjs <build folder>
// With --seed in place of a folder it only creates the demo data.
// It has its own data folder, opens no window, and never touches ~/.t3/userdata.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";
import * as Zlib from "node:zlib";

import { installThemes, THEMES } from "../../engine/themes.mjs";
import { base, cli, env, lab, startThread, t3 } from "./cli.mjs";

const here = Path.dirname(fileURLToPath(import.meta.url));
const build = Path.resolve(process.argv[2] ?? Path.join(OS.homedir(), ".t3/frontends/t3-foyer"));
const port = Number(process.env.LAB_PORT ?? 3_988);
const backend = port - 1;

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
      // A second one, so there is something to compare.
      other: {
        driver: "acpRegistry",
        displayName: "Other agent",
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

/** Three rooms in plain colours, as a PNG file. */
function floorMap() {
  const [width, height] = [640, 360];
  const rows = Buffer.alloc((width * 3 + 1) * height);
  const colourAt = (x, y) => (y > 240 ? [233, 196, 106] : x < 260 ? [38, 70, 83] : x < 270 || y > 230 ? [250, 246, 235] : [231, 111, 81]);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) rows.set(colourAt(x, y), y * (width * 3 + 1) + 1 + x * 3);
  }
  const chunk = (name, data) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const ends = [Buffer.alloc(4), Buffer.alloc(4)];
    ends[0].writeUInt32BE(data.length);
    ends[1].writeUInt32BE(Zlib.crc32(body));
    return Buffer.concat([ends[0], body, ends[1]]);
  };
  const head = Buffer.from([0, 0, width >> 8, width & 255, 0, 0, height >> 8, height & 255, 8, 2, 0, 0, 0]);
  const start = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([start, chunk("IHDR", head), chunk("IDAT", Zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

// One guide with everything a README can hold, so the Context panel has more to draw than a heading.
const VISITING_GUIDE = `---
title: Visiting guide
owner: Ada
---

# Visiting guide

How the gallery map is put together. Go to [the rooms](#rooms), or read [the project's own page](../README.md).

![Map of the ground floor](images/map.png)

## Rooms

| Room | Opens | Prints |
| --- | --- | ---: |
| North hall | 10:00 | 24 |
| Print room | 11:00 | 12 |

<table>
<tr>
<th width="50%">Weekdays</th>
<th width="50%">Weekends</th>
</tr>
<tr>
<td valign="top">

**Quiet hours** last until noon.

</td>
<td valign="top">

Open late, with <kbd>guided</kbd> tours.

<img src="images/map.png" width="120" alt="Small map">

</td>
</tr>
</table>

## Before the opening

- [x] Hang the prints
- [ ] Print the map

\`\`\`sh
npm run map -- --floor ground
\`\`\`

<details>
<summary>Why the map is a picture</summary>

It is drawn by hand, and saved as \`docs/images/map.png\`.

</details>
`;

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
  if (title === "Gallery Guide") {
    FS.mkdirSync(Path.join(folder, "docs/images"), { recursive: true });
    FS.writeFileSync(Path.join(folder, "docs/images/map.png"), floorMap());
    FS.writeFileSync(Path.join(folder, "docs/README.md"), VISITING_GUIDE);
  }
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
  ["gallery-guide", "Write the gallery guide", "[edit] [page] Write the gallery guide"],
  ["gallery-guide", "Weekend exhibitions", "List weekend exhibitions"],
  ["trail-notes", "Packing list", "[tools] [shell] Draft a packing list"],
  ["trail-notes", "Sync the route file", "[fail] Sync the route file"],
  ["paper-shop", "Publish the price list", "[approve] Publish the price list"],
  ["paper-shop", "Index new stock", "[slow] Index new stock"],
];
for (const [folder, title, message] of THREADS) {
  try {
    startThread(folder, title, message);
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
