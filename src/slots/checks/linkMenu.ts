import type { showExternalLinkContextMenu } from "~/components/chat/externalLinkContextMenu";

import type { LinkMenuProps } from "../props";

type Given = Parameters<typeof showExternalLinkContextMenu>[0];
type Item = Parameters<Given["showContextMenu"]>[0][number];

export const check = (props: Given): LinkMenuProps => props;
// The entry has to keep its name, and T3's menu has to open a second one beside it.
export const entry: Item = { id: "open-in-preview", label: "", children: [{ id: "open-in-preview", label: "" }] };
