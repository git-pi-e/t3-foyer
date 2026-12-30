import { type ComponentType, useEffect, useEffectEvent, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "./core/config";
import { openSettings, toggleFocus } from "./core/ui-state";
import { toggleActivity } from "./features/activity/store";
import { FleetHost, openFleet } from "./features/fleet/Fleet";
import { PageOutlet } from "./features/pages/Pages";
import { AskReader } from "./features/review/asks";
import { useNextWaiting } from "./features/review/next";
import { stepCategory } from "./features/sidebar/category";
import { AddingWatch, KeepNotes } from "./features/sidebar/CategoryEdit";
import { MarkHost, startMark } from "./features/review/Mark";
import { SaveHost } from "./features/review/Save";
import { SettingsDialog } from "./features/settings/Settings";
import { keepCopies, loadWallpapers, useThemeBackground } from "./features/wallpaper/store";
import { useTone, useWallpaperOf, WallpaperHost } from "./features/wallpaper/Wallpaper";
import { useNavigation } from "./host/navigation";
import { guardEscape } from "./kernel/escape";
import { Boundary, reportFault, type SlotId } from "./kernel/slot";
import { Toasts } from "./ui/kit";
import { startThemeGuard } from "./ui/theme-guard";

/** Publishes the look settings as attributes and variables that the stylesheet reads. */
function DocumentStyle() {
  const { features, glass, wallpaper } = useConfig();
  const hasWallpaper = useWallpaperOf("home") !== null;
  const tone = useTone();
  const themed = useThemeBackground();
  const pictured = tone === "theme" && (themed || hasWallpaper);
  // Glass without blur, or with nothing showing through, is only a colour. The browser would still copy what lies behind it for every frame.
  const isFlat = glass.blur === 0 || (tone === "theme" ? glass.opacity + 22 : glass.opacity) >= 100;
  useEffect(() => {
    const { dataset, style } = document.documentElement;
    dataset.foyerTone = tone;
    for (const [name, on] of [
      ["foyerAurora", features.sidebarAurora],
      ["foyerHideDetails", features.hideDetails],
      ["foyerPictured", pictured],
      ["foyerThemed", themed],
      ["foyerComposerAccent", features.composerAccent],
      ["foyerComposerGlass", features.composerGlass],
      ["foyerFlat", isFlat],
    ] as const) {
      if (on) dataset[name] = "";
      else delete dataset[name];
    }
    style.setProperty("--fy-opacity", `${glass.opacity}%`);
    style.setProperty("--fy-blur", `${glass.blur}px`);
    style.setProperty("--fy-radius", `${glass.radius}px`);
    style.setProperty("--fy-dim", `${wallpaper.dim}%`);
    style.setProperty("--fy-wall-blur", `${wallpaper.blur}px`);
  }, [features, glass, wallpaper, tone, themed, pictured, isFlat]);
  return null;
}

function ThemeGuard() {
  useEffect(startThemeGuard, []);
  return null;
}

function EscapeGuard() {
  useEffect(guardEscape, []);
  return null;
}

function Shortcuts() {
  const { features } = useConfig();
  const navigation = useNavigation();
  const { go } = useNextWaiting();
  // The keys are listened for once, and this goes to whatever waits at the moment of the press.
  const goNext = useEffectEvent(go);
  // A Japanese keyboard has its brackets one key further on, and only the browser knows.
  const brackets = useRef(["BracketLeft", "BracketRight"]);
  useEffect(() => {
    const { keyboard } = navigator as { keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> } };
    void keyboard?.getLayoutMap?.().then((keys) => {
      if (keys.get("BracketRight") === "[") brackets.current = ["BracketRight", "Backslash"];
    }, () => {});
  }, []);
  useEffect(() => {
    if (!features.shortcuts) return;
    const actions: Record<string, () => void> = {
      Comma: () => openSettings(),
      KeyF: toggleFocus,
      KeyG: navigation.openHome,
      ...(features.fleet ? { KeyK: openFleet } : {}),
      KeyL: () => navigation.openView({ page: "vault", folder: "" }),
      KeyO: () => navigation.openView({ page: "loops" }),
      ...(features.headerActivity ? { KeyY: toggleActivity } : {}),
      ...(features.boxComments ? { KeyX: startMark } : {}),
      ...(features.nextWaiting ? { KeyJ: () => goNext() } : {}),
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const command = /Mac|iP/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
      // AltGr types characters on many keyboards and reads as Ctrl with Alt.
      if (!command || !event.altKey || event.shiftKey || event.getModifierState("AltGraph")) return;
      const bracket = brackets.current.indexOf(event.code);
      const action = bracket < 0 ? actions[event.code] : () => stepCategory(bracket === 0 ? -1 : 1);
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [features.shortcuts, features.fleet, features.headerActivity, features.boxComments, features.nextWaiting, navigation]);
  return null;
}

let loaded = false;

/** Everything that belongs to the whole window. Each part can fail without the others. */
function FoyerRoot({ inLayout }: { readonly inLayout: boolean }) {
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    loadWallpapers().catch((error) => reportFault("wallpaper images", error));
    keepCopies();
  }, []);
  // Outside the layout, a page still has to sit beside T3's main area.
  const beside = inLayout ? null : document.querySelector('[data-slot="sidebar-wrapper"]');
  const page = (
    <Boundary name="pages">
      <PageOutlet />
    </Boundary>
  );
  const rest = (
    <>
      <Boundary name="escape guard">
        <EscapeGuard />
      </Boundary>
      <Boundary name="theme guard">
        <ThemeGuard />
      </Boundary>
      <Boundary name="look">
        <DocumentStyle />
      </Boundary>
      <Boundary name="wallpaper">
        <WallpaperHost />
      </Boundary>
      <Boundary name="settings">
        <SettingsDialog />
      </Boundary>
      <Boundary name="shortcuts">
        <Shortcuts />
      </Boundary>
      <Boundary name="fleet">
        <FleetHost />
      </Boundary>
      <Boundary name="written questions">
        <AskReader />
      </Boundary>
      <Boundary name="mark a place">
        <MarkHost />
      </Boundary>
      <Boundary name="project settings">
        <KeepNotes />
      </Boundary>
      <Boundary name="new project in a category">
        <AddingWatch />
      </Boundary>
      <Boundary name="save as decision">
        <SaveHost />
      </Boundary>
      <Toasts />
    </>
  );
  return (
    <>
      {beside ? createPortal(page, beside) : page}
      {inLayout ? rest : createPortal(rest, document.body)}
    </>
  );
}

