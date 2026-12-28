import { recallCheckoutIsRepo } from "~/components/ChatView.logic";

/** Whether a folder is under Git, as T3 last saw it, or null when T3 has not looked yet. */
export function isRepository(environmentId: string, folder: string | null): boolean | null {
  return recallCheckoutIsRepo(environmentId as Parameters<typeof recallCheckoutIsRepo>[0], folder) ?? null;
}
