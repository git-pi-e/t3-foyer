import type { ComponentProps } from "react";

import type { ComposerControlsBar } from "~/components/chat/ComposerControlsBar";

import type { ComposerBarProps } from "../props";

type Upstream = ComponentProps<typeof ComposerControlsBar>;

export const check = (props: Upstream): ComposerBarProps => props;

// Compare mode sends one selection or null, so both must stay valid values.
export const compare = (props: Upstream) => {
  props.onMultipleModelSelectionsChange([props.selectedModelSelection]);
  props.onMultipleModelSelectionsChange(null);
};
