import type { ComponentProps } from "react";

import type { ChunkedMarkdown } from "~/components/files/ChunkedMarkdown";

import type { DocumentProps } from "../props";

export const check = (props: ComponentProps<typeof ChunkedMarkdown>): DocumentProps => props;
