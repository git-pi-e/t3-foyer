import { usePrimaryEnvironmentId } from "~/state/environments";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useAtomCommand } from "~/state/use-atom-command";

import type { FoyerSchedule, Loaded } from "./types";

function every(schedule: { readonly type: string; readonly everyMs?: number }): string {
  if (schedule.type === "once") return "Once";
  if (schedule.type === "webhook") return "On webhook";
  if (schedule.everyMs === undefined) return "At set times";
  const minutes = Math.round(schedule.everyMs / 60_000);
  if (minutes === 60) return "Every hour";
  if (minutes === 1_440) return "Every day";
  if (minutes % 1_440 === 0) return `Every ${minutes / 1_440} days`;
  return minutes % 60 === 0 ? `Every ${minutes / 60} hours` : `Every ${minutes} min`;
}

const time = (value: string | null) => (value === null ? null : Date.parse(value) || null);

/** Scheduled tasks on this machine. */
export function useSchedules(): Loaded<ReadonlyArray<FoyerSchedule>> {
  const environmentId = usePrimaryEnvironmentId();
  const query = useEnvironmentQuery(
    environmentId === null
      ? null
      : serverEnvironment.scheduledTasksLive({ environmentId, input: {} }),
  );
  return {
    data:
      query.data === null || environmentId === null
        ? null
        : query.data.tasks.map((task) => ({
            id: task.id,
            environmentId,
            projectRef: `${environmentId}:${task.projectId}`,
            title: task.title,
            enabled: task.enabled,
            nextRunAt: time(task.nextRunAt),
            lastRunAt: time(task.lastRunAt),
            lastStatus:
              "lastRunInProgress" in task && task.lastRunInProgress === true
                ? "running"
                : task.lastRunStatus,
            lastError: task.lastRunError,
            every: every(task.schedule),
          })),
    error: query.error,
    loading: query.isPending,
    refresh: query.refresh,
  };
}

export function useRunSchedule() {
  const run = useAtomCommand(serverEnvironment.runScheduledTaskNow, { reportFailure: false });
  type Request = Parameters<typeof run>[0];
  return async ({ environmentId, id }: FoyerSchedule) => {
    const result = await run({ environmentId, input: { id } } as Request);
    return result._tag === "Success";
  };
}
