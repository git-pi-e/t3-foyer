// Takes an agent's recorded edits apart into single changes, and undoes one of them in the file as it is now.
// A change is found by its own text and the lines around it, so later edits elsewhere do not matter.
// When the place cannot be told for certain, nothing is changed.

export interface Change {
  readonly key: string;
  /** The lines around it, which only serve to find the place. */
  readonly lead: ReadonlyArray<string>;
  readonly tail: ReadonlyArray<string>;
  readonly before: ReadonlyArray<string>;
  readonly after: ReadonlyArray<string>;
  /** The line it starts on in the file before and after the edit, counted from 0. */
  readonly oldLine: number;
  readonly newLine: number;
}

const CONTEXT = 3;
/** The last line of a diff that T3 found too long to keep whole. */
const CUT = "… output truncated for transport";

interface Hunk {
  readonly old: number;
  readonly new: number;
  readonly lines: { readonly sign: string; readonly text: string }[];
}

interface Section {
  /** The file as the headers name it, or null for a diff without any. */
  readonly path: string | null;
  readonly hunks: ReadonlyArray<Hunk>;
}

/** The path in a `---` or `+++` line, without the quotes, the letter and the time that tools add. */
function headerPath(line: string): string | null {
  let path = line.slice(4).replace(/\r$/, "").replace(/\t.*$/, "");
  if (path.startsWith('"')) {
    try {
      path = JSON.parse(path) as string;
    } catch {
      path = path.replace(/^"|"$/g, "");
    }
  }
  return path === "/dev/null" ? null : path.replace(/^[ab]\//, "");
}

function sectionsOf(diff: string): ReadonlyArray<Section> {
  const sections: { path: string | null; hunks: Hunk[] }[] = [];
  const lines = diff.split("\n");
  let left = { old: 0, new: 0 };
  /** Leaves out the end of a hunk that is not all there, because its last change may have gone on. */
  const trim = () => {
    const hunk = sections.at(-1)?.hunks.at(-1)?.lines;
    if (!hunk || (left.old <= 0 && left.new <= 0)) return;
    hunk.pop();
    while (hunk.length > 0 && hunk.at(-1)!.sign !== " ") hunk.pop();
  };
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    // The counts end a hunk, because a removed line can look like the header of the next file.
    if (left.old > 0 || left.new > 0) {
      if (line === CUT || (line === "" && index === lines.length - 1)) break;
      const sign = line[0] ?? " ";
      if (sign === "\\") continue;
      if (sign !== "+") left.old -= 1;
      if (sign !== "-") left.new -= 1;
      sections.at(-1)!.hunks.at(-1)!.lines.push({
        sign: sign === "+" || sign === "-" ? sign : " ",
        text: line.slice(1).replace(/\r$/, ""),
      });
      continue;
    }
    if (line.startsWith("--- ") && lines[index + 1]?.startsWith("+++ ")) {
      sections.push({ path: headerPath(lines[index + 1]!) ?? headerPath(line), hunks: [] });
      index += 1;
      continue;
    }
    const head = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (!head) continue;
    if (sections.length === 0) sections.push({ path: null, hunks: [] });
    left = { old: Number(head[2] ?? 1), new: Number(head[4] ?? 1) };
    // A side without lines names the line before the place.
    const start = (line: string | undefined, count: number) => Number(line) - (count === 0 ? 0 : 1);
    sections.at(-1)!.hunks.push({ old: start(head[1], left.old), new: start(head[3], left.new), lines: [] });
  }
  trim();
  return sections;
}

/**
 * The changes in one unified diff, from the top of the file down.
 * An edit can hold several files, and `isFile` says which of them is meant.
 */
export function changesIn(diff: string, id: string, isFile: (path: string) => boolean = () => true): ReadonlyArray<Change> {
  const sections = sectionsOf(diff);
  const changes: Change[] = [];
  let count = 0;
  for (const { path, hunks } of sections) {
    // With one file there is nothing to mix up, however its header spells the name.
    const wanted = sections.length === 1 || (path !== null && isFile(path));
    for (const { old, new: fresh, lines: hunk } of hunks) {
      const passed = (end: number, sign: string) => hunk.slice(0, end).filter((line) => line.sign !== sign).length;
      let index = 0;
      while (index < hunk.length) {
        if (hunk[index]!.sign === " ") {
          index += 1;
          continue;
        }
        let end = index;
        while (end < hunk.length && hunk[end]!.sign !== " ") end += 1;
        const part = hunk.slice(index, end);
        const lines = (sign: string) => part.filter((line) => line.sign === sign).map(({ text }) => text);
        const around = (from: number, step: 1 | -1) => {
          const found: string[] = [];
          for (let at = from; found.length < CONTEXT && hunk[at]?.sign === " "; at += step) found.push(hunk[at]!.text);
          return step === 1 ? found : found.reverse();
        };
        if (wanted) {
          changes.push({
            key: `${id}:${count}`,
            lead: around(index - 1, -1),
            tail: around(end, 1),
            before: lines("-"),
            after: lines("+"),
            oldLine: old + passed(index, "+"),
            newLine: fresh + passed(index, "-"),
          });
        }
        count += 1;
        index = end;
      }
    }
  }
  // Rewriting a line as itself is no change.
  return changes.filter(({ before, after }) => before.length !== after.length || before.some((line, at) => line !== after[at]));
}

/** Blank lines that come or go are followed, but are nothing to decide about. */
export const hasWords = ({ before, after }: Change) => filled(before) + filled(after) > 0;

