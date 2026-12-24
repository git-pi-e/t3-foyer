import { usePrimaryEnvironmentId } from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import type { FoyerEntry, FoyerFile, Loaded } from "./types";

type EnvironmentId = NonNullable<ReturnType<typeof usePrimaryEnvironmentId>>;

export function useLocalEnvironment(): string | null {
  return usePrimaryEnvironmentId();
}

/** One level of a folder. An empty `folder` is the root itself. */
export function useFolder(
  environmentId: string | null,
  root: string,
  folder: string | null,
): Loaded<ReadonlyArray<FoyerEntry>> {
  const query = useEnvironmentQuery(
    environmentId === null || root === "" || folder === null
      ? null
      : projectEnvironment.listEntries({
          environmentId: environmentId as EnvironmentId,
          input: { cwd: root, directoryPath: folder },
        }),
  );
  return {
    data:
      query.data === null
        ? null
        : query.data.entries.map((entry) => ({
            path: entry.path,
            name: entry.path.split("/").filter(Boolean).at(-1) ?? entry.path,
            folder: entry.kind === "directory",
          })),
    error: query.error,
    loading: query.isPending,
    refresh: query.refresh,
  };
}

/** A missing file reads as empty text with `exists` false. */
export function useFile(
  environmentId: string | null,
  root: string,
  path: string | null,
): Loaded<FoyerFile> {
  const query = useEnvironmentQuery(
    environmentId === null || root === "" || path === null
      ? null
      : projectEnvironment.readFile({
          environmentId: environmentId as EnvironmentId,
          input: { cwd: root, relativePath: path, allowMissing: true },
        }),
  );
  return {
    data:
      query.data === null
        ? null
        : {
            text: query.data.contents,
            exists: query.data.exists !== false,
            truncated: query.data.truncated,
          },
    error: query.error,
    loading: query.isPending,
    refresh: query.refresh,
  };
}

export function useWriteFile() {
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  return async (environmentId: string, root: string, path: string, contents: string) => {
    const result = await write({
      environmentId: environmentId as EnvironmentId,
      input: { cwd: root, relativePath: path, contents },
    });
    return result._tag === "Success";
  };
}
