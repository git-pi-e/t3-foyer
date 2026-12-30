import type { ComponentProps } from "react";

import type { MessageCopyButton } from "~/components/chat/MessageCopyButton";

import type { MessageProps } from "../props";

export const check = (props: ComponentProps<typeof MessageCopyButton>): MessageProps => props;
