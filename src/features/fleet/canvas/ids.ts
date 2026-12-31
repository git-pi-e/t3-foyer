// The names of things on the board. They are saved, and drawings point at them, so none may ever be spelled differently.
import type { ThreadRef } from "../../../host/fleetTypes";
import type { ItemId } from "./types";

export const cardId = ({ environmentId, threadId }: ThreadRef): ItemId => JSON.stringify([environmentId, threadId]);

/** A subagent that has no thread of its own. */
export const bareId = ({ environmentId, threadId }: ThreadRef, subagent: string): ItemId => JSON.stringify([environmentId, [threadId, subagent]]);

export const projectId = (machine: string, project: string): ItemId => JSON.stringify([machine, project]);

/** The two parts of a card's or a project's id, or null for a tile, a machine and any other text. */
export function partsOf(id: ItemId): readonly [machine: string, rest: string | readonly [string, string]] | null {
  if (!id.startsWith("[")) return null;
  try {
    const parts: unknown = JSON.parse(id);
    if (!Array.isArray(parts) || parts.length < 2 || typeof parts[0] !== "string") return null;
    const [machine, rest] = parts as [string, unknown];
    if (typeof rest === "string") return [machine, rest];
    return Array.isArray(rest) && typeof rest[0] === "string" && typeof rest[1] === "string" ? [machine, [rest[0], rest[1]]] : null;
  } catch {
    return null;
  }
}
