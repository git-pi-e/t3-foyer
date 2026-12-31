// Which files an agent read or changed, and which Git commands it ran, worked out from its tool calls.
// Shell commands are read by a short list of rules, and shell.ts takes them apart first.
// A command that could mean two things gives nothing, because a wrong file is worse than a missing one.

import { readScript, type Chain, type Node, type Word } from "./shell.ts";

/**
 * `visit` is a folder the agent went to. Only the Files view shows it.
 * `changed` is a file that Git sees a change in, although no step named it.
 */
export type Act = "read" | "edit" | "create" | "write" | "delete" | "move" | "git" | "visit" | "changed";

/** A tool call that finished without an error. The host layer makes these from T3's own items. */
export interface ToolCall {
  readonly id: string;
  /** The turn it belongs to, or an empty string. */
  readonly run: string;
  readonly at: number;
  readonly command: string | null;
  /** Whether each command gets a shell of its own, or finds the one the last command left. Missing when that is not known. */
  readonly shell?: "fresh" | "kept" | undefined;
  readonly files: ReadonlyArray<{
    readonly operation: string;
    readonly path: string;
    readonly from?: string | undefined;
  }>;
}

export interface FileAct {
  readonly key: string;
  readonly run: string;
  readonly at: number;
  readonly act: Act;
  /**
   * Relative to the project, or a full path when it lies outside.
   * For Git it is the folder the command ran in, and empty means the project.
   * For a visit it is the folder with a slash at the end.
   */
  readonly path: string;
  /** The Git command without its arguments, because those can hold private text. For a changed file, its lines. */
  readonly label: string;
  /** Read from a shell command, so the agent never said it in as many words. */
  readonly guessed: boolean;
}

type Found = Pick<FileAct, "act" | "path" | "label" | "guessed">;

const MAX_COMMAND = 16_384;
const MAX_PATHS = 128;

const OPERATIONS: Readonly<Record<string, Act>> = {
  add: "create",
  create: "create",
  delete: "delete",
  remove: "delete",
  update: "edit",
  edit: "edit",
  modify: "edit",
  write: "write",
  move: "move",
  rename: "move",
  read: "read",
};

