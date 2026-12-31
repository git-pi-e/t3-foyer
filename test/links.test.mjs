// The profiles of T3's browser in the menu of a link.
import assert from "node:assert/strict";
import { test } from "node:test";

import { openInProfile, withProfiles } from "../src/core/links.ts";

const PROFILES = [
  { id: "work", name: "Work", isPrivate: false },
  { id: "default", name: "Default", isPrivate: false },
  { id: "incognito", name: "Incognito", isPrivate: true },
];
const ITEMS = [
  { id: "open-in-preview", label: "Open in integrated browser" },
  { id: "copy-link", label: "Copy Link" },
];
const LINK = "https://gallery.example.com/map";

/** T3's side: it shows the menu, then opens the link through the same function as a plain click. */
function chat(pick, readProfiles = async () => PROFILES) {
  const seen = { items: null, opened: [], results: [] };
  const open = async (url) =>
    seen.results.push(
      await openInProfile(
        async (props) => {
          seen.opened.push(props);
          return "opened";
        },
        { url },
        () => "unrecorded",
      ),
    );
  const menu = withProfiles(
    {
      showContextMenu: async (items) => {
        seen.items = items;
        return pick;
      },
      openInPreview: open,
    },
    readProfiles,
  );
  const rightClick = async (items = ITEMS) => {
    const answer = await menu.showContextMenu(items, { x: 0, y: 0 });
    if (answer === "open-in-preview") await menu.openInPreview(LINK);
    return answer;
  };
  return { seen, rightClick, plainClick: open };
}

test("the entry for T3's browser leads to its profiles, and the picked one opens the link", async () => {
  const { seen, rightClick } = chat("open-in-preview:work");
  await rightClick();
  assert.deepEqual(seen.items.map(({ label, children }) => [label, children?.map((child) => child.label)]), [
    ["Open in integrated browser", ["Work", "Default", "Incognito"]],
    ["Copy Link", undefined],
  ]);
  assert.deepEqual(seen.opened, [{ url: LINK, profileId: "work" }]);
  assert.deepEqual(seen.results, ["opened"]);
});

test("a plain click after that opens in the usual profile again", async () => {
  const { seen, rightClick, plainClick } = chat("open-in-preview:work");
  await rightClick();
  await plainClick(LINK);
  assert.deepEqual(seen.opened[1], { url: LINK });
});

test("a link opened in Incognito stays out of T3's history", async () => {
  const { seen, rightClick } = chat("open-in-preview:incognito");
  await rightClick();
  assert.deepEqual([seen.opened[0].profileId, seen.results], ["incognito", ["unrecorded"]]);
});

test("the menu stays as T3 made it when there is nothing to choose, or the profiles cannot be read", async () => {
  for (const read of [async () => PROFILES.slice(0, 1), async () => Promise.reject(new Error("Settings are gone"))]) {
    const { seen, rightClick } = chat("copy-link", read);
    assert.equal(await rightClick(), "copy-link");
    assert.deepEqual([seen.items, seen.opened], [ITEMS, []]);
  }
});
