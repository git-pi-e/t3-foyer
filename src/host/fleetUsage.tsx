// Usage totals and provider logos, for Fleet.
import { mergeUsage } from "@t3tools/shared/usageMerge";
import type { ComponentProps } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

import { ProviderInstanceIcon } from "~/components/chat/ProviderInstanceIcon";

import type { FleetUsage } from "./fleetTypes";

type Driver = ComponentProps<typeof ProviderInstanceIcon>["driverKind"];

const DRIVERS = ["codex", "claudeAgent", "antigravity", "cursor", "gemini", "opencode"];

/** Fleet writes its rings as markup, so each logo is drawn once off screen and read back. */
function drawIcons(): FleetUsage["providerIcons"] {
  const icons: Record<string, { svg: string }> = {};
  const place = document.createElement("div");
  const root = createRoot(place);
  for (const driver of DRIVERS) {
    try {
      flushSync(() => root.render(<ProviderInstanceIcon driverKind={driver as Driver} displayName={driver} />));
    } catch {
      continue;
    }
    const svg = place.querySelector("svg");
    if (!svg) continue;
    for (const name of ["class", "style", "width", "height", "aria-hidden"]) svg.removeAttribute(name);
    // A see-through logo would vanish, so anything without its own colour takes the ring's.
    if (!svg.hasAttribute("fill")) svg.setAttribute("fill", "currentColor");
    icons[driver] = { svg: svg.outerHTML };
  }
  root.unmount();
  return icons;
}

let icons: FleetUsage["providerIcons"] | null = null;

export function fleetUsage(): FleetUsage | null {
  return {
    // T3 leaves out a machine whose reports are too old to compare, so the newest report sets the standard.
    aggregateUsage: (rows: Parameters<typeof mergeUsage>[0]) =>
      mergeUsage(rows, Math.max(0, ...rows.map(({ summary }) => summary.contractVersion))),
    get providerIcons() {
      icons ??= drawIcons();
      return icons;
    },
  };
}
