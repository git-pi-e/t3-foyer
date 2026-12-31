// Every tile that is on the board or open beside a card. One element carries it through all three modes, so what runs in it never starts again.
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import { Icon } from "../../../../ui/kit";
import { sameList, useBoard, useCanvas, useCard } from "../context";
import { Act, Part, Sure } from "../parts";
import type { BoardState, Canvas, Hue, ItemId, Tile } from "../types";
import { TILE_KINDS } from "./registry";
import { shellThemeOf } from "./shell";
import { forgetPanel, isLoose } from "./tiles";

type Mode = "pop" | "pinned" | "big";

/** The colour of its project or machine. A tile that belongs to nothing has the fourth. */
function hueOf({ model }: BoardState, { owner, frame }: Tile): Hue {
  const card = owner ? model.cards.get(owner) : undefined;
  const project = model.projects.get(frame ?? card?.project ?? "");
  return project?.hue ?? model.machines.get(card?.machine ?? "")?.hue ?? 4;
}

/** Whether any of it is in the window. Asked when the view rests and when something moved. */
function useSeen({ camera, stage, store }: Canvas, id: ItemId, isLifted: boolean): boolean {
  const [isInView, setInView] = useState(true);
  useEffect(() => {
    const look = () => {
      const place = stage.screenOf(id);
      const { w, h } = camera.size();
      setInView(!place || (place.left < w && place.top < h && place.left + place.width > 0 && place.top + place.height > 0));
    };
    look();
    const stops = [camera.onRest(look), store.subscribe((next, previous) => next.layout !== previous.layout && look())];
    return () => stops.forEach((stop) => stop());
  }, [camera, stage, store, id]);
  return isLifted || isInView;
}

/** One button in every terminal turns all of them to the other appearance. */
function ShellTheme() {
  const { store } = useCanvas();
  const other = useBoard(shellThemeOf) === "light" ? "dark" : "light";
  return <Act icon={other === "light" ? "sun" : "moon"} size={14} label={`Show every terminal in ${other} colours`} onClick={() => store.save({ shellTheme: other })} />;
}

function Bar({ tile, title, mode, canPin }: { readonly tile: Tile; readonly title: string; readonly mode: Mode; readonly canPin: boolean }) {
  const { tiles } = useCanvas();
  const { id, type } = tile;
  const { icon, label, asks } = TILE_KINDS[type];
  const isBig = mode === "big";
  // The content of these takes the Escape key, so the way out has to be said.
  const smaller = type === "shell" || type === "device" ? "Smaller (Shift Escape)" : "Smaller";
  const question = asks?.(tile);
  return (
    <div className="bar" data-grip={mode === "pinned" || undefined}>
      <Icon name={icon} size={14} />
      <strong>{type === "shell" ? "Terminal" : label}</strong>
      <small className="fc-cut" title={title || undefined}>
        {title}
      </small>
      {type === "shell" ? <ShellTheme /> : null}
      {canPin ? <Act icon="pin" size={14} label="Leave it on the canvas" onClick={() => tiles.pin(id)} /> : null}
      <Act icon={isBig ? "smaller" : "bigger"} size={14} label={isBig ? smaller : "Larger"} onClick={() => tiles.grow(isBig ? null : id)} />
      {question ? (
        <Sure ask={question} title="Close. It asks first." onSure={() => tiles.close(id)}>
          <Icon name="close" size={14} />
        </Sure>
      ) : (
        <Act icon="close" size={14} label="Close" onClick={() => tiles.close(id)} />
      )}
    </div>
  );
}

const TileBox = memo(function TileBox({ tile, isFront, onUse }: { readonly tile: Tile; readonly isFront: boolean; readonly onUse: (id: ItemId) => void }) {
  const canvas = useCanvas();
  const { stage } = canvas;
  const { id, owner, type } = tile;
  const { Body, pop, label } = TILE_KINDS[type];
  const isOpenOnly = isLoose(tile);
  const mode = useBoard(({ ui }): Mode => (ui.big === id ? "big" : isOpenOnly ? "pop" : "pinned"));
  const isLit = useBoard(({ ui }) => ui.flash.has(id));
  const isSelected = useBoard(({ ui }) => ui.selected.has(id));
  const hue = useBoard((state) => hueOf(state, tile));
  const isLight = useBoard((state) => type === "shell" && shellThemeOf(state) === "light");
  const card = useCard(owner);
  const seen = useSeen(canvas, id, mode !== "pinned");
  const element = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const node = element.current!;
    if (isOpenOnly && owner && pop) return stage.anchor(node, owner, pop);
    const place = stage.bind(id);
    place(node);
    return () => place(null);
  }, [stage, id, owner, pop, isOpenOnly]);

  // The browser's top layer ignores the board's zoom. Entering it again for the large mode puts the tile in front of the scrim.
  useLayoutEffect(() => {
    const node = element.current!;
    if (mode === "pinned") return;
    node.showPopover();
    return () => node.hidePopover();
  }, [mode]);

  const title = type === "shell" ? tile.label : (card?.title ?? "");
  return (
    <section
      ref={element}
      popover="manual"
      tabIndex={-1}
      aria-label={title ? `${label}, ${title}` : label}
      className={["tile", type, mode, isLight && "light", isLit && "fc-flash", isSelected && "fc-selected"].filter(Boolean).join(" ")}
      data-item={id}
      data-kind="tile"
      data-hue={hue}
      data-front={isFront || undefined}
      onPointerDownCapture={() => onUse(id)}
      onFocusCapture={() => onUse(id)}
    >
      {/* Without its thread a panel has no place on the board. */}
      <Bar tile={tile} title={title} mode={mode} canPin={mode === "pop" && card !== null} />
      <div className="body" data-own>
        <Part name={`tile ${type}`}>
          <Body tile={tile} card={card} seen={seen} />
        </Part>
      </div>
      {mode === "pinned" ? <span className="resize" data-resize /> : null}
    </section>
  );
});

/** Dims the canvas behind a large tile. A popover's own backdrop takes no clicks. */
function Scrim() {
  const { tiles } = useCanvas();
  const element = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => element.current?.showPopover(), []);
  return <div ref={element} popover="manual" className="fc-scrim" data-own onClick={() => tiles.grow(null)} />;
}

export function TileList() {
  const canvas = useCanvas();
  const tiles = useBoard(({ saved, layout, ui }) => Object.values(saved.tiles).filter(({ id }) => id === ui.pop || layout.boxes.has(id)), sameList);
  const pop = useBoard(({ ui }) => ui.pop);
  const big = useBoard(({ ui }) => ui.big);
  const [front, setFront] = useState<ItemId | null>(null);

  // However it closes, by a button, Escape or a click on the board, this is where it goes.
  useEffect(() => {
    if (pop !== null) return () => forgetPanel(canvas, pop);
  }, [canvas, pop]);

  return (
    <>
      {tiles.some(({ id }) => id === big) ? <Scrim /> : null}
      {tiles.map((tile) => (
        <TileBox key={tile.id} tile={tile} isFront={front === tile.id} onUse={setFront} />
      ))}
    </>
  );
}
