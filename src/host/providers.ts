import { useEnvironmentProviders } from "~/state/environments";

import type { FoyerAgent } from "./types";

/** Enabled agents on every connected machine. */
export function useAgents(): ReadonlyArray<FoyerAgent> {
  const agents: FoyerAgent[] = [];
  for (const [environmentId, providers] of useEnvironmentProviders()) {
    for (const provider of providers) {
      if (!provider.enabled) continue;
      agents.push({
        key: `${environmentId}:${provider.instanceId}`,
        environmentId,
        id: provider.instanceId,
        name: provider.displayName ?? provider.driver,
        driver: provider.driver,
        ready: provider.installed && provider.status === "ready",
        detail: provider.version ?? (provider.installed ? "Installed" : "Not installed"),
      });
    }
  }
  return agents;
}
