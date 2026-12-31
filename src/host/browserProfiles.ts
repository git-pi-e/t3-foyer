import { INCOGNITO_BROWSER_PROFILE_ID } from "@t3tools/contracts/browserProfile";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { resolveBrowserDefaults } from "~/browser/browserDefaults";
import type { openUrlInPreview } from "~/browser/openFileInPreview";

import type { BrowserProfile } from "./types";

type Opened = Awaited<ReturnType<typeof openUrlInPreview<unknown>>>;

/** The profiles from T3's settings, with the usual one first. */
export async function browserProfiles(): Promise<ReadonlyArray<BrowserProfile>> {
  const { profiles, profileId } = await resolveBrowserDefaults();
  return profiles
    .toSorted((a, b) => Number(b.id === profileId) - Number(a.id === profileId))
    .map(({ id, name }) => ({ id, name, isPrivate: id === INCOGNITO_BROWSER_PROFILE_ID }));
}

/** T3 records a link from a chat as visited once it is open, in any profile. An interrupted opening is neither recorded nor reported. */
export function unrecorded(result: unknown): unknown {
  return (result as Opened)._tag === "Success" ? (AsyncResult.failure(Cause.interrupt()) satisfies Opened) : result;
}