/**
 * The line where each change should start today, when nobody but the recorded edits moved it.
 * `edits` runs from the oldest to the newest, and `undone` names the changes that were taken back since.
 * A change that a later edit went over is left out.
 */
export function linesToday(edits: ReadonlyArray<ReadonlyArray<Change>>, undone: ReadonlySet<string>): ReadonlyMap<string, number> {
  const today = new Map<string, number>();
  for (const [index, edit] of edits.entries()) {
    for (const change of edit) {
      let line: number | null = change.newLine;
      for (const later of edits.slice(index + 1)) {
        let moved = 0;
        for (const { oldLine, before, after } of later) {
          if (oldLine + before.length <= line!) moved += after.length - before.length;
          else if (oldLine < line! + change.after.length) line = null;
          if (line === null) break;
        }
        if (line === null) break;
        line += moved;
      }
      if (line !== null) today.set(change.key, line);
    }
  }
  const taken = edits.flat().filter(({ key }) => undone.has(key) && today.has(key));
  return new Map(
    [...today].map(([key, line]) => [
      key,
      taken.reduce(
        (at, { key: other, before, after }) => (other !== key && today.get(other)! < line ? at + before.length - after.length : at),
        line,
      ),
    ]),
  );
}

/** The lines of a text, each with its own ending. */
const linesOf = (text: string): ReadonlyArray<string> => (text === "" ? [] : text.split(/(?<=\n)/));
const bare = (line: string) => line.replace(/\r?\n$/, "");
const endingOf = (line: string | undefined) => /\r?\n$/.exec(line ?? "")?.[0];
const filled = (lines: ReadonlyArray<string>) => lines.filter((line) => line.trim() !== "").length;

const matches = (lines: ReadonlyArray<string>, at: number, wanted: ReadonlyArray<string>) =>
  at >= 0 && at + wanted.length <= lines.length && wanted.every((line, index) => lines[at + index] === line);

interface Place {
  readonly at: number;
  readonly exact: boolean;
}

/** How far apart the lines around a change can have moved and still belong together. */
const NEAR = 12;

/**
 * Where `wanted` stands, or null when that is unsure. All of the recorded lines have to be right beside it.
 * The line it should be on today is the best proof. Without that, sections, lists and tables that repeat themselves
 * look alike, so there has to be a good deal of text around it, which stands together nowhere else in the file.
 */
function placeOf(lines: ReadonlyArray<string>, { lead, tail }: Change, wanted: ReadonlyArray<string>, today?: number): Place | null {
  const block = [...lead, ...wanted, ...tail];
  // The change was the whole file, so the file has to be just that.
  if (lead.length + tail.length === 0) return lines.length === block.length && matches(lines, 0, block) ? { at: 0, exact: true } : null;
  // The start and the end of a file are proof as well. Without recorded lines on a side, the file began or ended there.
  const edges = Number(lead.length === 0) + Number(tail.length === 0);
  const fits = (at: number) =>
    matches(lines, at, block) && (lead.length > 0 || at === 0) && (tail.length > 0 || at + block.length === lines.length);
  const proof = filled(lead) + filled(tail) + edges;
  if (today !== undefined && (filled(wanted) > 0 || proof >= 2) && fits(today - lead.length)) return { at: today, exact: true };
  if (proof < 3) return null;
  const places = lines.flatMap((_, at) => (fits(at) ? [at] : []));
  if (places.length !== 1) return null;
  const alike = lines.filter(
    (_, at) =>
      matches(lines, at, lead) &&
      Array.from({ length: wanted.length + NEAR }, (_, gap) => gap).some((gap) => matches(lines, at + lead.length + gap, tail)),
  );
  return edges > 0 || alike.length === 1 ? { at: places[0]! + lead.length, exact: false } : null;
}

/** Where the change stands in the file: as the agent left it, undone, or gone since. `today` comes from `linesToday`. */
export function stateOf(text: string, change: Change, today?: number): "made" | "undone" | "gone" {
  const lines = linesOf(text).map(bare);
  const rank = (place: Place | null) => (place === null ? 0 : place.exact ? 2 : 1);
  const made = rank(placeOf(lines, change, change.after, today));
  const undone = rank(placeOf(lines, change, change.before, today));
  // When both fit equally well, nobody can say which of them is the one.
  return made === undone ? "gone" : made > undone ? "made" : "undone";
}

/** The file with one change undone, or made again. Null when its place cannot be found for certain. */
export function flip(text: string, change: Change, to: "made" | "undone", today?: number): string | null {
  if (stateOf(text, change, today) !== (to === "undone" ? "made" : "undone")) return null;
  const lines = linesOf(text);
  const [from, next] = to === "undone" ? [change.after, change.before] : [change.before, change.after];
  const at = placeOf(lines.map(bare), change, from, today)?.at;
  if (at === undefined) return null;
  // New lines end the way their neighbours do, and every other line keeps the ending it has.
  const near = [...lines.slice(0, at + 1).reverse(), ...lines.slice(at + 1)].find((line) => endingOf(line));
  const ending = endingOf(near) ?? "\n";
  const changed = lines.toSpliced(at, from.length, ...next.map((line) => line + ending));
  const closed = text === "" || text.endsWith("\n");
  return changed
    .map((line, index) =>
      index < changed.length - 1 ? (endingOf(line) ? line : line + ending) : closed ? (endingOf(line) ? line : line + ending) : bare(line),
    )
    .join("");
}

/** Text of a change for one line of a list. */
export const gist = ({ before, after }: Change) =>
  ([...after, ...before].find((line) => line.trim() !== "") ?? "Empty lines").trim().replace(/^(?:[-*>]|#{1,6}|\d+\.)\s+/, "");
