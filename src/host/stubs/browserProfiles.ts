import type { BrowserProfile } from "../types";

export async function browserProfiles(): Promise<ReadonlyArray<BrowserProfile>> {
  return [];
}

export function unrecorded(result: unknown): unknown {
  return result;
}
