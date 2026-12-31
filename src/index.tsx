import "./foyer.css";

import { settleConfig } from "./core/config";
import { ComposerModes, patchComposer, trackAnswering } from "./features/composer/Modes";
import { VisitGate } from "./features/fleet/visits";
import { DocumentChanges } from "./features/review/Changes";
import { rememberTarget } from "./features/review/Mark";
import { patchAnswering, patchQuestions, QuestionNote } from "./features/review/Note";
import { SaveDecision, SaveSelection } from "./features/review/Save";
import { HeaderControls } from "./features/header/Header";
import { Hero } from "./features/home/Hero";
import { openLink, patchLinkMenu } from "./features/links";
import { SidebarTop } from "./features/sidebar/Sidebar";
import { contribute } from "./kernel/slot";
import { hosting, RootHost } from "./Root";

/** Runs once, after T3 has started. Each line adds Foyer to one upstream component or function. */
export function start() {
  settleConfig();
  contribute("layout", { inside: () => <RootHost host="layout" /> });
  contribute("sidebarTop", { after: hosting("sidebarTop", SidebarTop) });
  contribute("hero", { replace: Hero });
  contribute("header", { after: hosting("header", HeaderControls) });
  contribute("composerBar", { before: hosting("composerBar", ComposerModes) });
  contribute("composer", {
    patch: (props) => {
      trackAnswering(props);
      rememberTarget(props);
      return patchComposer(patchAnswering(props));
    },
  });
  contribute("visits", { replace: VisitGate });
  contribute("questions", { patch: patchQuestions, after: QuestionNote });
  contribute("document", { before: DocumentChanges });
  contribute("message", { after: SaveDecision });
  contribute("selection", { after: SaveSelection });
  // A menu with profiles would lie if the link then opened in the usual one.
  if (!__FOYER_BUILD__.offSlots.some(({ id }) => id === "openLink")) contribute("linkMenu", { patch: patchLinkMenu });
  contribute("openLink", { call: openLink });
  (globalThis as { __foyer?: unknown }).__foyer = { started: true, build: __FOYER_BUILD__ };
}
