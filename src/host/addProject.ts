import { useParams, useRouter } from "@tanstack/react-router";
import { useEffect, useSyncExternalStore } from "react";

import { openCommandPalette } from "~/commandPaletteBus";
import { useCommandPaletteStore } from "~/commandPaletteStore";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useThreadShell } from "~/state/entities";

import type { FoyerAddProject } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useThreadShell>[0]>;
type DraftId = Parameters<ReturnType<typeof useComposerDraftStore.getState>["getDraftSession"]>[0];

const isInDialog = ({ open, openIntent }: ReturnType<typeof useCommandPaletteStore.getState>) => open && openIntent?.kind === "add-project";

// T3 goes to a finished project first and closes the dialog after that. For everything else in the dialog it closes first.
let hasLanded = false;
const listeners = new Set<() => void>();
function setLanded(next: boolean) {
  hasLanded = next;
  for (const listener of listeners) listener();
}

/** T3's own dialog for a project from a folder, a new folder or a Git address. T3 opens the project when it is done. */
export function useAddProject(): FoyerAddProject | null {
  const router = useRouter();
  const isOpen = useCommandPaletteStore(isInDialog);
  const landed = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => hasLanded,
  );
  useEffect(
    () =>
      // Also sent for the page that is on screen already, which a change of address would miss.
      router.subscribe("onBeforeLoad", ({ fromLocation, toLocation, hrefChanged }) => {
        // T3 can also swap a page by itself while the dialog is open, such as a draft for its thread. The place in the history stays the same then.
        const isSwap = hrefChanged && fromLocation?.state.__TSR_index === toLocation.state.__TSR_index;
        if (!isSwap && isInDialog(useCommandPaletteStore.getState())) setLanded(true);
      }),
    [router],
  );
  const { environmentId, threadId, draftId } = useParams({ strict: false }) as Record<string, string | undefined>;
  const thread = useThreadShell(environmentId && threadId ? ({ environmentId, threadId } as ThreadRef) : null);
  const draft = useComposerDraftStore((store) => {
    const session = draftId ? store.getDraftSession(draftId as DraftId) : null;
    return session ? `${session.environmentId}:${session.projectId}` : null;
  });
  return {
    isOpen,
    hasLanded: landed,
    shown: draft ?? (thread ? `${thread.environmentId}:${thread.projectId}` : null),
    open: () => {
      setLanded(false);
      openCommandPalette({ open: "add-project" });
    },
  };
}
