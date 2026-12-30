import type { MessageAuthor } from "../../core/saved";
import type { FoyerThreadPlace, FoyerThreadRef, MessageButtonComponent } from "../types";

export const useMessageThread = (): FoyerThreadRef | null => null;
export const useThreadPlace = (_thread: FoyerThreadRef): FoyerThreadPlace | null => null;
export const authorOf = (_thread: FoyerThreadRef, _messageId: string): MessageAuthor => "other";
export const shownText = (_text: string): string => "";
export const MessageButton: MessageButtonComponent = () => null;
