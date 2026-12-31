import type { openUrlInPreview } from "~/browser/openFileInPreview";

import type { OpenLinkProps } from "../props";

type Given = Parameters<typeof openUrlInPreview<unknown>>[0];

export const check = (props: Given): OpenLinkProps => props;
export const takesProfile = (props: Given, profileId: string): Given => ({ ...props, profileId });
