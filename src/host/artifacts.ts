import { useQuietThreadVisibleTurnItems } from "~/state/entities";

import type { FoyerArtifact } from "./types";

type ThreadRef = Parameters<typeof useQuietThreadVisibleTurnItems>[0];
type Item = ReturnType<typeof useQuietThreadVisibleTurnItems>[number]["item"];

function artifactsOf(item: Item): ReadonlyArray<FoyerArtifact> {
  if (item.type === "file_change") {
    const files = item.changes?.map(({ path }) => path) ?? [item.fileName];
    return files.map((path) => ({
      key: `file:${path}`,
      kind: "file",
      label: path.split("/").at(-1) ?? path,
      detail: path,
      url: "",
    }));
  }
  if (item.type === "proposed_plan") {
    const label = /^#+\s*(.+)$/m.exec(item.markdown)?.[1] ?? "Plan";
    return [{ key: `plan:${item.planId}`, kind: "plan", label, detail: "Proposed plan", url: "" }];
  }
  if (item.type === "dynamic_tool" && /(^|[_/.])html_render$/.test(item.toolName ?? "")) {
    const input = item.input as { readonly title?: unknown } | null | undefined;
    const label = typeof input?.title === "string" ? input.title : "Page";
    return [{ key: `page:${item.id}`, kind: "page", label, detail: "Rendered page", url: "" }];
  }
  return [];
}

/** What the loaded part of a thread produced, newest first. */
export function useArtifacts(
  thread: { readonly environmentId: string; readonly id: string } | null,
): ReadonlyArray<FoyerArtifact> {
  const rows = useQuietThreadVisibleTurnItems(
    thread === null
      ? null
      : ({ environmentId: thread.environmentId, threadId: thread.id } as ThreadRef),
  );
  const found = new Map<string, FoyerArtifact>();
  for (const { item } of rows.toReversed()) {
    for (const artifact of artifactsOf(item)) {
      if (!found.has(artifact.key)) found.set(artifact.key, artifact);
    }
  }
  return [...found.values()];
}
