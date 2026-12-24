import "./foyer.css";

import { ComposerModes, patchComposer, trackAnswering } from "./features/composer/Modes";
import { HeaderControls } from "./features/header/Header";
import { Hero } from "./features/home/Hero";
import { SidebarBottom, SidebarTop } from "./features/sidebar/Sidebar";
import { contribute } from "./kernel/slot";
import { FoyerRoot } from "./Root";

/** Runs once, after T3 has started. Each line adds Foyer to one upstream component. */
export function start() {
  contribute("layout", { inside: FoyerRoot });
  contribute("sidebarTop", { after: SidebarTop });
  contribute("sidebarBottom", { before: SidebarBottom });
  contribute("hero", { replace: Hero });
  contribute("header", { after: HeaderControls });
  contribute("composerBar", { before: ComposerModes });
  contribute("composer", {
    patch: (props) => {
      trackAnswering(props);
      return patchComposer(props);
    },
  });
  (globalThis as { __foyer?: unknown }).__foyer = { started: true, build: __FOYER_BUILD__ };
}
