import { useSidebarProjectGroups } from "~/hooks/useSidebarProjectGroups";
import { useAllEnvironmentProjectSnapshotsReady } from "~/state/entities";
import { useThreadSelectionStore } from "~/threadSelectionStore";
import { useUiStateStore } from "~/uiStateStore";

import type { FoyerProjectFilter } from "./types";

/** T3's own filter over its thread list. T3 stores it, and its notifications follow it as well. */
export function useProjectFilter(): FoyerProjectFilter | null {
  const machines = useUiStateStore((store) => store.sidebarExcludedEnvironmentIds);
  const hidden: ReadonlyArray<string> = machines;
  const groups = useSidebarProjectGroups();
  const keys = useUiStateStore((store) => store.sidebarProjectScopeKeys);
  const setKeys = useUiStateStore((store) => store.setSidebarProjectScopeKeys);
  const ready = useAllEnvironmentProjectSnapshotsReady();
  return {
    keys,
    ready,
    hidden,
    set: (next) => {
      // T3 does the same, or rows that are hidden now would still be dragged along with the next one.
      useThreadSelectionStore.getState().clearSelection();
      setKeys(next);
    },
    groups: groups.map(({ projectKey, memberProjects }) => ({
      key: projectKey,
      refs: memberProjects.map(({ environmentId, id }) => `${environmentId}:${id}`),
      // One copy has to be both open and on a machine that shows. It can be archived on one and hidden on the other.
      listed: memberProjects.some(({ environmentId, archivedAt }) => archivedAt == null && !hidden.includes(environmentId)),
    })),
  };
}
