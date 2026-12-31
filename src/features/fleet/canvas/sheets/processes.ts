// How a machine is asked for the programs that use its processor most, and how the answer is read. Pure.
import { DAY, HOUR, MINUTE } from "../../../../core/format";

export interface Process {
  readonly pid: number;
  readonly name: string;
  /** The program it belongs to, on macOS. */
  readonly app: string | null;
  readonly path: string;
  /** Of one processor, so it can pass 100. */
  readonly percent: number;
  readonly bytes: number;
  /** The processor time since it started, in milliseconds. */
  readonly spent: number;
}

const MOST = 8;

/** By operating system. Read only, and always the same text. Each answer is a table with a heading. */
export const SCRIPTS: Readonly<Record<string, string>> = {
  darwin: "LC_ALL=C ps -axro pid,%cpu,rss,time,comm | head -n 15",
  // The first of the two samples counts from the start of the machine.
  linux: "LC_ALL=C COLUMNS=512 top -b -n 2 -d 1 | awk '/^top -/ { round += 1 } round == 2' | head -n 24",
};

type Column = "pid" | "percent" | "memory" | "spent" | "path";
/** What `ps` and `top` call the same column. */
const HEADINGS: Readonly<Record<Column, ReadonlyArray<string>>> = {
  pid: ["PID"],
  percent: ["%CPU"],
  memory: ["RSS", "RES"],
  spent: ["TIME", "TIME+"],
  path: ["COMM", "COMMAND"],
};

/** Reads `[days-][hours:]minutes:seconds`. */
export function spentOf(text: string): number {
  const [clock = "", days = "0"] = text.split("-").toReversed();
  const [seconds = 0, minutes = 0, hours = 0] = clock.split(":").map(Number).toReversed();
  return Number(days) * DAY + hours * HOUR + minutes * MINUTE + seconds * 1_000 || 0;
}

const UNITS = "kmgtp";
/** Both count in KiB, and `top` adds a letter once that gets long. */
function bytesOf(text: string): number {
  const power = Math.max(0, UNITS.indexOf(text.slice(-1).toLowerCase())) + 1;
  return Number.parseFloat(text) * 1024 ** power || 0;
}

const wordsOf = (line: string) => line.trim().split(/\s+/);

function readRow(line: string, place: (column: Column) => number): Process {
  const words = wordsOf(line);
  const word = (column: Column) => words[place(column)] ?? "";
  // The path is the last column and may have spaces in it.
  const path = words.slice(place("path")).join(" ");
  const folders = path.split("/");
  return {
    pid: Number(word("pid")),
    name: folders.at(-1) || path,
    app: folders.find((folder) => folder.endsWith(".app"))?.slice(0, -".app".length) ?? null,
    path,
    percent: Number(word("percent")),
    bytes: bytesOf(word("memory")),
    spent: spentOf(word("spent")),
  };
}

/** Without the programs that asked the question. A person can rearrange the columns of `top`, so the heading says where each one is. */
export function readProcesses(lines: ReadonlyArray<string>): ReadonlyArray<Process> {
  const start = lines.findIndex((line) => wordsOf(line).includes("%CPU"));
  if (start < 0) return [];
  const heads = wordsOf(lines[start]!);
  const place = (column: Column) => heads.findIndex((head) => HEADINGS[column].includes(head));
  return lines
    .slice(start + 1)
    .map((line) => readRow(line, place))
    .filter(({ pid, percent, name }) => pid > 0 && percent >= 0 && !["ps", "top"].includes(name))
    .slice(0, MOST);
}
