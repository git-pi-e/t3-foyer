import { useRouter, useRouterState } from "@tanstack/react-router";

import { openCommandPalette } from "~/commandPaletteBus";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";

import type { FoyerView, Location, Navigation, StockPage } from "./types";

// Types come from the hooks themselves, because T3 moves its type files more often than its hooks.
type ProjectRef = Parameters<ReturnType<typeof useNewThreadHandler>>[0];

const STOCK_PATHS: Record<StockPage, string> = {
  schedules: "/settings/scheduled-tasks",
  usage: "/usage",
  pullRequests: "/pull-requests",
  issues: "/issues",
  workflows: "/workflows",
  settings: "/settings",
  providers: "/settings/providers",
};

function viewOf(state: unknown): FoyerView | null {
  const view = (state as { foyerView?: FoyerView } | undefined)?.foyerView;
  return view && typeof view.page === "string" ? view : null;
}

export function useLocation(): Location {
  const view = useRouterState({ select: (state) => viewOf(state.location.state) });
  const path = useRouterState({ select: (state) => state.location.pathname });
  return { view, path };
}

export function useNavigation(): Navigation {
  const router = useRouter();
  const startThread = useNewThreadHandler();
  const go = (path: string) => router.history.push(path);
  return {
    openThread: (environmentId, threadId) =>
      go(`/${encodeURIComponent(environmentId)}/${encodeURIComponent(threadId)}`),
    openHome: () => go("/"),
    openStock: (page) => go(STOCK_PATHS[page]),
    // The view lives in history state, so Back, Forward and reload all keep working.
    openView: (view) =>
      router.history.push(router.history.location.href, { foyerView: view } as never),
    closeView: () => router.history.push(router.history.location.href, {} as never),
    addProject: () => openCommandPalette({ open: "add-project" }),
    newThread: async (project, prompt) => {
      const { environmentId, projectId } = project;
      const opened = await startThread(
        { environmentId, projectId } as ProjectRef,
        prompt === undefined ? {} : { prompt },
      ).catch(() => null);
      if (opened === null) return "failed";
      if (prompt === undefined) return "opened";
      const draft = useComposerDraftStore.getState().getComposerDraft(opened.draftId);
      return draft?.prompt === prompt ? "seeded" : "kept";
    },
  };
}
