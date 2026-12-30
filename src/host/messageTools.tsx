import { resolveUserMessagePresentation } from "@t3tools/client-runtime/user-message";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { use } from "react";

import { TimelineRowCtx } from "~/components/chat/timelineRowContext";
import { Button } from "~/components/ui/button";
import { readThreadTurnItems, useThreadShell } from "~/state/entities";

import type { MessageAuthor } from "../core/saved";
import type { FoyerThreadPlace, FoyerThreadRef, MessageButtonComponent } from "./types";

type Ref = Parameters<typeof readThreadTurnItems>[0];

/** The thread that the message around the caller belongs to, or null where T3 only shows a thread to a guest. */
export function useMessageThread(): FoyerThreadRef | null {
  const ref = use(TimelineRowCtx)?.threadRef;
  return ref ? { environmentId: ref.environmentId, id: ref.threadId } : null;
}

/** Any thread, also a subagent or a side chat, which Foyer's lists leave out. */
export function useThreadPlace({ environmentId, id }: FoyerThreadRef): FoyerThreadPlace | null {
  const shell = useThreadShell({ environmentId, threadId: id } as Ref);
  return shell
    ? { projectRef: `${shell.environmentId}:${shell.projectId}`, title: shell.title.trim() || "Untitled thread" }
    : null;
}

/** Who wrote a message on screen. */
export function authorOf({ environmentId, id }: FoyerThreadRef, messageId: string): MessageAuthor {
  for (const { item } of readThreadTurnItems({ environmentId, threadId: id } as Ref)) {
    if (item.type === "assistant_message" && item.messageId === messageId) return "agent";
    if (item.type !== "user_message" || item.messageId !== messageId) continue;
    const { attribution } = resolveUserMessagePresentation({ ...item, role: "user" });
    return attribution === null ? "you" : attribution === "agent" ? "agent" : "other";
  }
  return "other";
}

/** A message as T3 shows it, with the names of its files and not their addresses. Empty when it has no words. */
export function shownText(text: string): string {
  return replaceComposerContextReferences(text, () => "").trim() === ""
    ? ""
    : replaceComposerContextReferences(text, ({ label }) => label);
}

/** T3's own button, as it stands under each message, or with words as in its bar for selected text. */
export const MessageButton: MessageButtonComponent = ({ label, inWords = false, children, ...rest }) => (
  <Button
    type="button"
    size={inWords ? "sm" : "xs"}
    variant={inWords ? "ghost" : "ghost-muted"}
    aria-label={label}
    title={inWords ? undefined : label}
    {...rest}
  >
    {children}
    {inWords ? label : null}
  </Button>
);
