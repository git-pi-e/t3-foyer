import { useEffect } from "react";

import { useConfig } from "./core/config";
import { openSettings, toggleFocus } from "./core/ui-state";
import { PageOutlet } from "./features/pages/Pages";
import { SettingsDialog } from "./features/settings/Settings";
import { loadWallpapers } from "./features/wallpaper/store";
import { useActiveWallpaper, useTone, WallpaperHost } from "./features/wallpaper/Wallpaper";
import { useNavigation } from "./host/navigation";
import { Boundary, reportFault } from "./kernel/slot";
import { Toasts } from "./ui/kit";

/** Publishes the look settings as attributes and variables that the stylesheet reads. */
function useDocumentStyle() {
  const { features, glass, wallpaper } = useConfig();
  const tone = useTone(useActiveWallpaper());
  useEffect(() => {
    const { dataset, style } = document.documentElement;
    dataset.foyerTone = tone;
    for (const [name, on] of [
      ["foyerAurora", features.sidebarAurora],
      ["foyerHideDetails", features.hideDetails],
      ["foyerComposerAccent", features.composerAccent],
      ["foyerComposerGlass", features.composerGlass],
    ] as const) {
      if (on) dataset[name] = "";
      else delete dataset[name];
    }
    style.setProperty("--fy-opacity", `${glass.opacity}%`);
    style.setProperty("--fy-blur", `${glass.blur}px`);
    style.setProperty("--fy-radius", `${glass.radius}px`);
    style.setProperty("--fy-dim", `${wallpaper.dim}%`);
    style.setProperty("--fy-wall-blur", `${wallpaper.blur}px`);
  }, [features, glass, wallpaper, tone]);
}

function Shortcuts() {
  const { features } = useConfig();
  const navigation = useNavigation();
  useEffect(() => {
    if (!features.shortcuts) return;
    const actions: Record<string, () => void> = {
      Comma: () => openSettings(),
      KeyF: toggleFocus,
      KeyG: navigation.openHome,
      KeyL: () => navigation.openView({ page: "vault", folder: "" }),
      KeyO: () => navigation.openView({ page: "loops" }),
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const command = /Mac|iP/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
      // AltGr types characters on many keyboards and reads as Ctrl with Alt.
      if (!command || !event.altKey || event.shiftKey || event.getModifierState("AltGraph")) return;
      const action = actions[event.code];
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [features.shortcuts, navigation]);
  return null;
}

let loaded = false;

export function FoyerRoot() {
  useDocumentStyle();
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    loadWallpapers().catch((error) => reportFault("wallpaper images", error));
  }, []);
  return (
    <>
      <Boundary name="wallpaper">
        <WallpaperHost />
      </Boundary>
      <PageOutlet />
      <Boundary name="settings">
        <SettingsDialog />
      </Boundary>
      <Boundary name="shortcuts">
        <Shortcuts />
      </Boundary>
      <Toasts />
    </>
  );
}
