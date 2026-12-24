// Joins the host's data with the user's settings for the features to read.
import { useFile, useLocalEnvironment } from "../host/files";
import { useNavigation } from "../host/navigation";
import { useProjects } from "../host/projects";
import { useThreads } from "../host/threads";
import type { FoyerProject, FoyerProjectMember, FoyerThread } from "../host/types";
import { toast } from "../ui/kit";
import { useConfig } from "./config";
import {
  activity,
  fill,
  parseMetrics,
  writableFolder,
  type Metrics,
  type ProjectActivity,
} from "./model";

export function useWorkspace(): {
  readonly threads: ReadonlyArray<FoyerThread>;
  readonly projects: ReadonlyArray<ProjectActivity>;
  readonly projectOf: (thread: FoyerThread) => FoyerProject | undefined;
} {
  const threads = useThreads();
  const projects = activity(useProjects(), threads);
  const byRef = new Map(
    projects.flatMap(({ project }) => project.members.map(({ ref }) => [ref, project] as const)),
  );
  return { threads, projects, projectOf: (thread) => byRef.get(thread.projectRef) };
}

/** The checkout a new thread should use: the last active one, then this machine's. */
export function memberFor(
  { project, threads }: ProjectActivity,
  localEnvironment: string | null,
): FoyerProjectMember {
  const recent = threads[0]?.projectRef;
  return (
    project.members.find(({ ref }) => ref === recent) ??
    project.members.find(({ environmentId }) => environmentId === localEnvironment) ??
    project.members[0]!
  );
}

export function useStartThread() {
  const navigation = useNavigation();
  const local = useLocalEnvironment();
  return async (target: ProjectActivity, prompt?: string) => {
    const result = await navigation.newThread(memberFor(target, local), prompt);
    if (result === "failed") toast(`Could not start a thread in ${target.project.title}.`);
    if (result !== "kept" || prompt === undefined) return;
    // The draft holds text the user typed, so the new prompt goes to the clipboard instead.
    const copied = await navigator.clipboard.writeText(prompt).then(
      () => true,
      () => false,
    );
    toast(
      copied
        ? "That draft already has your text. The new prompt is on your clipboard."
        : "That draft already has your text, so it was left as it is.",
    );
  };
}

export function useAskVault() {
  const { vault } = useConfig();
  const { projects } = useWorkspace();
  const local = useLocalEnvironment();
  const start = useStartThread();
  return async (question: string) => {
    const home = writableFolder(projects, local, vault.path)?.project.key;
    const target =
      projects.find(({ project }) => project.key === vault.askProject) ??
      projects.find(({ project }) => project.key === home) ??
      projects.find(({ project }) => project.scratch) ??
      projects[0];
    if (!target) {
      toast("Add a project to T3 Code first.");
      return;
    }
    await start(target, fill(vault.askPrompt, { vault: vault.path || "my notes", question }));
  };
}

export function useMetrics(): {
  readonly metrics: Metrics | null;
  readonly error: string | null;
  readonly refresh: () => void;
} {
  const { metricsFile } = useConfig().data;
  const local = useLocalEnvironment();
  const cut = metricsFile.lastIndexOf("/");
  const folder = metricsFile.slice(0, cut);
  const file = useFile(local, folder, cut > 0 ? metricsFile.slice(cut + 1) : null);
  if (metricsFile === "") return { metrics: null, error: null, refresh: file.refresh };
  if (file.error) return { metrics: null, error: file.error, refresh: file.refresh };
  if (!file.data) return { metrics: null, error: null, refresh: file.refresh };
  if (!file.data.exists) {
    return { metrics: null, error: `${metricsFile} does not exist.`, refresh: file.refresh };
  }
  try {
    return { metrics: parseMetrics(file.data.text), error: null, refresh: file.refresh };
  } catch (error) {
    return {
      metrics: null,
      error: error instanceof Error ? error.message : "The metrics file could not be read.",
      refresh: file.refresh,
    };
  }
}
