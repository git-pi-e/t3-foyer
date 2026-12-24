import { useEffect, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "../../core/config";
import { greeting } from "../../core/format";
import { useUi } from "../../core/ui-state";
import { Boundary } from "../../kernel/slot";
import { useNow } from "../../ui/kit";
import { useReportHome } from "../wallpaper/Wallpaper";
import { Dashboard } from "./Dashboard";

type Props = Record<string, unknown>;

/**
 * An empty element at the end of the composer's overlay, which the cards render into.
 * Without cards the overlay is left alone, and T3 centers the composer as usual.
 */
function useBelowComposer(
  start: React.RefObject<HTMLElement | null>,
  wanted: boolean,
): HTMLElement | null {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const overlay = start.current?.closest<HTMLElement>("[data-chat-composer-overlay]");
    if (!overlay || !wanted) return;
    const element = document.createElement("div");
    element.className = "fy-below";
    overlay.append(element);
    overlay.dataset.foyerHome = "";
    setPlace(element);
    return () => {
      delete overlay.dataset.foyerHome;
      element.remove();
      setPlace(null);
    };
  }, [start, wanted]);
  return place;
}

/** Stands in for the headline above a new thread's composer. */
export function Hero({
  slotProps,
  Original,
}: {
  readonly slotProps: Props;
  readonly Original: ComponentType<Props>;
}) {
  const { features, name, subtitle } = useConfig();
  const { focus } = useUi();
  const now = useNow();
  const root = useRef<HTMLDivElement>(null);
  const cards = !focus && (features.dashboard || features.askBar || features.insight);
  const below = useBelowComposer(root, cards);
  useReportHome();
  return (
    <div ref={root} className="fy-hero" data-greeting={features.greeting}>
      {features.greeting ? (
        <>
          <h1>{greeting(name, new Date(now))}</h1>
          {subtitle ? <p className="fy-subtitle">{subtitle}</p> : null}
        </>
      ) : null}
      <div className="fy-hero-picker">
        <Original {...slotProps} />
      </div>
      {below
        ? createPortal(
            <Boundary name="dashboard">
              <Dashboard />
            </Boundary>,
            below,
          )
        : null}
    </div>
  );
}
