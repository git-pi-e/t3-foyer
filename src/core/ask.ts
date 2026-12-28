// Finds a question that an agent only wrote in its last reply, instead of asking it in a card.
// A wrong guess costs trust, so only the closing paragraph counts, and offers of more work do not.

const LONGEST = 160;
const FENCE = /^\s*(?:```|~~~)/;
const QUESTION = /[?？؟]$/;

/** Ways an agent hands a decision back without a question mark. */
const HANDOFFS =
  /\b(?:let me know (?:which|whether|if you(?:'d| would) (?:rather|prefer))|tell me (?:which|whether)|waiting (?:for|on) your|your call|up to you|please (?:confirm|choose|pick|decide)|once you(?:'ve)? (?:pick|choose|decide|confirm)|reply (?:with\b|["“'‘`])|i need (?:you to|your)|need your (?:decision|approval|input|answer|call))/i;

/** Polite closings that need no answer. */
const OFFERS =
  /^(?:is there )?anything else\b|\b(?:want|like) me to (?:explain|elaborate|go into|walk you)\b|\bany (?:other )?questions\?$|\bmake sense\?$/i;

const plain = (line: string) =>
  line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:[-*>]|\d+[.)]|#{1,6})\s+/, "")
    .replace(/[*_`~]+/g, "")
    .trim();

/** The question in one short line, or null when the reply asks for nothing. */
export function writtenAsk(reply: string): string | null {
  const lines: string[] = [];
  let fenced = false;
  for (const line of reply.split(/\r?\n/)) {
    const fence = FENCE.test(line);
    if (fence) fenced = !fenced;
    // Code keeps its place as an empty line, so the text around it stays apart.
    lines.push(fence || fenced ? "" : line);
    if (fence && !fenced) lines.push("");
  }
  // A reply that ends in code shows something, and asks for nothing.
  if (fenced || FENCE.test(reply.trimEnd().split(/\r?\n/).at(-1) ?? "")) return null;
  while (lines.length > 0 && lines.at(-1)!.trim() === "") lines.pop();
  const start = lines.findLastIndex((line) => line.trim() === "") + 1;
  // The cells of a table hold other people's words more often than a question.
  let closing = lines.slice(start).filter((line) => !/^\s*\|/.test(line)).map(plain).filter(Boolean);
  // A list of choices belongs to the question above it.
  if (/^\s*(?:[-*]|\d+[.)])\s/.test(lines[start] ?? "") && !closing.some((line) => QUESTION.test(line))) {
    const lead = lines.slice(0, start).findLast((line) => line.trim() !== "");
    closing = lead && QUESTION.test(plain(lead)) ? [plain(lead)] : closing;
  }
  const sentences = closing.flatMap((line) => line.split(/(?<=[.!?？؟])\s+/)).filter(Boolean);
  const last = sentences.at(-1) ?? "";
  // A tag or a short remark can follow the question, but not a whole new thought.
  const tail = sentences.slice(-2);
  const found =
    tail.findLast((sentence) => QUESTION.test(sentence.replace(/\s*\[[^\]]*\]$/, ""))) ??
    (HANDOFFS.test(last) ? last : undefined);
  if (found === undefined || OFFERS.test(found)) return null;
  return found.length > LONGEST ? `${found.slice(0, LONGEST - 1)}…` : found;
}
