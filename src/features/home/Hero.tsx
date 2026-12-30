import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "../../core/config";
import { greeting } from "../../core/format";
import { useUi } from "../../core/ui-state";
import { Boundary } from "../../kernel/slot";
import { useNow } from "../../ui/kit";
import { useReportPlace } from "../wallpaper/Wallpaper";
import { cardColumns, Dashboard } from "./Dashboard";

type Props = Record<string, unknown>;

/**
 * An empty element at the end of the composer's overlay, which the row and the cards render into.
 * `cards` moves the composer up to make room for them. A `row` alone leaves it in the middle, where T3 has it.
 */
function useBelowComposer(
  start: React.RefObject<HTMLElement | null>,
  wanted: "cards" | "row" | null,
): HTMLElement | null {
  const [place, setPlace] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const overlay = start.current?.closest<HTMLElement>("[data-chat-composer-overlay]");
    if (!overlay || wanted === null) return;
    const element = document.createElement("div");
    element.className = "fy-below";
    overlay.append(element);
    overlay.dataset.foyerHome = wanted;
    // The column around it gets a shade for the cards. A mark on it spares the browser a look through the whole chat.
    const column = overlay.closest<HTMLElement>("[data-chat-column]");
    if (column) column.dataset.foyerHomeColumn = wanted;
    setPlace(element);
    return () => {
      delete overlay.dataset.foyerHome;
      delete column?.dataset.foyerHomeColumn;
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
  const config = useConfig();
  const { features, name, subtitle } = config;
  const { focus } = useUi();
  const now = useNow();
  const root = useRef<HTMLDivElement>(null);
  const row = features.askBar || features.insight;
  const below = useBelowComposer(root, focus ? null : cardColumns(config).length > 0 ? "cards" : row ? "row" : null);
  useReportPlace("home");
  // T3's details card hides on Home, and the stylesheet finds Home by this mark. Set before the first paint, or the card would flash.
  useLayoutEffect(() => {
    const main = root.current?.closest<HTMLElement>("main");
    if (!main) return;
    main.dataset.foyerHero = "";
    return () => {
      delete main.dataset.foyerHero;
    };
  }, []);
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
