import type { ComponentProps } from "react";

import type { SidebarChromeFooter } from "~/components/sidebar/SidebarChrome";

// Foyer reads none of its props, so the component only has to exist.
export const check = (props: ComponentProps<typeof SidebarChromeFooter>): unknown => props;
