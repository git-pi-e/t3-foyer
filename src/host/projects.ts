import { useProjects as useUpstreamProjects } from "~/state/entities";

import { lastOf } from "../core/once";
import type { FoyerProject, FoyerProjectMember } from "./types";

type Upstream = ReturnType<typeof useUpstreamProjects>[number];

const refOf = (project: Upstream) => `${project.environmentId}:${project.id}`;

function keyOf(project: Upstream): string {
  const identity = project.repositoryIdentity;
  return identity
    ? `repo:${identity.origin?.canonicalKey ?? identity.canonicalKey}`
    : refOf(project);
}

// T3 hands out the same list until a project changes, so everyone who asks in between gets the same groups.
const grouped = lastOf((upstream: ReadonlyArray<Upstream>): ReadonlyArray<FoyerProject> => {
  const groups = new Map<string, FoyerProject>();
  for (const project of upstream) {
    if (project.archivedAt != null) continue;
    const key = keyOf(project);
    const pinned = project.pinnedAt != null;
    const member: FoyerProjectMember = {
      ref: refOf(project),
      environmentId: project.environmentId,
      projectId: project.id,
      root: project.workspaceRoot,
    };
    const group = groups.get(key);
    groups.set(
      key,
      group
        ? { ...group, members: [...group.members, member], pinned: group.pinned || pinned }
        : {
            key,
            title: project.title,
            pinned,
            scratch: project.isScratch === true,
            updatedAt: Date.parse(project.updatedAt) || 0,
            members: [member],
            webUrl: project.repositoryIdentity?.webUrl ?? "",
            source: project,
          },
    );
  }
  return [...groups.values()];
});

/** Projects grouped across machines by repository. Archived ones stay out. */
export function useProjects(): ReadonlyArray<FoyerProject> {
  return grouped(useUpstreamProjects());
}
