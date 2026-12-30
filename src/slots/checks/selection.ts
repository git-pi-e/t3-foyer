import type { ComponentProps } from "react";

import type { AssistantSelectionMenu } from "~/components/chat/AssistantSelectionMenu";

import type { SelectionProps } from "../props";

export const check = (props: ComponentProps<typeof AssistantSelectionMenu>): SelectionProps => props;
