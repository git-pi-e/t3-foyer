// Which files an agent read or changed, and which Git commands it ran, worked out from its tool calls.
// Shell commands are read by a short list of rules.
// A command that could mean two things gives nothing, because a wrong file is worse than a missing one.

export type Act = "read" | "edit" | "create" | "write" | "delete" | "move" | "git";

/** A tool call that finished without an error. The host layer makes these from T3's own items. */
export interface ToolCall {
  readonly id: string;
  /** The turn it belongs to, or an empty string. */
  readonly run: string;
  readonly at: number;
  readonly command: string | null;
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
   */
  readonly path: string;
  /** The Git command without its arguments, because those can hold private text. */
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

interface Words {
  readonly words: ReadonlyArray<string>;
  /** An unquoted `*`, `?` or bracket, which the shell would have replaced. */
  readonly pattern: boolean;
  /** Where the one `>` or `>>` stands, or -1. */
  readonly redirect: number;
}

export const isAbsolute = (path: string) => /^(?:\/|[A-Za-z]:[\\/])/.test(path);
const isWindows = (root: string) => /^[A-Za-z]:[\\/]/.test(root);

/** Splits one simple command. Anything with a second command or a variable in it gives null. */
function split(line: string, windows: boolean): Words | null {
  const words: string[] = [];
  let word = "";
  let started = false;
  let quote = "";
  let pattern = false;
  let redirect = -1;
  const finish = () => {
    if (started) words.push(word);
    word = "";
    started = false;
  };
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quote === "'") {
      if (char === "'") quote = "";
      else word += char;
      continue;
    }
    if (char === "$" || char === "`" || char === "\0") return null;
    if (quote === '"') {
      if (char === '"') quote = "";
      else if (!windows && char === "\\" && /["\\$`]/.test(line[index + 1] ?? "")) word += line[(index += 1)];
      else word += char;
      continue;
    }
    if (/[;|&<\n\r]/.test(char)) return null;
    // The rest of the line is a comment, and its words are no files.
    if (char === "#" && !started) break;
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
    } else if (char === "\\" && !windows) {
      if (index + 1 >= line.length) return null;
      word += line[(index += 1)];
      started = true;
    } else if (/\s/.test(char)) {
      finish();
    } else if (char === ">") {
      // `2>` belongs to a stream and not to a file the command was meant to write.
      if (redirect >= 0 || (started && /^\d+$/.test(word))) return null;
      finish();
      if (line[index + 1] === ">") index += 1;
      redirect = words.length;
    } else {
      if (/[*?()[\]{}]/.test(char)) pattern = true;
      word += char;
      started = true;
    }
  }
  if (quote !== "") return null;
  finish();
  return { words, pattern, redirect };
}

/**
 * The commands of a line that are joined with nothing but `&&`, or null for any other kind of line.
 * Only a line that succeeded gets here, and then each of them ran and worked.
 */
function chained(line: string, windows: boolean): ReadonlyArray<string> | null {
  const parts: string[] = [];
  let from = 0;
  let quote = "";
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index]!;
    if (quote === "'") {
      if (char === "'") quote = "";
      continue;
    }
    if (char === "`" || (char === "$" && line[index + 1] === "(")) return null;
    if (char === "\\" && !windows) {
      index += 1;
    } else if (quote === '"') {
      if (char === '"') quote = "";
    } else if (char === "'" || char === '"') {
      quote = char;
    } else if (char === "#" && (index === 0 || /\s/.test(line[index - 1]!))) {
      break;
    } else if (char === "&" && line[index + 1] === "&") {
      parts.push(line.slice(from, index));
      index += 1;
      from = index + 1;
    } else if (char === ">" && line[index + 1] === "&") {
      // As in `2>&1`, which joins two outputs and no commands.
      index += 1;
    } else if (/[;|&<\n\r()]/.test(char) || (/[{}]/.test(char) && /^\s?[{}]\s?$/.test(line.slice(Math.max(0, index - 1), index + 2)))) {
      // Braces that stand alone hold a group of commands. Within a word they are part of it, as in stash@{0}.
      return null;
    }
  }
  return quote === "" ? [...parts, line.slice(from)] : null;
}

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

function shellSteps({ words, redirect }: Words, windows: boolean): ReadonlyArray<Step> {
  const [program = "", ...args] = words;
  const read = () => each("read", filesAfter(args, "-- -n -l -w -c -Path -LiteralPath"));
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
      const rest = args.join(" ").replace(/^-(?:[nc] ?)?[+-]?\d+ /, "");
      const counted = rest === args.join(" ") ? 0 : /^-[nc]$/.test(args[0]!) ? 2 : 1;
      const file = args.length === counted + 1 ? args[counted]! : "-";
      return file.startsWith("-") ? [] : [["read", file]];
    }
    case "sed": {
      const [flag, script = "", file = "-"] = args;
      if (args.length !== 3 || file.startsWith("-")) return [];
      if (flag === "-n") return script.endsWith("p") ? [["read", file]] : [];
      return flag === "-i" ? [["edit", file]] : [];
    }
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
      const files = filesAfter(args, "-- -Path -LiteralPath -Destination");
      if (files?.length !== 2) return [];
      const [from, to] = files as [string, string];
      const moved = program === "mv" || program === "Move-Item";
      const end = targetOf(from, to);
      return [
        [moved ? "delete" : "read", from] as const,
        ...(end === null ? [] : [[moved ? "move" : "write", end] as const]),
      ];
    }
    case "echo":
    case "printf":
      return redirect >= 0 && words.length === redirect + 1 ? [["write", words[redirect]!]] : [];
    default:
      return [];
  }
}

