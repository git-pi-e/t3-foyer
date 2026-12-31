// The short texts on a card. Pure, so test/canvas.test.mjs runs it.
import type { FleetDetail, FleetStep, FleetThread } from "../../../../host/fleetTypes";
import { isLive } from "../model";
import type { Card, State } from "../types";

const LONGEST = 200;

/** One line without the marks of Markdown and without pictures. A link is its text. A message can be very long, so only its start is looked at. */
function brief(text: string): string {
  const line = text
    .slice(0, 4 * LONGEST)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/```\w*|\*\*|`|^\s*#+\s/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  return line.length > LONGEST ? `${line.slice(0, LONGEST - 1).trimEnd()}…` : line;
}

const STEPS: Readonly<Record<string, string>> = {
  command_execution: "Running a command",
  file_change: "Editing files",
  reasoning: "Thinking",
  web_search: "Searching the web",
  dynamic_tool: "Using a tool",
};

/** What a step does, or an empty text for one that says nothing about it. */
function stepText({ type, text, fileName, toolName }: FleetStep): string {
  if (type === "assistant_message") return brief(text ?? "");
  if (type === "file_change" && fileName) return `Editing ${fileName.split(/[\\/]/).at(-1)}`;
  if (type === "dynamic_tool" && toolName) return brief(toolName.replace(/[_-]+/g, " "));
  return STEPS[type] ?? "";
}

/** What is going on, at most 200 characters. The core calls this for each card, so equal input has to give an equal text. */
export function lineOf(thread: FleetThread, detail: FleetDetail | null, state: State): string {
  const { lastError, latestVisibleMessage } = thread.source;
  const live = isLive({ state });
  const steps = detail?.projection.visibleTurnItems ?? [];
  const step = live ? steps.at(-1)?.item : undefined;
  // T3's list has a place for the last message and leaves it empty so far.
  const message = latestVisibleMessage ?? steps.findLast(({ item }) => item.type === "assistant_message")?.item;
  const helpers = thread.runningSubagentCount ?? 0;
  return (
    (step && stepText(step)) ||
    (state === "Failed" && lastError ? brief(lastError) : "") ||
    brief(message?.text ?? "") ||
    (thread.branch && !live ? `Branch ${thread.branch}` : "") ||
    (helpers > 0 ? `${countOf(helpers, "subagent")} running` : "")
  );
}

/** `claude-opus-4-1-20250805` becomes `opus 4.1`. */
export const modelName = (slug: string): string =>
  slug
    .split("/")
    .at(-1)!
    .replace(/^claude-/, "")
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, "")
    .replace(/(\d)-(\d{1,2})(?![\da-z])/gi, "$1.$2")
    .replaceAll("-", " ");

const UNITS = [
  [86_400_000, "d"],
  [3_600_000, "h"],
  [60_000, "m"],
  [1_000, "s"],
] as const;

/** Whole seconds, minutes, hours or days. */
export function ageOf(since: number, now: number): string {
  const passed = Math.max(0, now - since);
  const [unit, letter] = UNITS.find(([size]) => passed >= size) ?? UNITS[3];
  return `${Math.floor(passed / unit)}${letter}`;
}

export const countOf = (count: number, thing: string) => `${count} ${thing}${count === 1 ? "" : "s"}`;

/** A card with the names that quick-view.ts reads. */
export const peekOf = (card: Card) => ({ ...card, host: card.machineName, project: card.projectName });
