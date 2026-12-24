import type { ComponentProps } from "react";

import type { ChatComposer } from "~/components/chat/ChatComposer";

import type { ComposerProps } from "../props";

export const check = (props: ComponentProps<typeof ChatComposer>): ComposerProps => props;
