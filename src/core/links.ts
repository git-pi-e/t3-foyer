// The menu of a link offers the profiles of T3's browser, and the one that is picked opens the link.
import type { BrowserProfile } from "../host/types";
import type { LinkMenuProps, OpenLinkProps } from "../slots/props";

/** What T3 calls its own entry. The check in src/slots/checks/linkMenu.ts holds it to that. */
export const OPEN = "open-in-preview";

/** T3 opens the link by itself, right after the menu closes. This holds the profile for that one moment. */
let picked: BrowserProfile | null = null;

export function withProfiles(props: LinkMenuProps, readProfiles: () => Promise<ReadonlyArray<BrowserProfile>>): LinkMenuProps {
  let profile: BrowserProfile | null = null;
  return {
    ...props,
    showContextMenu: async (items, position) => {
      const profiles = items.some(({ id }) => id === OPEN) ? await readProfiles().catch(() => []) : [];
      if (profiles.length < 2) return props.showContextMenu(items, position);
      const children = profiles.map(({ id, name }) => ({ id: `${OPEN}:${id}`, label: name }));
      const answer = await props.showContextMenu(
        items.map((item) => (item.id === OPEN ? { ...item, children } : item)),
        position,
      );
      profile = profiles.find(({ id }) => answer === `${OPEN}:${id}`) ?? null;
      return profile ? OPEN : answer;
    },
    openInPreview: (href) => {
      picked = profile;
      try {
        return props.openInPreview(href);
      } finally {
        picked = null;
      }
    },
  };
}

/** Opens a link the way T3 does, in the picked profile if there is one. `unrecorded` makes a result that T3 leaves out of its history. */
export async function openInProfile<Result>(
  open: (props: OpenLinkProps) => Promise<Result>,
  props: OpenLinkProps,
  unrecorded: (result: Result) => Result,
): Promise<Result> {
  const profile = picked;
  if (!profile) return open(props);
  const result = await open({ ...props, profileId: profile.id });
  return profile.isPrivate ? unrecorded(result) : result;
}
