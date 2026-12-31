// One box for each machine with threads on the board.
import { Icon } from "../../../../ui/kit";
import { sameList, useBoard, useCanvas } from "../context";
import { Part } from "../parts";
import { Load } from "../sheets/Load";
import { countOf } from "./text";

function Hub({ id }: { readonly id: string }) {
  const { stage, store } = useCanvas();
  const machine = useBoard(({ model }) => model.machines.get(id));
  if (!machine) return null;
  const { name, online, laptop, hue, count } = machine;
  const open = () => store.ui({ sheet: { kind: "machines", machine: id } });
  return (
    <article ref={stage.bind(id)} className="hub" data-item={id} data-kind="machine" data-grip data-hue={hue} aria-label={name} onClick={open}>
      <Part name="machine">
        <div className="fc-hub-top">
          <Icon name={laptop ? "laptop" : "computer"} size={20} />
          <strong role="link" tabIndex={0} className="fc-focus fc-cut" title="Click for details, drag to move it with its threads." onKeyDown={({ key }) => key === "Enter" && open()}>
            {name}
          </strong>
          <small data-state={online ? "Done" : "Offline"}>
            <i className="fc-dot" />
            {online ? "Online" : "Offline"} · {countOf(count, "thread")}
          </small>
        </div>
        <Load machine={id} />
      </Part>
    </article>
  );
}

export function Machines() {
  const ids = useBoard(({ model, layout }) => [...model.machines.keys()].filter((id) => layout.boxes.has(id)), sameList);
  return ids.map((id) => <Hub key={id} id={id} />);
}
