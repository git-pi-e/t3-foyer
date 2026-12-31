// Takes a shell script apart into its commands, without running any of it.
// Loops, conditions and functions stay closed, because nobody can say which of their commands ran.

/** A piece of a word is fixed text or the name of a variable. */
type Piece = string | { readonly name: string; readonly quoted: boolean };

export interface Word {
  readonly pieces: ReadonlyArray<Piece>;
  /** False for a pattern or for the output of another command, which only the shell could fill in. */
  readonly fixed: boolean;
  /** Without quotes, so it can be a keyword or an assignment. */
  readonly bare: boolean;
}

export type Node =
  | { readonly kind: "command"; readonly words: ReadonlyArray<Word>; readonly writes: ReadonlyArray<Word>; readonly reads: ReadonlyArray<Word> }
  | { readonly kind: "pipe"; readonly parts: ReadonlyArray<Node> }
  /** `apart` means a subshell, which keeps its folder to itself. */
  | { readonly kind: "group"; readonly body: ReadonlyArray<Chain>; readonly apart: boolean }
  /** Something that may have run. `moves` says whether it could have changed the folder. */
  | { readonly kind: "maybe"; readonly moves: boolean; readonly writes: ReadonlyArray<Word> };

/** Commands joined with `&&` and `||`. The first one has no sign. */
export interface Chain {
  readonly links: ReadonlyArray<{ readonly sign: "" | "&&" | "||"; readonly node: Node }>;
  readonly background: boolean;
}

type Token =
  | { readonly type: "word"; readonly word: Word; readonly text: string }
  | { readonly type: "sign"; readonly sign: string }
  | { readonly type: "file"; readonly way: "in" | "out"; readonly word: Word };

class Unreadable extends Error {}

const SIGNS = ["&&", "||", ";;&", ";;", ";&", "|&", "&", "|", ";", "\n", "(", ")"];
const MOVERS = new Set(["cd", "chdir", "pushd", "popd", "source", ".", "eval"]);
const CLOSERS: Readonly<Record<string, string>> = {
  if: "fi",
  for: "done",
  while: "done",
  until: "done",
  select: "done",
  case: "esac",
  "{": "}",
};
/** Nobody nests groups this deep by hand. */
const MOST_NESTED = 50;
/** After these, the next word starts a command. */
const OPENERS = new Set(["then", "do", "else", "elif", "if", "while", "until", "{", "!", "time"]);

/** The place after a `(`, `{` or backtick that opened at `from`, with everything inside it passed over. */
function past(text: string, from: number): number {
  const open = text[from]!;
  const close = open === "(" ? ")" : open === "{" ? "}" : "`";
  let depth = 0;
  for (let index = from; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\\") index += 1;
    else if (char === "'" && open !== "`") index = text.indexOf("'", index + 1);
    else if (char === '"' && open !== "`") index = pastQuote(text, index) - 1;
    else if (char === close && (open !== "`" || index > from)) {
      depth -= 1;
      if (depth <= 0) return index + 1;
    } else if (char === open) depth += 1;
    if (index < from) break;
  }
  throw new Unreadable();
}

/** The place after the double quote that closes the one at `from`. */
function pastQuote(text: string, from: number): number {
  for (let index = from + 1; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "\\") index += 1;
    else if (char === '"') return index + 1;
    else if (char === "`") index = past(text, index) - 1;
    else if (char === "$" && (text[index + 1] === "(" || text[index + 1] === "{")) index = past(text, index + 1) - 1;
  }
  throw new Unreadable();
}