/** A path inside `root`, or null when it points anywhere else. */
export function within(root: string, path: string, folder = ""): string | null {
  const windows = isWindows(root);
  // macOS names its temporary folders with and without /private.
  const plain = (value: string) =>
    (windows ? value.replaceAll("\\", "/") : value).replace(/^\/private(?=\/(var|tmp|etc)\/)/, "");
  const base = plain(root).replace(/\/+$/, "");
  let rest = plain(path.trim());
  if (rest === "" || rest.startsWith("~") || rest.includes("\0")) return null;
  if (rest.startsWith("/") || /^[A-Za-z]:\//.test(rest)) {
    const same = windows
      ? `${rest}/`.toLowerCase().startsWith(`${base}/`.toLowerCase())
      : `${rest}/`.startsWith(`${base}/`);
    if (!same || base === "") return null;
    rest = rest.slice(base.length + 1);
  } else if (folder !== "") {
    rest = `${folder}/${rest}`;
  }
  const parts: string[] = [];
  for (const part of rest.split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  return parts.join("/");
}

/** A path the way FileAct holds it, or null when it names no certain place. */
export function placeIn(root: string, path: string, folder = ""): string | null {
  const wanted = path.trim();
  if (wanted === "" || wanted.startsWith("~") || wanted.includes("\0")) return null;
  const full = isAbsolute(wanted) ? wanted : isAbsolute(folder) ? `${folder}/${wanted}` : null;
  const inside = full === null ? within(root, wanted, folder) : within(root, full);
  if (inside !== null) return inside;
  const slashed = (full ?? `${root}/${folder}/${wanted}`).replaceAll(isWindows(root) ? "\\" : "/", "/");
  const parts: string[] = [];
  for (const part of slashed.replace(/^\/private(?=\/(var|tmp|etc)\/)/, "").split("/")) {
    if (part === "" || part === ".") continue;
    if (part !== "..") parts.push(part);
    else if (parts.pop() === undefined) return null;
  }
  const drive = /^[A-Za-z]:$/.test(parts[0] ?? "");
  return parts.length > (drive ? 1 : 0) ? `${drive ? "" : "/"}${parts.join("/")}` : null;
}

export const isAbsolute = (path: string) => /^(?:\/|[A-Za-z]:[\\/])/.test(path);
const isWindows = (root: string) => /^[A-Za-z]:[\\/]/.test(root);

const GIT_WITH_VALUE = new Set(["-c", "--config-env", "--namespace", "--exec-path"]);
const GIT_FLAGS = new Set(
  "-p --paginate -P --no-pager --no-optional-locks --no-replace-objects --literal-pathspecs --glob-pathspecs --noglob-pathspecs --icase-pathspecs".split(
    " ",
  ),
);
const GIT_COMMANDS = new Set(
  "add am annotate apply archive bisect blame branch bundle cat-file check-ignore checkout cherry cherry-pick clean clone commit commit-tree config count-objects describe diff diff-tree difftool fetch for-each-ref format-patch fsck gc grep hash-object help init lfs log ls-files ls-remote ls-tree maintenance merge merge-base merge-tree mergetool mv name-rev notes prune pull push range-diff read-tree rebase reflog remote repack replace rerere reset restore rev-list rev-parse revert rm shortlog show show-branch show-ref sparse-checkout stage stash status submodule switch symbolic-ref tag update-index update-ref verify-commit verify-tag whatchanged worktree write-tree".split(
    " ",
  ),
);

function gitFound(args: ReadonlyArray<string>, root: string, from = ""): ReadonlyArray<Found> {
  let folder = from;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "-C" || (arg.startsWith("-C") && arg.length > 2)) {
      const next = placeIn(root, arg === "-C" ? (args[(index += 1)] ?? "") : arg.slice(2), folder);
      if (next === null) return [];
      folder = next;
    } else if (GIT_WITH_VALUE.has(arg)) {
      index += 1;
    } else if (GIT_FLAGS.has(arg) || /^(-c.+|--(config-env|namespace|exec-path)=.*)$/.test(arg)) {
      continue;
    } else {
      return GIT_COMMANDS.has(arg)
        ? [{ act: "git", path: folder, label: `git ${arg}`, guessed: false }]
        : [];
    }
  }
  return [];
}

/** The arguments that are files, or null when a flag outside `flags` could change their meaning. */
function filesAfter(args: ReadonlyArray<string>, flags: string): ReadonlyArray<string> | null {
  const known = flags.split(" ");
  const files: string[] = [];
  for (const arg of args) {
    if (known.includes(arg)) continue;
    if (arg.startsWith("-")) return null;
    files.push(arg);
  }
  return files;
}

type Step = readonly [Act, string];
const each = (act: Act, files: ReadonlyArray<string> | null): ReadonlyArray<Step> =>
  (files ?? []).map((file) => [act, file] as const);

/** Where a moved or copied file ends up, or null when the target may be a folder that already exists. */
function targetOf(from: string, to: string): string | null {
  const name = from.split(/[\\/]/).filter(Boolean).at(-1) ?? "";
  if (/[\\/]$/.test(to)) return `${to}${name}`;
  const last = to.split(/[\\/]/).at(-1) ?? "";
  // `mv a.ts lib` can rename the file to lib or put it in there, and only a name like b.ts settles it.
  return /[^.]\.\w+$/.test(last) || !name.includes(".") ? to : null;
}

/** The files a search looks in. Folders and patterns are left out, so only names with an ending count. */
function searchedFiles(args: ReadonlyArray<string>): ReadonlyArray<string> {
  const rest: string[] = [];
  let given = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--") {
      rest.push(...args.slice(index + 1));
      break;
    }
    if (!arg.startsWith("-") || arg === "-") {
      rest.push(arg);
    } else if (/^-\w*[ef]$/.test(arg) || arg === "--regexp" || arg === "--file") {
      given = true;
      index += 1;
    } else if (/^-\w*[ABCmgtTdjM]$/.test(arg) || /^--(?:i?glob|type|type-not|max-count|context|after-context|before-context|max-depth|sort)$/.test(arg)) {
      index += 1;
    }
  }
  return (given ? rest : rest.slice(1)).filter((file) => /[^./]\.[\w-]+$/.test(file));
}

