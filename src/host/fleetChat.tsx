// T3's own chat inside a Fleet card.
import { lazy, Suspense, type ComponentProps } from "react";

import { BackgroundThreadContext } from "~/components/chat/backgroundThread";
import type SideThreadPane from "~/components/chat/SideThreadPane";
import { ComposerHandleContext } from "~/composerHandleContext";

import type { ThreadRef } from "./fleetTypes";

const ChatView = lazy(() => import("~/components/ChatView"));

type Panel = NonNullable<ComponentProps<typeof SideThreadPane>["parentPanel"]>;

/** Set up the way T3 embeds a side chat: a guest that leaves the window's shortcuts and composer alone. */
export function FleetChatView({
  thread,
  onLeave,
}: {
  readonly thread: ThreadRef;
  /** Opens the thread in T3's window, for the things an embedded chat has no room for. */
  readonly onLeave: () => void;
}) {
  const { environmentId, threadId } = thread as Panel["hostRef"];
  const panel: Panel = { hostRef: { environmentId, threadId }, openToolDiff: onLeave, runShellCommand: onLeave };
  return (
    <BackgroundThreadContext value>
      <ComposerHandleContext value={null}>
        <Suspense fallback={null}>
          <ChatView environmentId={environmentId} threadId={threadId} routeKind="server" embedded={panel} />
        </Suspense>
      </ComposerHandleContext>
    </BackgroundThreadContext>
  );
}
