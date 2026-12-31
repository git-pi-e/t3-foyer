// Copies the icons Foyer uses out of Phosphor, into src/ui/icons.ts and src/kernel/glyphs.ts.
// Run by hand after changing engine/icon-map.mjs: node engine/make-icons.mjs
// It downloads the package into a temporary folder and runs nothing from it.
import * as CP from "node:child_process";
import * as FS from "node:fs";
import * as OS from "node:os";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { CANVAS, FOYER, LUCIDE, SOLID } from "./icon-map.mjs";

const PACKAGE = "@iconify-json/ph@1.2.2";
const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "..");
const folder = FS.mkdtempSync(Path.join(OS.tmpdir(), "foyer-icons-"));
const run = (command, args) => CP.execFileSync(command, args, { cwd: folder, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
let pack;
try {
  const archive = run("npm", ["pack", "--silent", PACKAGE]).trim().split("\n").at(-1);
  run("tar", ["-xzf", archive]);
  pack = JSON.parse(FS.readFileSync(Path.join(folder, "package/icons.json"), "utf8"));
} finally {
  FS.rmSync(folder, { recursive: true, force: true });
}

const TURNS = { flip: "translate(256 0) scale(-1 1)", 90: "rotate(90 128 128)", 180: "rotate(180 128 128)", 270: "rotate(270 128 128)" };

function markup(wanted, ending = "") {
  const [name, turn] = wanted.split("|");
  const id = name + ending;
  const body = pack.icons[id]?.body ?? pack.icons[pack.aliases?.[id]?.parent]?.body;
  if (!body) throw new Error(`Phosphor has no icon named ${id}`);
  if (/[^\w\s"'=<>/.,:#()-]/.test(body) || /script|href|on\w+=/i.test(body)) throw new Error(`${id} holds more than a drawing`);
  return turn ? `<g transform="${TURNS[turn]}">${body}</g>` : body;
}

const table = (names, ending) =>
  Object.entries(names).map(([name, wanted]) => `  ${/^\w+$/.test(name) ? name : `"${name}"`}: '${markup(wanted, ending)}',`);
const HEAD = [
  "// Made by engine/make-icons.mjs from Phosphor, https://phosphoricons.com, MIT license.",
  "// Copied in so that nothing has to be downloaded for a build.",
];
const write = (file, lines) => FS.writeFileSync(Path.join(root, file), [...HEAD, ...lines, ""].join("\n"));

write("src/ui/icons.ts", [
  "export const ICONS = {",
  ...table(FOYER),
  "} as const;",
  "",
  "/** For the canvas only, so they are not among the icons a person can pick. */",
  "export const CANVAS_ICONS = {",
  ...table(CANVAS),
  "} as const;",
  "",
  "export type IconName = keyof typeof ICONS;",
]);
write("src/kernel/glyphs.ts", [
  "",
  "/** By the name of the Lucide icon that T3 asks for. */",
  "export const GLYPHS: Readonly<Record<string, string>> = {",
  ...table(LUCIDE),
  "};",
  "",
  "/** The same, drawn solid. */",
  "export const SOLID: Readonly<Record<string, string>> = {",
  ...table(Object.fromEntries(SOLID.map((name) => [name, LUCIDE[name]])), "-fill"),
  "};",
]);
console.log(`Wrote ${Object.keys(FOYER).length} icons for Foyer and ${Object.keys(LUCIDE).length} for T3`);