/** The files `jq` reads, or null when a flag could change their meaning. */
function queriedFiles(args: ReadonlyArray<string>): ReadonlyArray<string> | null {
  const rest: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]!;
    if (arg === "--arg" || arg === "--argjson") index += 2;
    else if (arg === "--indent") index += 1;
    else if (/^-[rcsenSMCja]+$/.test(arg) || /^--(?:raw-output|compact-output|slurp|exit-status|sort-keys|tab)$/.test(arg)) continue;
    else if (arg.startsWith("-")) return null;
    else rest.push(arg);
  }
  return rest.slice(1);
}

function shellSteps(program: string, args: ReadonlyArray<string>, windows: boolean): ReadonlyArray<Step> {
  const read = () => each("read", filesAfter(args, "-- -n -l -w -c -b -A -e -ba -N -R -Path -LiteralPath"));
  switch (program) {
    case "cat":
    case "bat":
    case "less":
    case "more":
    case "nl":
    case "wc":
    case "Get-Content":
      return read();
    case "type":
      // Everywhere but on Windows, this says what a command is.
      return windows ? read() : [];
    case "head":
    case "tail": {
      const counted = /^-[nc]$/.test(args[0] ?? "") ? 2 : /^(?:-(?:[nc])?[+-]?|\+)\d+$/.test(args[0] ?? "") ? 1 : 0;
      if (counted === 2 && !/^[+-]?\d+$/.test(args[1] ?? "")) return [];
      return each("read", filesAfter(args.slice(counted), "-- -q -v"));
    }
    case "sed": {
      if (args[0] === "-n") return /p\}?$/.test(args[1] ?? "") && !/w\s*\S+/.test(args[1]!) ? each("read", filesAfter(args.slice(2), "--")) : [];
      // The sed of macOS takes an ending for the backup, which is empty when none is wanted.
      const from = args[0] !== "-i" ? 0 : args[1] === "" ? 2 : 1;
      return from > 0 && !args[from]?.startsWith("-") ? each("edit", filesAfter(args.slice(from + 1), "--")) : [];
    }
    case "perl":
      return /^-\w*i$/.test(args[0] ?? "") && args[1] === "-e"
        ? each("edit", filesAfter(args.slice(3), "--"))
        : /^-\w*pi\w*e$|^-\w*i\w*pe$/.test(args[0] ?? "")
          ? each("edit", filesAfter(args.slice(2), "--"))
          : [];
    case "grep":
    case "egrep":
    case "fgrep":
    case "rg":
      return each("read", searchedFiles(args));
    case "jq":
      return each("read", queriedFiles(args));
    case "tee":
      return each("write", filesAfter(args, "-- -a"));
    case "touch":
      return each("write", filesAfter(args, "--"));
    case "mkdir":
      return each("create", filesAfter(args, "-- -p"));
    case "rm":
    case "Remove-Item":
    case "del":
      return each("delete", filesAfter(args, "-- -f -r -rf -fr -Path -LiteralPath"));
    case "mv":
    case "Move-Item":
    case "cp":
    case "Copy-Item": {
      const files = filesAfter(args, "-- -f -n -p -a -r -R -Path -LiteralPath -Destination");
      if (files?.length !== 2) return [];
      const [from, to] = files as [string, string];
      const moved = program === "mv" || program === "Move-Item";
      const end = targetOf(from, to);
      return [
        [moved ? "delete" : "read", from] as const,
        ...(end === null ? [] : [[moved ? "move" : "write", end] as const]),
      ];
    }
    default:
      return [];
  }
}

/** Marks a word that only the shell could have filled in. No path can hold it, so such a file is left out. */
const UNKNOWN = "\0";
const MOST_NESTED = 4;

