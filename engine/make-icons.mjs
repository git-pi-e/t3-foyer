// Copies the icons Foyer uses out of Lucide into src/ui/icons.ts.
// Run by hand after changing the list: node engine/make-icons.mjs
import * as FS from "node:fs";
import { createRequire } from "node:module";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(Path.join(root, ".upstream/t3code/apps/web/package.json"));

const ICONS = {
  home: "house",
  checklist: "list-checks",
  library: "library",
  repeat: "repeat",
  chart: "chart-no-axes-column",
  pull: "git-pull-request",
  workflow: "workflow",
  briefcase: "briefcase",
  circle: "circle",
  issue: "circle-dot",
  settings: "settings",
  customize: "sliders-horizontal",
  moon: "moon",
  sun: "sun",
  plus: "plus",
  close: "x",
  check: "check",
  down: "chevron-down",
  right: "chevron-right",
  up: "chevron-up",
  left: "chevron-left",
  arrow: "arrow-right",
  out: "arrow-up-right",
  folder: "folder",
  file: "file-text",
  chat: "message-circle",
  book: "book-open",
  inbox: "inbox",
  context: "layers",
  artifacts: "panels-top-left",
  decisions: "square-check-big",
  image: "image",
  imageOff: "image-off",
  focus: "maximize",
  unfocus: "minimize",
  refresh: "refresh-cw",
  search: "search",
  play: "play",
  edit: "pencil",
  trash: "trash-2",
  upload: "upload",
  download: "download",
  link: "link",
  bot: "bot",
  clock: "clock",
  alert: "circle-alert",
  warning: "triangle-alert",
  question: "circle-question-mark",
  done: "circle-check",
  star: "star",
  heart: "heart",
  tag: "tag",
  users: "users",
  globe: "globe",
  terminal: "terminal",
  compass: "compass",
  palette: "palette",
  idea: "lightbulb",
  zap: "zap",
  camera: "camera",
  note: "notebook-pen",
  rocket: "rocket",
  more: "ellipsis",
  plan: "clipboard-list",
  page: "app-window",
  brain: "brain",
  route: "route",
  fleet: "network",
  activity: "activity",
  history: "history",
  branch: "git-branch",
  mark: "square-dashed-mouse-pointer",
};

const entry = require.resolve("lucide-react");
const folder = Path.join(entry.slice(0, entry.lastIndexOf("/dist/")), "dist/esm/icons");
const lines = [];
for (const [name, source] of Object.entries(ICONS)) {
  const file = [".js", ".mjs"].map((ext) => Path.join(folder, source + ext)).find(FS.existsSync);
  const nodes = file && /__iconNode\s*=\s*(\[[\s\S]*?\]);\n/.exec(FS.readFileSync(file, "utf8"))?.[1];
  if (!nodes) throw new Error(`Lucide has no icon named ${source}`);
  // The list is a plain literal of tag names and attributes from a package this repo already runs.
  const markup = new Function(`return ${nodes}`)()
    .map(([tag, { key: _key, ...attributes }]) => {
      const pairs = Object.entries(attributes).map(([key, value]) => `${key}="${value}"`);
      return `<${tag} ${pairs.join(" ")}/>`;
    })
    .join("");
  lines.push(`  ${name}: '${markup}',`);
}

FS.mkdirSync(Path.join(root, "src/ui"), { recursive: true });
FS.writeFileSync(
  Path.join(root, "src/ui/icons.ts"),
  [
    "// Made by engine/make-icons.mjs from Lucide, https://lucide.dev, ISC license.",
    "// Copied in so that an icon renamed upstream cannot break a build.",
    "export const ICONS = {",
    ...lines,
    "} as const;",
    "",
    "export type IconName = keyof typeof ICONS;",
    "",
  ].join("\n"),
);
console.log(`Wrote ${lines.length} icons`);
