import { turnItemDetailRevision } from "@t3tools/client-runtime/work-log/item-detail";
import {
  isAtomCommandInterrupted,
  isAtomCommandOutcomeUnknown,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { ProjectWriteFileError } from "@t3tools/contracts/project";
import { fileContentRevision } from "@t3tools/shared/fileContentRevision";
import * as DateTime from "effect/DateTime";
import * as Schema from "effect/Schema";
import { useMemo } from "react";

import {
  confirmProjectFileQueryData,
  getProjectFileQueryAtom,
  getUnsavedProjectFile,
  setProjectFileQueryData,
} from "~/components/files/projectFilesQueryState";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { useQuietThreadVisibleTurnItems } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useTurnItemDetail } from "~/state/queries";
import { useAtomCommand } from "~/state/use-atom-command";

import type { FoyerEdit, FoyerSaved, FoyerThreadRef } from "./types";

type Row = ReturnType<typeof useQuietThreadVisibleTurnItems>[number];
type Target = NonNullable<Parameters<typeof useTurnItemDetail>[0]>;
type WriteInput = Parameters<ReturnType<typeof useAtomCommand<unknown, unknown, never>>>[0];

function editOf({ item, sourceThreadId, sourceItemId }: Row): FoyerEdit[] {
  if (item.type !== "file_change" || item.status !== "completed") return [];
  const paths = item.changes?.length ? item.changes.map(({ path }) => path) : [item.fileName];
  return [
    {
      id: sourceItemId,
      threadId: sourceThreadId,
      revision: turnItemDetailRevision(item as Parameters<typeof turnItemDetailRevision>[0]),
      at: item.completedAt ? DateTime.toEpochMillis(item.completedAt) : 0,
      paths,
    },
  ];
}

/** The finished file edits in the part of a thread that T3 has loaded, oldest first. */
export function useEdits({ environmentId, id }: FoyerThreadRef): ReadonlyArray<FoyerEdit> {
  const rows = useQuietThreadVisibleTurnItems({ environmentId, threadId: id } as Parameters<
    typeof useQuietThreadVisibleTurnItems
  >[0]);
  return useMemo(() => rows.flatMap(editOf), [rows]);
}

/** One edit as a unified diff. T3 sends it on request, because the thread itself leaves it out. */
export function useEditDiff(environmentId: string, { id, threadId, revision }: FoyerEdit): string | null {
  const { data } = useTurnItemDetail({ environmentId, threadId, itemId: id, revision } as Target);
  const item = data?.item;
  return item?.type === "file_change" ? (item.diffStr ?? "") : null;
}

const isWriteError = Schema.is(ProjectWriteFileError);

/** Saves a file only if it still holds `before`, so nothing an agent wrote in between is lost. */
export function useReplaceText() {
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  return async (environmentId: string, root: string, path: string, before: string, after: string): Promise<FoyerSaved> => {
    const file = [environmentId as Parameters<typeof getProjectFileQueryAtom>[0], root, path] as const;
    // Someone is typing in this file. Their text goes to the disk by itself in a moment.
    if (getUnsavedProjectFile(...file) !== null) return "busy";
    const result = await write({
      environmentId,
      input: { cwd: root, relativePath: path, contents: after, ifRevisions: [fileContentRevision(before)] },
    } as unknown as WriteInput & Parameters<typeof write>[0]);
    if (result._tag !== "Success") {
      // Shows what is in the file now, so the next try starts from that.
      appAtomRegistry.refresh(getProjectFileQueryAtom(...file));
      if (isAtomCommandInterrupted(result) || isAtomCommandOutcomeUnknown(result)) return "unknown";
      const error = squashAtomCommandFailure(result);
      return isWriteError(error) && error.failure === "changed_on_disk" ? "changed" : "refused";
    }
    // T3 keeps the text it has loaded until it hears of a save.
    // Text typed since then was typed over the old version, so T3 has to ask about it when it saves.
    if (getUnsavedProjectFile(...file) === null) {
      setProjectFileQueryData(...file, after, before);
      confirmProjectFileQueryData(...file, after);
    }
    return "saved";
  };
}
