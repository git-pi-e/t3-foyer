// Dates, durations and other text the interface shows.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export function greeting(name: string, now: Date): string {
  const hour = now.getHours();
  const part = hour < 5 ? "evening" : hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  const who = name.trim();
  return who ? `Good ${part}, ${who}.` : `Good ${part}.`;
}

export function shortDate(at: number, now: number): string {
  const date = new Date(at);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

export function clock(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

/** A time for today and a date for anything older. */
export function when(at: number, now: number): string {
  const today = new Date(at).toDateString() === new Date(now).toDateString();
  return today ? clock(at) : shortDate(at, now);
}

export function duration(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 1) return "under a minute";
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
  const days = Math.floor(hours / 24);
  return days === 1 ? "1 day" : `${days} days`;
}

/** Compact age for a dense row, such as `16h`. */
export function age(at: number, now: number): string {
  const ms = Math.max(0, now - at);
  if (ms < MINUTE) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m`;
  if (ms < DAY) return `${Math.floor(ms / HOUR)}h`;
  if (ms < 30 * DAY) return `${Math.floor(ms / DAY)}d`;
  return shortDate(at, now);
}

export function until(at: number, now: number): string {
  if (at <= now) return "due now";
  if (at - now < DAY) return `at ${clock(at)}`;
  return `${shortDate(at, now)}, ${clock(at)}`;
}

/** The last `days` days including today, such as `Dec 18 – 24`. */
export function dateRange(days: number, now: number): string {
  const from = new Date(now - (days - 1) * DAY);
  const to = new Date(now);
  const start = from.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const end =
    from.getMonth() === to.getMonth()
      ? String(to.getDate())
      : to.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return days <= 1 ? start : `${start} – ${end}`;
}

export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString()} ${count === 1 ? one : many}`;

interface Entry {
  readonly name: string;
  readonly folder: boolean;
}

/** The order of a file list: folders above files, and `file 2` before `file 10`. */
export const foldersFirst = (a: Entry, b: Entry) =>
  Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true });

/** Settings can come from someone else’s file, so any other scheme becomes a dead https address. */
export function webLink(value: string): string {
  const address = value.trim();
  return /^https?:\/\//i.test(address) ? address : `https://${address}`;
}

export function slug(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function joinPath(...parts: ReadonlyArray<string>): string {
  return parts
    .map((part, index) => (index === 0 ? part.replace(/\/+$/, "") : part.replace(/^\/+|\/+$/g, "")))
    .filter((part, index) => part !== "" || index === 0)
    .join("/");
}
