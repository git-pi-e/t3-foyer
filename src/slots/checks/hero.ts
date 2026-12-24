import type { ComponentProps } from "react";

import type { DraftHeroHeadline } from "~/components/chat/DraftHeroHeadline";

import type { HeroProps } from "../props";

export const check = (props: ComponentProps<typeof DraftHeroHeadline>): HeroProps => props;
