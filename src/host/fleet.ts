// The canvas itself: threads, projects and machines, and moving T3's window to a thread.
import { runAtomCommand } from "@t3tools/client-runtime/state/runtime";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import { useRouter } from "@tanstack/react-router";
import { useMemo } from "react";

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentSummaries } from "~/state/presentation";
import { environmentProjects } from "~/state/projects";
import { serverEnvironment } from "~/state/server";
import { environmentThreadDetails, environmentThreadShells, threadFamilies } from "~/state/threads";

import type { FleetCore, FleetMachine, FleetProject, FleetRouter, FleetServer, FleetThread } from "./fleetTypes";

type Readable<A> = Parameters<typeof appAtomRegistry.get<A>>[0];
type Server = Parameters<typeof serverEnvironment.configValueAtom>[0];

export function fleetCore(): FleetCore | null {
  return {
    store: appAtomRegistry,
    machines: {
      environmentsAtom: environmentSummaries.environmentsAtom satisfies Readable<ReadonlyArray<FleetMachine>>,
    },
    projects: { projectsAtom: environmentProjects.projectsAtom satisfies Readable<ReadonlyArray<FleetProject>> },
    threads: {
      visibleThreadShellsAtom: environmentThreadShells.visibleThreadShellsAtom satisfies Readable<
        ReadonlyArray<FleetThread>
      >,
    },
    detail: { threadAtom: environmentThreadDetails.threadAtom },
    families: { mount: threadFamilies.mount },
    config: {
      configValueAtom: serverEnvironment.configValueAtom satisfies (id: Server) => Readable<FleetServer | null>,
      liveHostResources: serverEnvironment.liveHostResources,
      usageSummary: serverEnvironment.usageSummary,
    },
    status: resolveThreadListStatus,
    run: runAtomCommand,
  };
}

export function useFleetRouter(): FleetRouter {
  const router = useRouter();
  return useMemo(() => {
    // Quick view borrows T3's window and gives it back. Foyer's own page is part of what it gives back.
    let borrowed: { readonly href: string; readonly state: object } | null = null;
    return {
      get state() {
        return router.state;
      },
      navigate: async (place) => {
        if ("href" in place) {
          const state = borrowed?.href === place.href ? borrowed.state : {};
          borrowed = null;
          if (place.replace) router.history.replace(place.href, state as never);
          else router.history.push(place.href, state as never);
          return;
        }
        const { href, state } = router.state.location;
        if ("replace" in place && place.replace) borrowed ??= { href, state };
        else borrowed = null;
        await router.navigate(place as Parameters<typeof router.navigate>[0]);
      },
    };
  }, [router]);
}
