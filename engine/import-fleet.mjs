// Copies a release of Fleet into src/features/fleet/board and fits it to Foyer.
// Run by hand for a new Fleet release: node engine/import-fleet.mjs <folder of that release>
// Every edit below must match its text exactly once, so a release that moved something stops the import.
import * as FS from "node:fs";
import * as Path from "node:path";
import { fileURLToPath } from "node:url";

import { themed } from "../src/features/fleet/tint.ts";

const root = Path.resolve(Path.dirname(fileURLToPath(import.meta.url)), "..");
const target = Path.join(root, "src/features/fleet/board");
const source = process.argv[2];
if (!source || !FS.existsSync(Path.join(source, "fleet.js"))) {
  console.error("node engine/import-fleet.mjs <folder of a Fleet release>");
  process.exit(2);
}

const MODULES = [
  "canvas",
  "drawing",
  "fleet",
  "freehand",
  "graph",
  "ink",
  "inkstore",
  "lod",
  "panels",
  "resources",
  "rough",
  "screens",
  "shell",
  "usage",
  "worktree",
];

/** What changes in each file. `until` removes everything from `find` up to that text, and keeps the text. */
const EDITS = {
  "fleet.js": [
    // The same icons as the rest of the app.
    { find: 'const svg = (name) =>\n', put: 'const svg = (name) =>\n  cardIcon(name) ??\n' },
    { find: 'import { worktrees } from "./worktree.js";\n', put: 'import { worktrees } from "./worktree.js";\nimport { cardIcon } from "../icons";\nimport { quickView } from "../quick-view";\n' },
    // Foyer rebuilds itself, so Fleet's own updater, which pipes a script from the web into a shell, is left out.
    { find: 'import { latest, newer, runUpdate } from "./update.js";\n', put: "" },
    { find: '      <button class="update" data-action="update" hidden><i></i><span></span></button>\n', put: "" },
    { find: "  // Updates: when a newer Fleet release is out", until: "  // This Mac is the machine that shares", put: "" },
    { find: "  async function startUpdate() {", until: "  // Project explorer: every place a project lives", put: "" },
    { find: "    void checkUpdate();\n", put: "" },
    { find: "    update: () => startUpdate(),\n", put: "" },
    // Foyer's sidebar opens it, so it adds no button of its own.
    {
      find: '  if (document.querySelector("dialog[data-fleet-graph]")) return;\n',
      until: '  const dialog = document.createElement("dialog");',
      put: '  document.querySelectorAll("dialog#t3-fleet").forEach((d) => d.remove());\n',
    },
    { find: "  trigger.onclick = () => {\n", put: "  function open() {\n" },
    { find: "    tick = setInterval(queue, 5000);\n    render();\n  };\n", put: "    tick = setInterval(queue, 5000);\n    render();\n  }\n" },
    {
      find: '  window.addEventListener("resize", () => {\n    if (dialog.open && auto) fit();\n  });\n}',
      put: '  window.addEventListener("resize", () => {\n    if (dialog.open && auto) fit();\n  });\n  return { open, close: leaveCanvas, isOpen: () => dialog.open };\n}',
    },
    { find: 'from "./theme.js"', put: 'from "../look"' },
    // The parts that Foyer can switch off.
    { find: "  function watchGit(nodes, online) {\n", put: "  function watchGit(nodes, online) {\n    if (!api.git) return;\n" },
    { find: "      if (!online.has(p.env)) continue;\n", put: "      if (!api.git || !online.has(p.env)) continue;\n" },
    { find: "    ink: () => {\n", put: "    ink: () => {\n      if (!api.canDraw) return;\n" },
    // Foyer has its own motion for the quick view and for coming and going.
    {
      find: "  // Quick view: T3's own thread view in a window over the canvas",
      until: "  // Shelf: open threads that aren't on the canvas.",
      put: `  let peek = null;
  const appRoot = () => document.getElementById("root");
  const {
    openPeek,
    openFull,
    closePeek,
    endPeek,
    reduced,
    leave: leaveCanvas,
    arrive: arriveOnCanvas,
  } = quickView({
    dialog,
    router,
    set: (next) => (peek = next),
    get: () => peek,
    boxOf: (id) =>
      elements.get(id)?.getBoundingClientRect() ||
      screenRect(cardIndex.get(id)),
    markRead: (n) => n.ref && markRead(n),
    closeAll: () => {
      closeMenu();
      closePanel();
    },
    notify: (text) => notify(text),
    hasChats: () => chatCount > 0,
    syncChats: () => syncChatLayer(),
    focus: () => focusCanvas(),
    redraw: () => queue(),
  });

`,
    },
    { find: "    back: () => dialog.close(),\n", put: "    back: () => leaveCanvas(),\n" },
    { find: "      if(ink.clearSelection())return;\n      dialog.close();\n", put: "      if(ink.clearSelection())return;\n      leaveCanvas();\n" },
    { find: "    void ink.open();\n", put: "    arriveOnCanvas();\n    void ink.open();\n    $('[data-action=\"ink\"]').hidden = !api.canDraw;\n    setProviderIcons(api.providerIcons);\n" },
    { find: "  setProviderIcons(api.providerIcons);\n", put: "", nth: "first" },
  ],
  "drawing.js": [
    { find: 'const icon = (body, attrs = "") =>\n', put: 'const icon = (body, attrs = "") =>\n  toolIcon(body, attrs) ??\n' },
    { find: 'const ICONS = {\n', put: 'import { toolIcon } from "../icons";\n\nconst ICONS = {\n' },
  ],
  "lod.js": [
    { find: 'import { toLight } from "./theme.js";', put: 'import { paint } from "../look";' },
    {
      find: 'const fg = (c) => (light ? toLight(c, "fg") : c),\n  bg = (c) => (light ? toLight(c, "bg") : c);',
      put: 'const fg = (c) => paint(c, "fg"),\n  bg = (c) => paint(c, "bg");',
    },
    { find: "let light = false;\nexport function setLight(on) {\n  light = !!on;\n}", put: "export function setLight() {}" },
    // T3 writes "needs you" in its warning colour. Fleet's blue for it stands for something calmer in a theme.
    { find: '      ? "#8fb8ff"\n', put: '      ? "#f2c274"\n' },
    { find: '      ? "#8fb8ffa0"\n', put: '      ? "#f2c274a0"\n' },
    { find: 'bg(asks(look.state) ? "#1f2736" : "#212221")', put: 'bg(asks(look.state) ? "#29251e" : "#212221")' },
    { find: 'look.state === "Failed" ? "#ff8284" : "#6fd39c";', put: 'fg(look.state === "Failed" ? "#ff8284" : "#6fd39c");' },
    { find: 'look.state === "Failed" ? "#2a0f10" : "#0f1a14";', put: 'fg(look.state === "Failed" ? "#2a0f10" : "#0f1a14");' },
  ],
  "ink.js": [
    { find: 'import { getStroke } from "./freehand.js";', put: 'import { paint } from "../look";\nimport { getStroke } from "./freehand.js";' },
    { find: "c.fillStyle = light ? PAPER.light : PAPER.dark;", put: 'c.fillStyle = paint("#242524");' },
    { find: 'const PAPER = { light: "#ffffff", dark: "#1b1c1b" };\n', put: "" },
  ],
  "shell.js": [
    // A terminal uses T3's own colours until someone picks light or dark for it.
    { find: "theme: shellThemes[theme],", put: "theme: api.terminalTheme(view, theme) ?? shellThemes[theme]," },
    { find: "term?.setTheme?.(shellThemes[name]);", put: "term?.setTheme?.(api.terminalTheme(view, name) ?? shellThemes[name]);" },
  ],
  "screens.js": [
    { find: "              h.online &&\n", put: "              api.devices &&\n              h.online &&\n" },
    { find: "const { fleetStream } = await api.loadDevice();", put: "const { fleetStream, resolve } = await api.loadDevice();" },
    { find: "        serveSimOnly,\n        viewId:", put: "        serveSimOnly: !!serveSimOnly,\n        resolve,\n        viewId:" },
  ],
  "usage.js": [
    { find: 'if (mode !== "activity") {', put: 'if (mode !== "activity" || !aggregateUsage) {' },
    { find: 'f === "codex" ? "#eceeea" : brand', put: 'f === "codex" ? "var(--fleet-fg)" : brand' },
  ],
  "fleet.css": [
    { find: 'url("/fonts/shantell-sans.woff2")', put: 'url("./fonts/shantell-sans.woff2")' },
    { find: ".t3-fleet-item {\n", until: "#t3-fleet {\n  --bg:", put: "#t3-fleet svg:not(.wires) {\n  width: 16px;\n  height: 16px;\n  flex: none;\n}\n\n" },
    // The light frame of a terminal is in ../terminal.css, because the rules here are written for a dark one.
    { find: "#t3-fleet .tile.shell.light {\n", until: "/* Hover preview of a shelf thread */", put: "" },
    // The Live dot and the "running" icon show a status, so they keep the status colour.
    { find: "#t3-fleet .scope i {\n  background: var(--hot);", put: "#t3-fleet .scope i {\n  background: #ff9974;" },
    { find: "#t3-fleet .summary svg,\n#t3-fleet em {\n  color: var(--hot);", put: "#t3-fleet .summary svg,\n#t3-fleet em {\n  color: #ff9974;" },
    // This rule places the message at the top of the canvas, and it also squashed the bell on each card.
    { find: "#t3-fleet .notice {\n  right: 50%;", put: "#t3-fleet > .notice {\n  right: 50%;" },
    { find: "#t3-fleet header .update {", until: "#t3-fleet header button,\n", put: "" },
    {
      find: '    13px/1.35 -apple-system,\n    BlinkMacSystemFont,\n    "Inter",\n    sans-serif;',
      put: "    13px/1.35 var(--font-sans, system-ui),\n    sans-serif;",
    },
  ],
};

