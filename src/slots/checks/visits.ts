import type { ComponentProps } from "react";

import type { ThreadVisitWatermark } from "~/components/chat/ThreadVisitWatermark";

// Foyer passes its props on unread, so the component only has to exist and draw nothing itself.
export const check = (props: ComponentProps<typeof ThreadVisitWatermark>): unknown => props;
export const drawsNothing = (element: ReturnType<typeof ThreadVisitWatermark>): null => element;