// The layout is the natural home for the root.
// If a T3 release takes that slot away, the first of the others on screen carries it instead.
const HOSTS = ["layout", "sidebarBottom", "sidebarTop", "header", "composerBar"] as const;
type Host = (typeof HOSTS)[number];

const present = new Map<Host, number>();
const listeners = new Set<() => void>();

function count(host: Host, change: number) {
  present.set(host, (present.get(host) ?? 0) + change);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const carrier = () => HOSTS.find((host) => (present.get(host) ?? 0) > 0);

export function RootHost({ host }: { readonly host: Host }) {
  useLayoutEffect(() => {
    count(host, 1);
    return () => count(host, -1);
  }, [host]);
  return useSyncExternalStore(subscribe, carrier) === host ? <FoyerRoot inLayout={host === "layout"} /> : null;
}

/** Adds a spare place for the root beside a slot's own feature. */
export function hosting(
  host: Host & SlotId,
  Feature: ComponentType<{ slotProps: Record<string, unknown> }>,
): ComponentType<{ slotProps: Record<string, unknown> }> {
  return function Hosting(props) {
    return (
      <>
        <Boundary name={host}>
          <Feature {...props} />
        </Boundary>
        <Boundary name="root">
          <RootHost host={host} />
        </Boundary>
      </>
    );
  };
}