function edit(name, text) {
  for (const { find, until, put, nth } of EDITS[name] ?? []) {
    const start = text.indexOf(find);
    const again = text.indexOf(find, start + 1);
    if (start < 0 || (again >= 0 && nth !== "first")) {
      throw new Error(`${name}: ${start < 0 ? "missing" : "more than one"} ${JSON.stringify(find.slice(0, 90))}`);
    }
    const end = until === undefined ? start + find.length : text.indexOf(until, start);
    if (end < 0) throw new Error(`${name}: missing ${JSON.stringify(until.slice(0, 90))}`);
    text = text.slice(0, start) + put + text.slice(end);
  }
  return text;
}

/** Gives "needs you" the amber of a waiting thread, which is how T3 shows it. */
const askInAmber = (css) =>
  css.replace(/([^{}]*)\{([^{}]*)\}/g, (whole, selector, body) =>
    /data-state="(?:Input|Approval)"|\.summary button(?:\s*\{|:hover|\[|\s*$)/.test(selector)
      ? `${selector}{${body.replaceAll("#8fb8ff", "#f2c274")}}`
      : whole,
  );

/** Moves each colour onto the active theme. Declarations may span lines, and selectors have no colours. */
const themeStyles = (css) =>
  css.replace(/([\w-]+)(\s*:\s*)([^;{}]+)(;|(?=\s*\}))/g, (whole, property, colon, value, end) =>
    property === "color-scheme"
      ? whole
      : `${property}${colon}${themed(property, value).replace("ui-monospace", "var(--font-mono, ui-monospace)")}${end}`,
  );

FS.rmSync(target, { recursive: true, force: true });
FS.mkdirSync(Path.join(target, "fonts"), { recursive: true });
for (const name of MODULES) {
  const file = `${name}.js`;
  const code = edit(file, FS.readFileSync(Path.join(source, file), "utf8"));
  for (const [, other] of code.matchAll(/from "\.\/([\w-]+)\.js"/g)) {
    if (!MODULES.includes(other)) throw new Error(`${file} needs ${other}.js, which is not imported`);
  }
  FS.writeFileSync(Path.join(target, file), code);
}
const styles = themeStyles(askInAmber(edit("fleet.css", FS.readFileSync(Path.join(source, "fleet.css"), "utf8"))));
// Light and dark come from the theme's own colours now, so both need the browser's matching controls.
FS.writeFileSync(
  Path.join(target, "fleet.css"),
  styles.replace("  color-scheme: dark;\n", "").replace("}\n#t3-fleet::before", '}\n#t3-fleet[data-theme="dark"] {\n  color-scheme: dark;\n}\n#t3-fleet[data-theme="light"] {\n  color-scheme: light;\n}\n#t3-fleet::before'),
);
FS.writeFileSync(
  Path.join(target, "fleet.d.ts"),
  'import type { FleetApi, FleetBoard } from "../api";\n\nexport function install(api: FleetApi): FleetBoard;\n',
);
FS.copyFileSync(Path.join(source, "fonts/shantell-sans.woff2"), Path.join(target, "fonts/shantell-sans.woff2"));
FS.copyFileSync(Path.join(source, "fonts/Shantell-Sans-OFL.txt"), Path.join(target, "fonts/OFL.txt"));
FS.copyFileSync(Path.join(source, "LICENSE"), Path.join(target, "LICENSE"));
const version = /^version=\$\{FLEET_VERSION:-(v[\w.-]+)\}$/m.exec(FS.readFileSync(Path.join(source, "install.sh"), "utf8"))?.[1];
console.log(`Imported Fleet ${version ?? "of an unknown version"} into ${Path.relative(root, target)}`);
