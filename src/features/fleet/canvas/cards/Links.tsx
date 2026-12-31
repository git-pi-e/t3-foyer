// One SVG with a path for each link, and one for those that move with a drag. The stage writes where they run.
import { useBoard, useCanvas } from "../context";
import type { BoardState, Link } from "../types";

const alike = (a: ReadonlyArray<Link>, b: ReadonlyArray<Link>) =>
  a.length === b.length &&
  a.every((link, index) => {
    const other = b[index]!;
    return link.id === other.id && link.hue === other.hue && link.live === other.live && link.far === other.far;
  });

/** With very many cards only the links of those near the window. The browser styles every path again when a text changes. */
const linksOf = ({ layout: { links, frames }, near }: BoardState) =>
  near === null ? links : links.filter(({ from, to }) => near.has(from) || near.has(to) || frames.has(to));

export function Links() {
  const { stage } = useCanvas();
  const links = useBoard(linksOf, alike);
  return (
    <>
      <svg className="fc-links" aria-hidden="true">
        <defs>
          <marker id="fc-link-end" viewBox="-4 -4 8 8" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse">
            <circle r="3" />
          </marker>
        </defs>
        {links.map(({ id, hue, live, far }) => (
          <path key={id} ref={stage.bind(id)} data-hue={hue} data-live={live || undefined} data-far={far || undefined} markerEnd="url(#fc-link-end)" />
        ))}
      </svg>
      <svg ref={stage.over} className="fc-links fc-moving" aria-hidden="true" />
    </>
  );
}
