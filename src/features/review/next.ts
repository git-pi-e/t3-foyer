// Goes to the next thread that waits for an answer.
import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { inbox, nextWaiting } from "../../core/model";
import { useLocation, useNavigation } from "../../host/navigation";
import type { FoyerThread } from "../../host/types";
import { toast, useNow } from "../../ui/kit";
import { useAsks } from "./asks";

export function useNextWaiting(): { readonly thread: FoyerThread | null; readonly go: () => void } {
  const { home } = useConfig();
  const { threads } = useWorkspace();
  const { path, view } = useLocation();
  const navigation = useNavigation();
  const now = useNow();
  const asks = useAsks(threads);
  const items = inbox(threads, home.days, now, asks);
  const [environmentId = "", id = ""] = path.split("/").filter(Boolean).map(decodeURIComponent);
  // A page of Foyer's lies over the thread that the address names.
  const current = view ? undefined : threads.find((thread) => thread.environmentId === environmentId && thread.id === id);
  const thread = nextWaiting(items, current?.key ?? "");
  return {
    thread,
    go: () => {
      if (thread) navigation.openThread(thread.environmentId, thread.id);
      else toast("Nothing else is waiting for you.");
    },
  };
}
