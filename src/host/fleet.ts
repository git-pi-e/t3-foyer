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

import type {
  FleetCore,
  FleetDetail,
  FleetMachine,
  FleetProject,
  FleetResources,
  FleetResult,
  FleetRouter,
  FleetServer,
  FleetThread,
} from "./fleetTypes";

type Readable<A> = Parameters<typeof appAtomRegistry.get<A>>[0];
type Server = Parameters<typeof serverEnvironment.configValueAtom>[0];
type Thread = Parameters<typeof environmentThreadDetails.threadAtom>[0];
type Machine = Parameters<typeof serverEnvironment.liveHostResources>[0];

/** T3 marks its ids with types of their own. The canvas reads them as plain text and hands them back unchanged. */
const plain = <A>(value: unknown) => value as A;

export function fleetCore(): FleetCore | null {
  const { threadAtom } = environmentThreadDetails;
  const { configValueAtom, liveHostResources } = serverEnvironment;
  threadAtom satisfies (ref: Thread) => Readable<FleetDetail | null>;
  configValueAtom satisfies (id: Server) => Readable<FleetServer | null>;
  liveHostResources satisfies (target: Machine) => Readable<FleetResult<FleetResources>>;
  return {
    store: plain(appAtomRegistry),
    machines: {
      environmentsAtom: environmentSummaries.environmentsAtom satisfies Readable<ReadonlyArray<FleetMachine>>,
    },
    projects: { projectsAtom: environmentProjects.projectsAtom satisfies Readable<ReadonlyArray<FleetProject>> },
    threads: {
      visibleThreadShellsAtom: environmentThreadShells.visibleThreadShellsAtom satisfies Readable<
        ReadonlyArray<FleetThread>
      >,
    },
    detail: { threadAtom: plain(threadAtom) },
    families: { mount: plain(threadFamilies.mount) },
    config: {
      configValueAtom: plain(configValueAtom),
      liveHostResources: plain(liveHostResources),
    },
    status: plain(resolveThreadListStatus),
    run: plain(runAtomCommand),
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
