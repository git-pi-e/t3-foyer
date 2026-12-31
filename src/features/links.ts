// "Open in integrated browser" in the menu of a link leads to the profiles of T3's browser.
import { readConfig } from "../core/config";
import { openInProfile, withProfiles } from "../core/links";
import { browserProfiles, unrecorded } from "../host/browserProfiles";
import type { LinkMenuProps, OpenLinkProps } from "../slots/props";

type Props = Record<string, unknown>;

export function patchLinkMenu(slotProps: Props): Props {
  if (!readConfig().features.linkProfiles) return slotProps;
  return withProfiles(slotProps as unknown as LinkMenuProps, browserProfiles) as unknown as Props;
}

export const openLink = (original: (props: Props) => unknown, slotProps: Props): unknown =>
  openInProfile(async (props) => original(props as unknown as Props), slotProps as unknown as OpenLinkProps, unrecorded);
