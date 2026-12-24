import type { ComponentProps } from "react";

import type { AppSidebarLayout } from "~/components/AppSidebarLayout";

import type { LayoutProps } from "../props";

export const check = (props: ComponentProps<typeof AppSidebarLayout>): LayoutProps => props;
