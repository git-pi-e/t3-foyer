import type { ComponentProps } from "react";

import type { ComposerPendingUserInputPanel } from "~/components/chat/ComposerPendingUserInputPanel";

import type { QuestionProps } from "../props";

export const check = (props: ComponentProps<typeof ComposerPendingUserInputPanel>): QuestionProps => props;
