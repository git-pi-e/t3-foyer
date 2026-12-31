// The order of everything in the canvas, from the board at the back to the quick view in front.
import type { ComponentType } from "react";

import { Cards } from "./cards/Cards";
import { Frames } from "./cards/Frames";
import { Links } from "./cards/Links";
import { Machines } from "./cards/Machines";
import { AsksList, Blank, NoticeLine, Shelf, Summary, ZoomTools } from "./chrome/Bottom";
import { Header } from "./chrome/Header";
import { MenuView } from "./chrome/MenuView";
import { Peek } from "./chrome/Peek";
import { useBoard } from "./context";
import { InkControls } from "./ink/Controls";
import { InkSurface } from "./ink/Surface";
import { Part } from "./parts";
import { Sheet } from "./sheets/Sheet";
import { TileList } from "./tiles/TileList";

type Parts = Readonly<Record<string, ComponentType>>;

/** Each by the name that Health shows for it. Each card and each tile has a boundary of its own as well. */
const ON_BOARD: Parts = { links: Links, projects: Frames, machines: Machines, cards: Cards, tiles: TileList };
const IN_FRONT: Parts = {
  "empty message": Blank,
  header: Header,
  sheet: Sheet,
  summary: Summary,
  "waiting list": AsksList,
  shelf: Shelf,
  zoom: ZoomTools,
  "drawing tools": InkControls,
  menu: MenuView,
  notice: NoticeLine,
};

const each = (parts: Parts) =>
  Object.entries(parts).map(([name, Content]) => (
    <Part key={name} name={name}>
      <Content />
    </Part>
  ));

function Board() {
  return (
    <>
      <div className="fc-board" role="application" aria-label="Canvas of your threads" tabIndex={-1}>
        <div className="fc-dots" />
        <div className="fc-world">{each(ON_BOARD)}</div>
        {each({ drawings: InkSurface })}
        <div className="fc-box" hidden />
      </div>
      {each(IN_FRONT)}
    </>
  );
}

export function Shell() {
  const open = useBoard((state) => state.open);
  return (
    <>
      {open ? <Board /> : null}
      {/* quick-view.ts holds on to these elements, so they stay while the canvas is closed. */}
      <Peek />
    </>
  );
}