function tokensOf(text: string, windows: boolean): ReadonlyArray<Token> {
  const tokens: Token[] = [];
  /** The ends of the inline files that start on the next line. */
  const inline: Array<{ readonly end: string; readonly tabs: boolean }> = [];
  let index = 0;

  const readWord = (): { readonly word: Word; readonly text: string } => {
    const pieces: Piece[] = [];
    let plain = "";
    let fixed = true;
    let bare = true;
    const from = index;
    const flush = () => {
      if (plain !== "") pieces.push(plain);
      plain = "";
    };
    /** Reads a `$` or a backtick, and leaves the place after it. */
    const variable = (quoted: boolean) => {
      if (text[index] === "`") {
        index = past(text, index);
        fixed = false;
        return;
      }
      const name = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)\})/.exec(text.slice(index, index + 80));
      if (name) {
        flush();
        pieces.push({ name: (name[1] ?? name[2])!, quoted });
        index += name[0].length;
      } else if (text[index + 1] === "(" || text[index + 1] === "{") {
        index = past(text, index + 1);
        fixed = false;
      } else if (/[\w?@*#!$-]/.test(text[index + 1] ?? "")) {
        index += 2;
        fixed = false;
      } else {
        plain += "$";
        index += 1;
      }
    };
    while (index < text.length) {
      const char = text[index]!;
      if (/\s/.test(char) || /[;|&<>()]/.test(char)) {
        if ((char === "<" || char === ">") && text[index + 1] === "(") throw new Unreadable();
        break;
      }
      if (char === "'") {
        const end = text.indexOf("'", index + 1);
        if (end < 0) throw new Unreadable();
        plain += text.slice(index + 1, end);
        index = end + 1;
        bare = false;
      } else if (char === '"') {
        bare = false;
        index += 1;
        while (text[index] !== '"') {
          if (index >= text.length) throw new Unreadable();
          const inner = text[index]!;
          if (inner === "$" || inner === "`") variable(true);
          else if (!windows && inner === "\\" && /["\\$`\n]/.test(text[index + 1] ?? "")) {
            if (text[index + 1] !== "\n") plain += text[index + 1];
            index += 2;
          } else {
            plain += inner;
            index += 1;
          }
        }
        index += 1;
      } else if (char === "$" && text[index + 1] === "'") {
        const end = /^\$'(?:[^'\\]|\\[\s\S])*'/.exec(text.slice(index));
        if (!end) throw new Unreadable();
        index += end[0].length;
        fixed = false;
        bare = false;
      } else if (char === "$" || char === "`") {
        variable(false);
        bare = false;
      } else if (char === "\\" && !windows) {
        if (index + 1 >= text.length) throw new Unreadable();
        if (text[index + 1] !== "\n") {
          plain += text[index + 1];
          bare = false;
        }
        index += 2;
      } else {
        // An empty pair and the braces of `stash@{0}` are ordinary letters. A list such as {a,b} is not.
        if (/[*?[\]]/.test(char) || (char === "{" && /^\{[^{}\s]*(?:,|\.\.)[^{}\s]*\}/.test(text.slice(index, index + 400)))) fixed = false;
        plain += char;
        index += 1;
      }
    }
    flush();
    return { word: { pieces, fixed, bare }, text: bare ? text.slice(from, index) : "" };
  };
  const skipSpace = () => {
    while (index < text.length && (text[index] === " " || text[index] === "\t" || (text[index] === "\\" && text[index + 1] === "\n" && !windows))) {
      index += text[index] === "\\" ? 2 : 1;
    }
  };

  while (index < text.length) {
    skipSpace();
    if (index >= text.length) break;
    const char = text[index]!;
    if (char === "\r") {
      index += 1;
      continue;
    }
    if (char === "#") {
      const end = text.indexOf("\n", index);
      index = end < 0 ? text.length : end;
      continue;
    }
    const start = tokens.length === 0 || tokens.at(-1)!.type === "sign" || OPENERS.has(wordText(tokens.at(-1)));
    if (start && text.startsWith("((", index)) {
      // Arithmetic, where a `>` compares two numbers.
      index = past(text, index);
      tokens.push({ type: "word", word: { pieces: [], fixed: false, bare: false }, text: "" });
      continue;
    }
    if (start && /^\[\[\s/.test(text.slice(index, index + 3))) {
      const end = /\s\]\](?=[\s;&|)]|$)/.exec(text.slice(index));
      if (!end) throw new Unreadable();
      index += end.index + 3;
      tokens.push({ type: "word", word: { pieces: [], fixed: false, bare: false }, text: "" });
      continue;
    }
    const redirect = /^(?:(\d*)(<<<|<<-?|<>|<&|>&|>>|>\||<|>)|(&>>?))/.exec(text.slice(index, index + 12));
    if (redirect) {
      const [whole, stream = "", sign = "", both] = redirect;
      index += whole.length;
      skipSpace();
      if (sign.startsWith("<<") && sign !== "<<<") {
        const at = index;
        const { word } = readWord();
        const end = word.pieces.map((piece) => (typeof piece === "string" ? piece : "")).join("");
        if (index === at || end === "") throw new Unreadable();
        inline.push({ end, tabs: sign === "<<-" });
        continue;
      }
      const at = index;
      const { word } = readWord();
      if (index === at) throw new Unreadable();
      const only = word.pieces.length === 1 ? word.pieces[0] : null;
      // As in `2>&1`, which joins two outputs and names no file.
      if (sign === "<<<" || sign === "<&" || (sign === ">&" && typeof only === "string" && /^[\d-]+$/.test(only))) continue;
      if (sign.startsWith("<")) tokens.push({ type: "file", way: "in", word });
      else if (both !== undefined || stream === "" || stream === "1") tokens.push({ type: "file", way: "out", word });
      continue;
    }
    const sign = SIGNS.find((candidate) => text.startsWith(candidate, index));
    if (sign !== undefined) {
      index += sign.length;
      tokens.push({ type: "sign", sign });
      if (sign !== "\n") continue;
      for (const { end, tabs } of inline.splice(0)) {
        let closed = false;
        while (!closed && index < text.length) {
          const stop = text.indexOf("\n", index);
          const line = text.slice(index, stop < 0 ? text.length : stop);
          index = stop < 0 ? text.length : stop + 1;
          closed = (tabs ? line.replace(/^\t+/, "") : line) === end;
        }
        if (!closed) throw new Unreadable();
      }
      continue;
    }
    const at = index;
    const found = readWord();
    if (index === at) throw new Unreadable();
    tokens.push({ type: "word", ...found });
  }
  if (inline.length > 0) throw new Unreadable();
  return tokens;
}

