import {
  HTML_RENDER_FULLSCREEN_PARAM,
  htmlRenderFileName,
} from "@t3tools/shared/htmlRender";
import { htmlRenderFromToolItem } from "@t3tools/shared/toolOutput";
import * as DateTime from "effect/DateTime";
import { useMemo, useRef, useState } from "react";

import { useOpenAssetUrlState } from "~/assets/openAssetUrl";
import { HtmlRenderDialog } from "~/components/chat/HtmlRenderDialog";
import { useRightPanelStore } from "~/rightPanelStore";
import { useQuietThreadVisibleTurnItems } from "~/state/entities";

import type { FoyerArtifact, FoyerThreadRef } from "./types";

type ThreadRef = NonNullable<Parameters<typeof useQuietThreadVisibleTurnItems>[0]>;
type Item = ReturnType<typeof useQuietThreadVisibleTurnItems>[number]["item"];
type Page = NonNullable<ReturnType<typeof htmlRenderFromToolItem>>;

const refOf = ({ environmentId, id }: FoyerThreadRef) => ({ environmentId, threadId: id }) as ThreadRef;
const nameOf = (path: string) => path.split(/[\\/]/).at(-1) ?? path;

const fileArtifact = (path: string, at: number, label = nameOf(path)): FoyerArtifact => ({
  key: `file:${path}`,
  kind: "file",
  label,
  detail: label === nameOf(path) ? "HTML file" : nameOf(path),
  at,
  url: "",
  path,
  source: null,
});

/** Things made to be looked at. The files an agent merely edited belong to the activity panel. */
function artifactsOf(item: Item): ReadonlyArray<FoyerArtifact> {
  if (item.status !== "completed") return [];
  const at = item.completedAt ? DateTime.toEpochMillis(item.completedAt) : 0;
  if (item.type === "file_change") {
    const changes = item.changes ?? [{ path: item.fileName, operation: item.operation ?? "" }];
    // An existing HTML file that was edited is source code far more often than a finished page.
    // Some agents write a whole file without saying whether it is new, and those count as made.
    return changes
      .filter(({ operation, path }) => /^(add|create|write)?$/i.test(operation) && /\.html?$/i.test(path))
      .map(({ path }) => fileArtifact(path, at));
  }
  if (item.type === "proposed_plan") {
    const label = /^#+\s*(.+)$/m.exec(item.markdown)?.[1] ?? "Plan";
    return [
      { key: `plan:${item.planId}`, kind: "plan", label, detail: "Proposed plan", at, url: "", path: "", source: null },
    ];
  }
  if (item.type !== "dynamic_tool") return [];
  const page = htmlRenderFromToolItem(item);
  if (page) {
    return [
      {
        key: `page:${page.attachmentId}`,
        kind: "page",
        label: page.title,
        detail: "Page",
        at,
        url: "",
        path: "",
        source: page,
      },
    ];
  }
  // Claude's own tool publishes a file, and T3 keeps the file's path but not the address it got.
  if (item.toolName === "Artifact") {
    const { file_path: path, title } = (item.input ?? {}) as Record<string, unknown>;
    if (typeof path === "string") {
      return [fileArtifact(path, at, typeof title === "string" && title !== "" ? title : undefined)];
    }
  }
  return [];
}

const NONE: ReadonlyArray<FoyerArtifact> = [];

// T3 hands out a new list for every piece of a streaming reply, many times a second, with the same finished items in it.
const made = new WeakMap<Item, ReadonlyArray<FoyerArtifact>>();

function madeBy(item: Item): ReadonlyArray<FoyerArtifact> {
  let found = made.get(item);
  if (!found) {
    found = artifactsOf(item);
    made.set(item, found);
  }
  return found;
}

/** What the loaded part of a thread produced, newest first. */
export function useArtifacts(thread: FoyerThreadRef | null): ReadonlyArray<FoyerArtifact> {
  const rows = useQuietThreadVisibleTurnItems(thread === null ? null : refOf(thread));
  const last = useRef<ReadonlyArray<FoyerArtifact>>(NONE);
  return useMemo(() => {
    const found = new Map<string, FoyerArtifact>();
    for (let at = rows.length - 1; at >= 0; at -= 1) {
      for (const artifact of madeBy(rows[at]!.item)) {
        if (!found.has(artifact.key)) found.set(artifact.key, artifact);
      }
    }
    const next = found.size === 0 ? NONE : [...found.values()];
    // The same artifacts are the same list, so what shows them is not drawn again while a reply streams.
    if (next.length === last.current.length && next.every((artifact, index) => artifact === last.current[index])) return last.current;
    last.current = next;
    return next;
  }, [rows]);
}

/** Opens an HTML file as a page in T3's own panel. */
export function useOpenArtifactFile() {
  return (thread: FoyerThreadRef, path: string) => useRightPanelStore.getState().openFile(refOf(thread), path);
}

/** A published page in T3's own full-screen viewer, which also gives it the active theme. */
export function ArtifactPage({
  thread,
  artifact,
  onClose,
}: {
  readonly thread: FoyerThreadRef;
  readonly artifact: FoyerArtifact;
  readonly onClose: () => void;
}) {
  const page = artifact.source as Page;
  const ref = refOf(thread);
  const { assetUrl } = useOpenAssetUrlState(ref.environmentId, {
    _tag: "attachment",
    attachmentId: page.attachmentId,
    fileName: htmlRenderFileName(page.title),
    mimeType: "text/html",
    disposition: "inline",
  });
  // T3 renews the address now and then, which would load an open page again.
  const [src, setSrc] = useState<string | null>(null);
  if (src === null && assetUrl._tag === "Success") {
    const url = new URL(assetUrl.url, window.location.href);
    url.searchParams.set(HTML_RENDER_FULLSCREEN_PARAM, "");
    setSrc(url.href);
  }
  return src === null ? null : (
    <HtmlRenderDialog src={src} htmlRender={page} threadRef={ref} onClose={onClose} />
  );
}
