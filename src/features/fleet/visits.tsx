import { createContext, useContext, type ComponentType } from "react";

/** True or false inside a Fleet card, and null in T3's own views. */
export const InUse = createContext<boolean | null>(null);

/**
 * T3 marks a thread as read while its chat is on screen.
 * A canvas shows many chats at once, so there it only counts while someone uses the chat.
 */
export function VisitGate({
  slotProps,
  Original,
}: {
  readonly slotProps: Record<string, unknown>;
  readonly Original: ComponentType<Record<string, unknown>>;
}) {
  return useContext(InUse) === false ? null : <Original {...slotProps} />;
}