const wordText = (token: Token | undefined) => (token?.type === "word" && token.word.bare ? token.text : "");

function parse(tokens: ReadonlyArray<Token>): ReadonlyArray<Chain> {
  let at = 0;
  let depth = 0;
  const sign = () => {
    const token = tokens[at];
    return token?.type === "sign" ? token.sign : null;
  };
  const redirects = () => {
    const writes: Word[] = [];
    for (let token = tokens[at]; token?.type === "file"; token = tokens[at]) {
      if (token.way === "out") writes.push(token.word);
      at += 1;
    }
    return writes;
  };

  /** Passes over a loop, a condition or a function body, up to and with the word that ends it. */
  const skip = (opener: string): Node => {
    const open = [CLOSERS[opener]!];
    let start = OPENERS.has(opener);
    let moves = false;
    at += 1;
    while (open.length > 0) {
      const token = tokens[at];
      if (token === undefined) throw new Unreadable();
      const inCase = open.at(-1) === "esac";
      if (token.type === "sign") {
        if (token.sign === "(" && !(inCase && !start)) open.push(")");
        else if (token.sign === ")" && open.at(-1) === ")") open.pop();
        else if (token.sign === ")" && !inCase) throw new Unreadable();
        start = true;
      } else if (token.type === "word") {
        const text = wordText(token);
        if (start && text === open.at(-1)) {
          open.pop();
          start = false;
        } else if (start && CLOSERS[text] !== undefined) {
          open.push(CLOSERS[text]);
          start = OPENERS.has(text);
        } else {
          if (start && MOVERS.has(text)) moves = true;
          start = start && OPENERS.has(text);
        }
      }
      at += 1;
    }
    return { kind: "maybe", moves, writes: redirects() };
  };

  /** The commands of a group, up to and with the sign that closes it. */
  const inside = (end: ")" | "}"): ReadonlyArray<Chain> => {
    depth += 1;
    if (depth > MOST_NESTED) throw new Unreadable();
    const body = list(end);
    at += 1;
    depth -= 1;
    return body;
  };

  const command = (): Node => {
    const words: Word[] = [];
    const writes: Word[] = [];
    const reads: Word[] = [];
    while (wordText(tokens[at]) === "!" || wordText(tokens[at]) === "time") at += 1;
    if (sign() === "(") {
      at += 1;
      const body = inside(")");
      const files = redirects();
      const group: Node = { kind: "group", body, apart: true };
      return files.length === 0 ? group : { kind: "pipe", parts: [group, { kind: "command", words: [], writes: files, reads: [] }] };
    }
    const first = wordText(tokens[at]);
    if (first === "{") {
      at += 1;
      const body = inside("}");
      const files = redirects();
      const chains: ReadonlyArray<Chain> =
        files.length === 0
          ? body
          : [...body, { links: [{ sign: "", node: { kind: "command", words: [], writes: files, reads: [] } }], background: false }];
      return { kind: "group", body: chains, apart: false };
    }
    if (CLOSERS[first] !== undefined) return skip(first);
    if (first === "function") {
      while (wordText(tokens[at]) !== "{") {
        if (tokens[at] === undefined) throw new Unreadable();
        at += 1;
      }
      return { ...skip("{"), moves: false } as Node;
    }
    for (let token = tokens[at]; token !== undefined && token.type !== "sign"; token = tokens[at]) {
      if (token.type === "word") words.push(token.word);
      else (token.way === "out" ? writes : reads).push(token.word);
      at += 1;
    }
    if (sign() === "(") {
      // Only `name()` can stand here, and it makes a function without running it.
      const next = tokens[at + 1];
      if (words.length !== 1 || next?.type !== "sign" || next.sign !== ")") throw new Unreadable();
      at += 2;
      while (sign() === "\n") at += 1;
      if (wordText(tokens[at]) !== "{") throw new Unreadable();
      return { ...skip("{"), moves: false } as Node;
    }
    if (words.length === 0 && writes.length === 0 && reads.length === 0) throw new Unreadable();
    return { kind: "command", words, writes, reads };
  };

  const pipe = (): Node => {
    const parts = [command()];
    while (sign() === "|" || sign() === "|&") {
      at += 1;
      while (sign() === "\n") at += 1;
      parts.push(command());
    }
    return parts.length === 1 ? parts[0]! : { kind: "pipe", parts };
  };

  function list(end: ")" | "}" | null): ReadonlyArray<Chain> {
    const chains: Chain[] = [];
    for (;;) {
      while (sign() === ";" || sign() === "\n") at += 1;
      if (tokens[at] === undefined) {
        if (end !== null) throw new Unreadable();
        return chains;
      }
      if (end === ")" ? sign() === ")" : end === "}" && wordText(tokens[at]) === "}") return chains;
      const links: Array<Chain["links"][number]> = [{ sign: "", node: pipe() }];
      for (let joined = sign(); joined === "&&" || joined === "||"; joined = sign()) {
        at += 1;
        while (sign() === "\n") at += 1;
        links.push({ sign: joined, node: pipe() });
      }
      const background = sign() === "&";
      if (background) at += 1;
      chains.push({ links, background });
      const after = sign();
      if (!background && tokens[at] !== undefined && after !== ";" && after !== "\n" && !(end === ")" && after === ")")) throw new Unreadable();
    }
  }
  return list(null);
}

/** The commands of a script, or null when it cannot be read with certainty. */
export function readScript(text: string, windows = false): ReadonlyArray<Chain> | null {
  // PowerShell gives braces and backticks other meanings.
  if (windows && /[{`]|@['"]/.test(text)) return null;
  try {
    return parse(tokensOf(text, windows));
  } catch (error) {
    if (error instanceof Unreadable) return null;
    throw error;
  }
}
