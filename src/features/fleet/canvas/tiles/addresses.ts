// Which web addresses a preview may load, how they reach another machine, and which ones to offer.
import type { FleetDetail, FleetPorts } from "../../../../host/fleetTypes";
import type { SavedBoard } from "../types";

const LOOPBACK = ["localhost", "127.0.0.1", "[::1]"];
const RULE = "Only pages on localhost, 127.0.0.1 or [::1] can load here, without sign-in data, a “?” or a “#”.";

const portOf = ({ port, protocol }: { readonly port: string; readonly protocol: string }) => port || (protocol === "https:" ? "443" : "80");

/** A page from the app's own address could reach the app from inside this frame, so it never loads. */
const isOwn = (url: URL) => LOOPBACK.includes(location.hostname) && portOf(url) === portOf(location);

/** The checked address, or why it may not load. These rules keep the frame safe, so none of them may be loosened. */
export function readAddress(text: string): URL | string {
  const typed = text.trim();
  if (typed === "") return "Type an address such as localhost:5173.";
  const address = /^https?:\/\//i.test(typed) ? typed : `http://${typed}`;
  if (!URL.canParse(address)) return RULE;
  const url = new URL(address);
  if (!LOOPBACK.includes(url.hostname) || url.username || url.password || /[?#]/.test(address)) return RULE;
  return isOwn(url) ? "This is T3 Code’s own address, and it cannot load inside itself." : url;
}

export interface Way {
  readonly url: string;
  /** What the person should know about where it leads. */
  readonly note: string | null;
}

/** How this window reaches an address of that machine. Rejects with a text for the person. */
export async function wayTo(url: URL, machine: { readonly id: string; readonly name: string } | null, ports: FleetPorts | null): Promise<Way> {
  const direct: Way = { url: url.href, note: null };
  if (!machine) return direct;
  if (!ports) return { url: url.href, note: "In a browser this always means the computer in front of you." };
  try {
    if (await ports.sharesLoopback(machine.id)) return direct;
    const remote = Number(portOf(url));
    const known = (await ports.listPortForwards()).find(({ environmentId, remotePort }) => environmentId === machine.id && remotePort === remote);
    const { localPort } = known ?? (await ports.forwardPort(machine.id, remote));
    const forwarded = new URL(url);
    forwarded.hostname = "localhost";
    forwarded.port = String(localPort);
    if (isOwn(forwarded)) throw new Error("That port leads back to T3 Code itself.");
    return { url: forwarded.href, note: `Port ${remote} of ${machine.name} is port ${localPort} here.` };
  } catch (error) {
    const words = error instanceof Error ? error.message : String(error);
    if (words.includes("LoopbackTunnelSameMachineError")) return direct;
    throw new Error(words.includes("LoopbackTunnelUnavailableError") ? `${machine.name} cannot be reached now.` : words, { cause: error });
  }
}

/** The part of a long output that is read. A server says its address when it starts, and the newest start counts. */
const READ = 40_000;
const MOST = 6;
const ADDRESS = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{2,5})?(?:\/[\w./~%-]*)?/g;
const PORT = /(?:--port[= ]|\s-p[= ]?|\bPORT=)(\d{2,5})\b/g;

const textOf = (value: unknown) => (typeof value === "string" ? value : value ? JSON.stringify(value) : "").slice(-READ);

/** Newest first. */
function* mentioned(detail: FleetDetail): Generator<string> {
  for (const { item } of detail.projection.visibleTurnItems.toReversed()) {
    const said = [item.text, item.output, item.input].map(textOf).join("\n");
    yield* [...said.matchAll(ADDRESS)].map(([address]) => address).toReversed();
    if (item.type === "command_execution") yield* [...textOf(item.input).matchAll(PORT)].map(([, port]) => `http://localhost:${port}/`);
  }
}

/** What the thread mentioned, then what was opened there before. */
export function suggestions(detail: FleetDetail | null, recent: SavedBoard["recentPreviews"], machine: string | null) {
  const found = new Map<string, string>();
  const offer = (address: string, why: string) => {
    const url = readAddress(address);
    if (typeof url !== "string" && !found.has(url.href)) found.set(url.href, why);
  };
  for (const address of detail ? mentioned(detail) : []) {
    offer(address, "in this thread");
    // Reading a long thread to its start takes a while.
    if (found.size === MOST) break;
  }
  for (const { url, env } of recent) if (env === (machine ?? "local")) offer(url, "opened before");
  return [...found].slice(0, MOST).map(([url, why]) => ({ url, why }));
}

/** Port and path, which is all that differs between them. */
export function shortAddress(address: string): string {
  const url = new URL(address);
  return `:${portOf(url)}${url.pathname === "/" ? "" : url.pathname}`;
}
