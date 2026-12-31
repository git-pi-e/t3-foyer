import { useEffect, useMemo, useRef } from "react";

import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";

import type { FoyerChanges } from "./types";

type EnvironmentId = Parameters<typeof vcsEnvironment.status>[0]["environmentId"];

/** Steps often come in bursts, and in a large repository each look takes Git a moment. */
const SETTLE = 700;
const APART = 2_500;

/**
 * The files Git sees a change in, or null until T3 has looked.
 * T3 looks by itself only now and then, so this asks again each time `step` changes.
 */
export function useChangedFiles(environmentId: string, folder: string, step: number): FoyerChanges | null {
  const id = environmentId as EnvironmentId;
  const { data } = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId: id, input: { cwd: folder, includeRemote: false, omitWorkingTreeFiles: false } }),
  );
  const look = useAtomCommand(vcsEnvironment.refreshLocalStatusForPicker, { reportFailure: false });
  const latest = useRef(look);
  latest.current = look;
  const asked = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    // One that waits already sees this step as well.
    if (timer.current !== null) return;
    timer.current = setTimeout(
      () => {
        timer.current = null;
        asked.current = Date.now();
        void latest.current({ environmentId: id, input: { cwd: folder } });
      },
      Math.max(SETTLE, asked.current + APART - Date.now()),
    );
  }, [id, folder, step]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  return useMemo(
    () =>
      data === null
        ? null
        : {
            repository: data.isRepo,
            folder: data.workingTree.rootPath ?? folder,
            files: data.workingTree.files.map(({ path, insertions, deletions }) => ({ path, added: insertions, removed: deletions })),
          },
    [data, folder],
  );
}
