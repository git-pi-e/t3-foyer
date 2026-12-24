import type { ComponentProps } from "react";

import type { ChatHeader } from "~/components/chat/ChatHeader";

import type { HeaderProps } from "../props";

export const check = (props: ComponentProps<typeof ChatHeader>): HeaderProps => props;