const SHELLS = /^(?:.*\/)?(?:sh|bash|zsh|dash|ksh)$/;

/** `away` means the shell has left the project folder, so a relative name could be anywhere. */
function commandFound(command: string, root: string, away: boolean): ReadonlyArray<Found> {
  if (command.length > MAX_COMMAND) return [];
  const windows = isWindows(root);
  // Hiding or joining the error output changes nothing about the files.
  const read = (line: string) => split(line.trim().replace(/(?:\s+2>(?:&1|\s*\/dev\/null))+$/, ""), windows);
  const whole = read(command);
  if (whole !== null && SHELLS.test(whole.words[0] ?? "")) {
    const [, flag, script] = whole.words;
    const plain = whole.words.length === 3 && (flag === "-c" || flag === "-lc") && !SHELLS.test(read(script!)?.words[0] ?? "");
    return plain ? commandFound(script!, root, away) : [];
  }
  // Where the shell is. Null once that cannot be told.
  let folder: string | null = away ? null : "";
  // A line that reads as one command is one, whatever signs it holds.
  const parts = whole !== null ? [command] : (chained(command.trim(), windows) ?? []);
  return parts.flatMap((part) => {
    const parsed = read(part);
    const [program = "", target = ""] = parsed?.words ?? [];
    if (program === "cd" || /^\s*(?:cd|chdir|sl|Set-Location|pushd|popd|source|eval|\.)(?:\s|$)/i.test(part)) {
      const known = program === "cd" && parsed!.words.length === 2 && !parsed!.pattern && !target.startsWith("-");
      folder = known && (folder !== null || isAbsolute(target)) ? placeIn(root, target, folder ?? "") : null;
      return [];
    }
    return parsed === null || program === "" ? [] : oneFound(parsed, root, folder, windows);
  });
}

function oneFound(parsed: Words, root: string, folder: string | null, windows: boolean): ReadonlyArray<Found> {
  const program = parsed.words[0]!;
  if (program === "git") {
    if (parsed.redirect >= 0) return [];
    const args = parsed.words.slice(1);
    const placed = args[0] === "-C" && isAbsolute(args[1] ?? "");
    return gitFound(args, root, folder ?? "").map((found) =>
      folder === null && !placed ? { ...found, path: "", guessed: true } : found,
    );
  }
  if (parsed.pattern || (parsed.redirect >= 0 && program !== "echo" && program !== "printf")) return [];
  return shellSteps(parsed, windows).flatMap(([act, file]) => {
    const path = folder === null && !isAbsolute(file) ? null : placeIn(root, file, folder ?? "");
    return path ? [{ act, path, label: "", guessed: true }] : [];
  });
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

const known = new WeakMap<
  ToolCall,
  { readonly root: string; readonly away: boolean; readonly acts: ReadonlyArray<FileAct> }
>();

/** What one tool call did, seen from `root`. Each call is worked out once and then remembered. */
export function actsOf(call: ToolCall, root: string, away = false): ReadonlyArray<FileAct> {
  const before = known.get(call);
  if (before?.root === root && before.away === away) return before.acts;
  const found =
    root === "" ? [] : call.command === null ? filesFound(call.files, root) : commandFound(call.command, root, away);
  const acts = found
    .slice(0, MAX_PATHS)
    .map((entry, index) => ({ ...entry, key: `${call.id}:${index}`, run: call.run, at: call.at }));
  known.set(call, { root, away, acts });
  return acts;
}

const MOVES = /(?:^|[\s;&|('"])(?:cd|pushd|popd|Set-Location)(?:\s+("[^"]*"|'[^']*'|[^\s;&|)'"]+)|(?=$|[\s;&|)'"]))/g;

/** Whether the shell is outside the project folder once `command` is done. */
function isAway(command: string, root: string, before: boolean): boolean {
  let away = before;
  for (const [, target = ""] of command.matchAll(MOVES)) {
    const folder = target.replace(/^["']|["']$/g, "");
    away = !(isAbsolute(folder) && within(root, folder) === "");
  }
  return away;
}

/**
 * Everything a thread did, oldest first.
 * T3 does not say which folder a command ran in, and some agents keep one shell for the whole thread.
 * So once a command has moved elsewhere, only full paths are trusted until it moves back.
 */
export function allActs(calls: ReadonlyArray<ToolCall>, root: string): ReadonlyArray<FileAct> {
  let away = false;
  return calls.flatMap((call) => {
    const acts = actsOf(call, root, away);
    if (call.command !== null) away = isAway(call.command, root, away);
    return acts;
  });
}

/** How many commands may have changed files without saying which, such as a build or a checkout. */
export function unnamedCommands(calls: ReadonlyArray<ToolCall>, acts: ReadonlyArray<FileAct>): number {
  const named = new Set(acts.flatMap(({ act, key }) => (act === "git" ? [] : [key.slice(0, key.lastIndexOf(":"))])));
  // One part of a joined line can be named while another, such as a build, is not.
  return calls.filter(({ id, command }) => command !== null && (!named.has(id) || command.includes("&&"))).length;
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

/** The folders outside the project where an agent changed a file, in the order it first did. */
export const foldersOutside = (acts: ReadonlyArray<FileAct>): ReadonlyArray<string> => [
  ...new Set(
    acts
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
