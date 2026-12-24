import type { ComponentProps } from "react";

import type { SidebarThreadHeader } from "~/components/sidebar/SidebarThreadHeader";

import type { SidebarTopProps } from "../props";

export const check = (props: ComponentProps<typeof SidebarThreadHeader>): SidebarTopProps => props;
