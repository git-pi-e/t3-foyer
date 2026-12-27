import type { ThreadRef } from "../fleetTypes";

export const FleetChatView = (_props: { readonly thread: ThreadRef; readonly onLeave: () => void }) => (
  <p>Chats do not fit in cards in this build. Click the card’s title to open it.</p>
);
