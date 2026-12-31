// The one sheet on the right: machines, a project or usage.
import { useEffect, type ReactNode } from "react";

import { useBoard, useCanvas } from "../context";
import { Act } from "../parts";
import { MachinesSheet } from "./Machines";
import { ProjectSheet } from "./Project";
import { UsageSheet } from "./Usage";

export function SheetFrame({ title, kind = "", onBack, children }: {
  readonly title: string;
  readonly kind?: string;
  readonly onBack?: () => void;
  readonly children: ReactNode;
}) {
  const { store } = useCanvas();
  return (
    <aside className={`fc-sheet ${kind}`} aria-label={title} data-own>
      <div className="fc-sheet-bar">
        {onBack ? <Act icon="back" size={14} label="All machines" onClick={onBack} /> : null}
        <h2>{title}</h2>
        <Act icon="close" size={14} label="Close" onClick={() => store.ui({ sheet: null })} />
      </div>
      <div className="fc-sheet-body">{children}</div>
    </aside>
  );
}

export function Sheet() {
  const { store } = useCanvas();
  const sheet = useBoard(({ ui }) => ui.sheet);
  const isOpen = sheet !== null;
  // A panel beside its card is in front of everything, and would lie over the sheet that was just asked for.
  useEffect(() => {
    if (isOpen && store.get().ui.pop) store.ui({ pop: null, big: null });
  }, [store, isOpen]);
  if (!sheet) return null;
  if (sheet.kind === "usage") return <UsageSheet />;
  return sheet.kind === "project" ? <ProjectSheet key={sheet.project} id={sheet.project} /> : <MachinesSheet machine={sheet.machine} />;
}