/** Where a script stands while it is read. */
interface Stand {
  /** The folder, as FileAct writes one, or null once that cannot be told. */
  folder: string | null;
  vars: Map<string, string>;
}

/** Reads one script. A question it cannot answer costs the one command, and never makes up a file. */
class ScriptReader {
  readonly found: Found[] = [];
  readonly root: string;
  readonly windows: boolean;
  readonly home: string | null;

  constructor(root: string) {
    this.root = root;
    this.windows = isWindows(root);
    this.home = /^\/(?:Users|home)\/[^/]+/.exec(root)?.[0] ?? null;
  }

  stand(folder: string | null): Stand {
    return { folder, vars: new Map(this.home === null ? [] : [["HOME", this.home]]) };
  }

  private textOf({ pieces, fixed }: Word, { folder, vars }: Stand): string {
    let text = "";
    for (const piece of pieces) {
      if (typeof piece === "string") {
        text += piece;
        continue;
      }
      const value =
        piece.name === "PWD" && folder !== null ? (isAbsolute(folder) ? folder : `${this.root}/${folder}`) : vars.get(piece.name);
      // Without quotes, the shell would split the value or match it against files.
      text += value === undefined || (!piece.quoted && /[\s*?[]/.test(value)) ? UNKNOWN : value;
    }
    if (this.home !== null && (text === "~" || text.startsWith("~/"))) text = `${this.home}${text.slice(1)}`;
    return fixed ? text : `${text}${UNKNOWN}`;
  }

  private file(act: Act, path: string, { folder }: Stand) {
    if (/^\/dev\//.test(path) || (folder === null && !isAbsolute(path))) return;
    const place = placeIn(this.root, path, folder ?? "");
    if (place) this.found.push({ act, path: place, label: "", guessed: true });
  }

  private visit(folder: string) {
    if (folder !== "") this.found.push({ act: "visit", path: `${folder}/`, label: "", guessed: false });
  }

  script(text: string, stand: Stand, depth = 0): boolean {
    const chains = text.length > MAX_COMMAND || depth > MOST_NESTED ? null : readScript(text, this.windows);
    if (chains === null) return false;
    this.chains(chains, stand, depth);
    return true;
  }

  private chains(chains: ReadonlyArray<Chain>, stand: Stand, depth: number) {
    for (const { links, background } of chains) {
      // Nobody can say how far a command in the background got.
      if (background) continue;
      const either = links.findIndex(({ sign }) => sign === "||");
      if (either < 0) {
        for (const { node } of links) this.node(node, stand, depth);
        continue;
      }
      // `cd web || exit 1` can only have worked, or nothing after it would have run.
      if (either === links.length - 1 && leaves(links[either]!.node)) {
        for (const { node } of links.slice(0, either)) this.node(node, stand, depth);
        continue;
      }
      // Otherwise the first command may have failed. It did run, which is all that counts for Git.
      const before = this.found.length;
      this.node(links[0]!.node, { folder: stand.folder, vars: new Map(stand.vars) }, depth);
      this.found.push(...this.found.splice(before).filter(({ act }) => act === "git"));
      if (links.some(({ node }) => moves(node))) stand.folder = null;
      stand.vars = this.stand(null).vars;
    }
  }

  private node(node: Node, stand: Stand, depth: number) {
    const own = (): Stand => ({ folder: stand.folder, vars: new Map(stand.vars) });
    if (node.kind === "command") this.command(node, stand, depth);
    else if (node.kind === "pipe") for (const part of node.parts) this.node(part, own(), depth);
    else if (node.kind === "group") this.chains(node.body, node.apart ? own() : stand, depth);
    else {
      for (const word of node.writes) this.file("write", this.textOf(word, stand), stand);
      if (node.moves) stand.folder = null;
      stand.vars = this.stand(null).vars;
    }
  }

  private command({ words, writes, reads }: Extract<Node, { kind: "command" }>, stand: Stand, depth: number) {
    let texts = words.map((word) => this.textOf(word, stand));
    const set = texts.findIndex((text) => !/^[A-Za-z_]\w*=/.test(text));
    if (set !== 0) {
      const assigned = set < 0 ? texts : texts.slice(0, set);
      texts = set < 0 ? [] : texts.slice(set);
      // Before a command, a variable is only there for that command.
      if (texts.length === 0) for (const text of assigned) this.assign(text, stand);
    }
    if (texts[0] === "export") for (const text of texts.slice(1)) if (text.includes("=")) this.assign(text, stand);
    for (const word of reads) this.file("read", this.textOf(word, stand), stand);
    texts = unwrapped(texts);
    const [name = "", ...args] = texts;
    const program = name.replace(/^\/(?:usr\/|opt\/|bin\/)(?:.*\/)?/, "");
    if (SHELLS.test(name)) {
      const flag = args.findIndex((arg) => /^-\w*c$/.test(arg));
      const script = flag < 0 ? undefined : args[flag + 1];
      if (script !== undefined && !script.includes(UNKNOWN)) this.script(script, this.stand(stand.folder), depth + 1);
    } else if (program === "git") {
      this.git(args, stand);
    } else if (MOVES_FOLDER.test(program)) {
      this.move(program, args, stand);
    } else {
      for (const [act, path] of shellSteps(program, args, this.windows)) this.file(act, path, stand);
    }
    for (const word of writes) this.file("write", this.textOf(word, stand), stand);
  }

  private assign(text: string, stand: Stand) {
    const at = text.indexOf("=");
    if (text.includes(UNKNOWN)) stand.vars.delete(text.slice(0, at));
    else stand.vars.set(text.slice(0, at), text.slice(at + 1));
  }

  private move(program: string, args: ReadonlyArray<string>, stand: Stand) {
    const targets = args.filter((arg) => !/^-[LP-]$/.test(arg));
    const target = targets.length === 0 ? (this.home ?? UNKNOWN) : targets[0]!;
    const known = program === "cd" && targets.length < 2 && !target.startsWith("-") && (stand.folder !== null || isAbsolute(target));
    stand.folder = known ? placeIn(this.root, target, stand.folder ?? "") : null;
    if (stand.folder !== null) this.visit(stand.folder);
  }

  private git(args: ReadonlyArray<string>, { folder }: Stand) {
    const placed = args[0] === "-C" && isAbsolute(args[1] ?? "");
    for (const found of gitFound(args, this.root, folder ?? "")) {
      if (folder === null && !placed) this.found.push({ ...found, path: "", guessed: true });
      else {
        if (found.path !== (folder ?? "")) this.visit(found.path);
        this.found.push(found);
      }
    }
  }
}

const SHELLS = /^(?:.*\/)?(?:sh|bash|zsh|dash|ksh)$/;
const MOVES_FOLDER = /^(?:cd|chdir|sl|Set-Location|pushd|popd|source|eval|\.)$/i;
const LEAVES = /^(?:exit|return|break|continue)$/;

const firstWord = (node: Node): string => {
  const piece = node.kind === "command" ? node.words[0]?.pieces[0] : undefined;
  return typeof piece === "string" ? piece : "";
};

/** Whether nothing after `node` runs. */
function leaves(node: Node): boolean {
  if (node.kind === "group") return !node.apart && node.body.at(-1) !== undefined && leaves(node.body.at(-1)!.links.at(-1)!.node);
  return LEAVES.test(firstWord(node));
}

/** Whether `node` could leave the shell in another folder. */
function moves(node: Node): boolean {
  if (node.kind === "group") return !node.apart && node.body.some(({ links }) => links.some((link) => moves(link.node)));
  return node.kind === "maybe" ? node.moves : MOVES_FOLDER.test(firstWord(node));
}

/** The command that a command such as `timeout` or `env` starts. */
function unwrapped(texts: ReadonlyArray<string>): string[] {
  let rest = [...texts];
  for (;;) {
    const [name = "", next = ""] = rest;
    if (/^(?:command|exec|nohup|sudo|builtin)$/.test(name) && !next.startsWith("-")) rest = rest.slice(1);
    else if (name === "timeout" && /^\d/.test(next)) rest = rest.slice(2);
    else if (name === "direnv" && next === "exec") rest = rest.slice(3);
    else if (name === "env" && next !== "" && !next.startsWith("-")) {
      const from = rest.findIndex((text, index) => index > 0 && !/^[A-Za-z_]\w*=/.test(text));
      rest = from < 0 ? [] : rest.slice(from);
    } else return rest;
  }
}

function commandFound(command: string, root: string, from: Where): { readonly found: ReadonlyArray<Found>; readonly to: Where } {
  const reader = new ScriptReader(root);
  const stand = reader.stand(from);
  const read = reader.script(command, stand);
  return { found: reader.found, to: read ? stand.folder : roughlyAfter(command, root, from) };
}

function filesFound(files: ToolCall["files"], root: string): ReadonlyArray<Found> {
  return files.flatMap(({ operation, path: raw, from }) => {
    const path = placeIn(root, raw);
    const old = from === undefined ? null : placeIn(root, from);
    const act = old !== null && old !== path ? "move" : (OPERATIONS[operation.toLowerCase()] ?? "write");
    const found: Found[] = [];
    if (old !== null && old !== path && old !== "") {
      found.push({ act: "delete", path: old, label: "", guessed: false });
    }
    if (path) found.push({ act, path, label: "", guessed: false });
    return found;
  });
}

/** A folder the way FileAct writes one, or null when nobody can say where the shell is. */
type Where = string | null;

interface Work {
  readonly root: string;
  readonly from: Where;
  /** Where the shell is afterwards. */
  readonly to: Where;
  readonly steps: ReadonlyArray<FileAct>;
}
/** One entry for each place a shell could have started in, which is hardly ever more than two. */
const known = new WeakMap<ToolCall, Work[]>();

/** What one tool call did, seen from `root`. Each call is worked out once and then remembered. */
function workOf(call: ToolCall, root: string, from: Where): Work {
  const before = known.get(call)?.filter((work) => work.root === root) ?? [];
  const last = before.find((work) => work.from === from);
  if (last) return last;
  const { found, to } =
    root === ""
      ? { found: [], to: from }
      : call.command === null
        ? { found: filesFound(call.files, root), to: from }
        : commandFound(call.command, root, from);
  const steps = found
    .slice(0, MAX_PATHS)
    .map((entry, index) => ({ ...entry, key: `${call.id}:${index}`, run: call.run, at: call.at }));
  const work = { root, from, to, steps };
  known.set(call, [...before, work]);
  return work;
}

const isVisit = ({ act }: FileAct) => act === "visit";

/** The files and Git commands of one tool call, for a shell that starts in `from`. */
export const actsOf = (call: ToolCall, root: string, from: Where = ""): ReadonlyArray<FileAct> =>
  workOf(call, root, from).steps.filter((step) => !isVisit(step));

const MOVES = /(?:^|[\s;&|('"])(?:cd|pushd|popd|Set-Location)(?:\s+("[^"]*"|'[^']*'|[^\s;&|)'"]+)|(?=$|[\s;&|)'"]))/g;

/** Where the shell is after a command that could not be read. Only the project itself is certain enough. */
function roughlyAfter(command: string, root: string, from: Where): Where {
  let to = from;
  for (const [, target = ""] of command.matchAll(MOVES)) {
    const folder = target.replace(/^["']|["']$/g, "");
    to = isAbsolute(folder) && within(root, folder) === "" ? "" : null;
  }
  return to;
}

/**
 * Codex names the folder for each command, and T3 does not pass it on.
 * The files it edited come with their full paths, so they show which folder a short path belongs to.
 */
class Folders {
  /** For each name in a full path, the folders it was seen in. */
  private readonly homes = new Map<string, Set<string>>();
  private readonly places = new Set<string>();
  private readonly top: ReadonlySet<string> | null;

  constructor(top: ReadonlySet<string> | null) {
    this.top = top;
  }

  learn(path: string) {
    const parts = path.split("/");
    parts.forEach((name, index) => {
      const folder = parts.slice(0, index).join("/");
      this.places.add(folder === "" ? name : `${folder}/${name}`);
      const homes = this.homes.get(name);
      if (homes) homes.add(folder);
      else this.homes.set(name, new Set([folder]));
    });
  }

  /** The folder that every one of these short paths fits in, or null when there is none or more than one. */
  of(paths: ReadonlyArray<string>): Where {
    let found: Where = null;
    for (const path of paths) {
      const folder = this.ofOne(path);
      if (folder === null || (found !== null && found !== folder)) return null;
      found = folder;
    }
    return found ?? "";
  }

  private ofOne(path: string): Where {
    const [first = ""] = path.split("/");
    const homes = [...(this.homes.get(first) ?? [])];
    if (homes.length === 0) return this.top === null || this.top.has(first) ? "" : null;
    // Of several, the one with the longest part of the path in it.
    for (let part = path; part !== ""; part = parentOf(part)) {
      const fitting = homes.filter((home) => this.places.has(home === "" ? part : `${home}/${part}`));
      if (fitting.length > 0) return fitting.length === 1 ? fitting[0]! : fitting.includes("") ? "" : null;
    }
    return null;
  }
}

export interface Reading {
  /** A helper of Claude starts each command where its parent was, so there every command stands for itself. */
  readonly helper?: boolean;
  /** The names right inside the project folder, once they are known. */
  readonly top?: ReadonlySet<string> | null;
}

/**
 * Everything a thread did, oldest first, with the folders its agent went to.
 * T3 does not say which folder a command ran in, and agents differ in what a `cd` means for the next one.
 * Where that is not known, only full paths are trusted until a command moves back to the project.
 */
export function allSteps(
  calls: ReadonlyArray<ToolCall>,
  root: string,
  { helper = false, top = null }: Reading = {},
): ReadonlyArray<FileAct> {
  let where: Where = "";
  const folders = new Folders(top);
  return calls.flatMap((call) => {
    if (call.shell === "fresh") {
      const { steps } = workOf(call, root, "");
      const short = steps.filter(({ act, path }) => act !== "git" && !isAbsolute(path)).map(({ path }) => path.replace(/\/$/, ""));
      const from = folders.of(short);
      return from === "" ? steps : workOf(call, root, from).steps;
    }
    if (helper && call.command !== null) return workOf(call, root, null).steps;
    const { to, steps } = workOf(call, root, where);
    if (call.command === null) {
      for (const { act, path } of steps) if (act !== "delete" && !isAbsolute(path)) folders.learn(path);
      return steps;
    }
    // Claude keeps a folder of the project. Once outside, it may go back to any folder it began in.
    where = to === "" || (call.shell === "kept" && to !== null && !isAbsolute(to)) ? to : null;
    return steps;
  });
}

/** The files and Git commands of a thread, oldest first. */
export const allActs = (calls: ReadonlyArray<ToolCall>, root: string, reading?: Reading): ReadonlyArray<FileAct> =>
  allSteps(calls, root, reading).filter((step) => !isVisit(step));

const idOf = ({ key }: FileAct) => key.slice(0, key.lastIndexOf(":"));

/**
 * What the agent is busy with right now, out of the steps that have started and not ended.
 * A command counts for the files it names. One that names none counts for the folder it works in.
 */
export function currentActs(
  calls: ReadonlyArray<ToolCall>,
  running: ReadonlyArray<ToolCall>,
  root: string,
  reading?: Reading,
): ReadonlyArray<FileAct> {
  if (running.length === 0) return [];
  const ids = new Set(running.map(({ id }) => id));
  const steps = allSteps([...calls, ...running], root, reading).filter((step) => ids.has(idOf(step)) && step.act !== "git");
  return running.flatMap(({ id }) => {
    const own = steps.filter((step) => idOf(step) === id);
    const files = own.filter((step) => !isVisit(step));
    return files.length > 0 ? files : own.slice(-1);
  });
}

const CHANGES: ReadonlySet<Act> = new Set<Act>(["edit", "create", "write", "delete", "move"]);

/** The changes Git sees that no step of the thread explains. A step that named the file says more. */
export function unexplained(acts: ReadonlyArray<FileAct>, changed: ReadonlyArray<FileAct>): ReadonlyArray<FileAct> {
  const named = new Set(acts.flatMap(({ act, path }) => (CHANGES.has(act) ? [path, ...foldersOf(path).map((folder) => `${folder}/`)] : [])));
  return changed.filter(({ path }) => !named.has(path));
}

/**
 * Where a file of a checkout lies below `folder`, or null when it lies elsewhere in it.
 * Git gives the real path of the checkout, so a folder opened through a link looks foreign, and then it is the top itself.
 * A folder with nothing but new files comes as one name with a slash at the end, and keeps it.
 */
export function ownChange(folder: string, checkout: string, name: string): string | null {
  const inside = within(checkout, folder) ?? "";
  return inside === "" ? name : below(inside, name);
}

/** The folders of the project that an agent went to or changed a file in, without what was only guessed. */
export const foldersInside = (steps: ReadonlyArray<FileAct>): ReadonlyArray<string> => [
  ...new Set(
    steps
      .filter(({ act, path, guessed }) => (act === "visit" || CHANGES.has(act)) && !guessed && !isAbsolute(path))
      .map(({ path }) => parentOf(path)),
  ),
];

/** How many commands may have changed files without saying which, such as a build or a checkout. */
export function unnamedCommands(calls: ReadonlyArray<ToolCall>, acts: ReadonlyArray<FileAct>): number {
  const named = new Set(acts.flatMap(({ act, key }) => (act === "git" ? [] : [key.slice(0, key.lastIndexOf(":"))])));
  // One part of a joined line can be named while another, such as a build, is not.
  return calls.filter(({ id, command }) => command !== null && (!named.has(id) || /&&|[;|\n]/.test(command))).length;
}

export interface Touch {
  /** The last thing that happened to the file. */
  readonly last: FileAct;
  readonly times: number;
}

/** Every file of the thread once, the one touched last first. */
export function touchedFiles(acts: ReadonlyArray<FileAct>): ReadonlyArray<Touch> {
  const files = new Map<string, Touch>();
  for (const last of acts) {
    if (last.act === "git") continue;
    const times = (files.get(last.path)?.times ?? 0) + 1;
    // Taking the file out first puts it back at the end, which is what keeps the order.
    files.delete(last.path);
    files.set(last.path, { last, times });
  }
  return [...files.values()].reverse();
}

export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
export const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The rest of a full path below `folder`, or null when it lies elsewhere. */
export const below = (folder: string, path: string) => (path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : null);

/** A folder as people write it. */
export const shortFolder = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");

/** The folders outside the project that an agent went to or changed a file in, in the order it first did. */
export const foldersOutside = (steps: ReadonlyArray<FileAct>): ReadonlyArray<string> => [
  ...new Set(
    steps
      // Reading a file somewhere is no work there, and a guess would open folders that nobody changed.
      .filter(({ act, path, guessed }) => act !== "git" && act !== "read" && !guessed && isAbsolute(path))
      .map(({ path }) => parentOf(path)),
  ),
];

/** The folders above a path, from the outermost in. The project itself is left out. */
export function foldersOf(path: string): ReadonlyArray<string> {
  const parts = path.split("/").slice(0, -1);
  return parts.map((_, index) => parts.slice(0, index + 1).join("/"));
}

/**
 * The acts nobody has seen yet, out of `seen`, the keys from the last look.
 * An act counts when it is from the past minute, so an old thread opens without a light show.
 * One at the very end counts as well, because another machine's clock can be wrong.
 * T3 lists calls in the order they started, so a slow one can appear between two that were seen.
 */
export function newActs(
  acts: ReadonlyArray<FileAct>,
  seen: ReadonlySet<string>,
  now: number,
): ReadonlyArray<FileAct> {
  const end = seen.size === 0 ? Infinity : acts.findLastIndex(({ key }) => seen.has(key));
  return acts.filter(
    ({ act, at, key }, index) =>
      act !== "git" && !seen.has(key) && (now - at < 60_000 || (end >= 0 && index > end)),
  );
}
