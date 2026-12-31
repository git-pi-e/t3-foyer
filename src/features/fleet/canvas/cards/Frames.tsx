// The frame around each project's cards.
import { sameList, useBoard, useCanvas } from "../context";
import { Act } from "../parts";
import type { ItemId } from "../types";
import { countOf } from "./text";

function ProjectFrame({ id }: { readonly id: ItemId }) {
  const { stage, store, actions } = useCanvas();
  const project = useBoard(({ model }) => model.projects.get(id));
  const folded = useBoard(({ layout }) => layout.frames.get(id)?.folded ?? false);
  const count = useBoard(({ layout }) => layout.frames.get(id)?.count ?? 0);
  if (!project) return null;
  const { name, folder, hue } = project;
  return (
    <section ref={stage.bind(id)} className="fc-frame" data-item={id} data-kind="project" data-hue={hue} aria-label={name}>
      <div className="fc-frame-bar" data-grip>
        <Act icon={folded ? "right" : "down"} label={folded ? `Unfold ${name}` : `Fold ${name}`} onClick={() => actions.fold(id, !folded)} />
        <button type="button" className="fc-frame-name fc-focus fc-cut" title={folder} onClick={() => store.ui({ sheet: { kind: "project", project: id } })}>
          {name}
        </button>
        <span>{countOf(count, "thread")}</span>
      </div>
    </section>
  );
}

export function Frames() {
  const ids = useBoard(({ layout }) => [...layout.frames.keys()], sameList);
  return ids.map((id) => <ProjectFrame key={id} id={id} />);
}
