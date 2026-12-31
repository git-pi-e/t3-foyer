// The bar at the top, which also moves the desktop window. ink.css takes most of it away while drawing.
import { useSyncExternalStore } from "react";

import { sameList, useBoard, useCanvas } from "../context";
import { Act } from "../parts";
import { Rings } from "../sheets/Rings";
import type { Scope, SheetPlace } from "../types";

const SCOPES: ReadonlyArray<{ readonly scope: Scope; readonly label: string; readonly about: string }> = [
  { scope: "home", label: "Home", about: "Open threads and pinned ones" },
  { scope: "live", label: "Live", about: "Only what runs or waits now" },
  { scope: "week", label: "7d", about: "Everything of the last 7 days" },
];

/** Below this width only a few rings fit. */
const narrow = matchMedia("(max-width: 1050px)");
const watchNarrow = (listener: () => void) => {
  narrow.addEventListener("change", listener);
  return () => narrow.removeEventListener("change", listener);
};

function Scopes() {
  const { actions } = useCanvas();
  const current = useBoard((state) => state.scope);
  return (
    <div className="scope" role="group" aria-label="Which threads">
      {SCOPES.map(({ scope, label, about }) => (
        <button key={scope} type="button" className="fc-act" title={about} aria-pressed={scope === current} onClick={() => actions.setScope(scope)}>
          {scope === "live" ? <i className="fc-dot" data-state="Running" /> : null}
          {label}
        </button>
      ))}
    </div>
  );
}

/** Only there with more than one machine. */
function MachinePicker() {
  const { actions } = useCanvas();
  const machines = useBoard(({ model }) => [...model.machines.values()], sameList);
  const current = useBoard((state) => state.machine);
  if (machines.length < 2) return null;
  return (
    <label title="Show one machine">
      <select aria-label="Machine" value={current ?? ""} onChange={({ target }) => actions.setMachine(target.value || null)}>
        <option value="">All machines</option>
        {machines.map(({ id, name, online }) => (
          <option key={id} value={id}>
            {online ? name : `${name} (offline)`}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Header() {
  const { api, actions, ink, store } = useCanvas();
  const canDraw = useBoard(() => api.canDraw);
  const grouped = useBoard(({ saved }) => saved.projects);
  const sheet = useBoard(({ ui }) => ui.sheet?.kind);
  const most = useSyncExternalStore(watchNarrow, () => (narrow.matches ? 3 : 8));
  const toggle = (place: SheetPlace) => store.ui({ sheet: sheet === place.kind ? null : place });
  return (
    <header data-own>
      <Act icon="back" label="Back to T3 Code" data-action="back" onClick={actions.close} />
      <strong className="fc-name">Fleet</strong>
      <Scopes />
      <MachinePicker />
      <div className="scope fc-views" role="group" aria-label="View">
        <Act icon="squares" label="Group by project" aria-pressed={grouped} onClick={() => actions.setGrouped(!grouped)}>
          <span>Projects</span>
        </Act>
        {canDraw ? (
          <Act icon="pen" label="Draw on the canvas (D)" data-action="ink" onClick={ink.start}>
            <span>Draw</span>
          </Act>
        ) : null}
        <Act icon="computer" label="Machines" aria-expanded={sheet === "machines"} onClick={() => toggle({ kind: "machines", machine: null })}>
          <span>Machines</span>
        </Act>
      </div>
      <button type="button" className="fc-act fc-usage" data-action="usage" aria-label="Usage limits" title="Usage limits" aria-expanded={sheet === "usage"} onClick={() => toggle({ kind: "usage" })}>
        <Rings most={most} />
      </button>
    </header>
  );
}
