// The cards on the board. Each one reads its own thread, so a change draws only that card.
import { memo, useEffect, useState, type KeyboardEvent, type MouseEvent } from "react";

import { Icon } from "../../../../ui/kit";
import { sameList, useBoard, useCanvas, useCard } from "../context";
import { Act, Part } from "../parts";
import { isEmptyNote } from "../saved";
import { KINDS } from "../tiles/registry";
import type { BoardState, Card, ItemId } from "../types";
import { CardChat } from "./CardChat";
import { ageOf, peekOf } from "./text";

/** Those that open beside a card have a button in it. The others are only in its menu. */
const PANELS = KINDS.filter(({ pop }) => pop !== null);

/** Draws by itself, every 5 seconds while it still counts seconds. */
function Age({ since }: { readonly since: number }) {
  const [now, setNow] = useState(Date.now);
  const step = now - since < 60_000 ? 5_000 : 30_000;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), step);
    return () => clearInterval(timer);
  }, [step]);
  return <time dateTime={new Date(since).toISOString()}>{ageOf(since, now)}</time>;
}

function Top({ card }: { readonly card: Card }) {
  const { actions, peek } = useCanvas();
  return (
    <div className="fc-top">
      <span className="status">
        <i className="fc-dot" />
        {card.state}
      </span>
      {card.news ? <em className="fc-new">New</em> : null}
      {card.since === null ? null : <Age since={card.since} />}
      {card.canSettle ? <Act icon="check" label="Settle" onClick={() => actions.settle(card.id)} /> : null}
      <Act icon="bigger" label={card.bare ? "Open its parent in the whole window" : "Open in the whole window"} onClick={() => peek.openFull(peekOf(card))} />
    </div>
  );
}

function Foot({ card: { parent, project, projectName, model } }: { readonly card: Card }) {
  const { store } = useCanvas();
  return (
    <div className="foot">
      {parent ? (
        <span className="fc-from">
          <Icon name="child" size={14} />
          <span className="fc-cut">Subagent</span>
        </span>
      ) : project ? (
        <button type="button" className="fc-from fc-focus" title={`Every folder of ${projectName}`} onClick={() => store.ui({ sheet: { kind: "project", project } })}>
          <Icon name="folder" size={14} />
          <span className="fc-cut">{projectName}</span>
        </button>
      ) : null}
      <span className="fc-model fc-cut">{model}</span>
    </div>
  );
}

const hasNote = ({ saved }: BoardState, id: ItemId) =>
  Object.values(saved.tiles).some((tile) => tile.owner === id && tile.type === "note" && !isEmptyNote(tile));

function Row({ card }: { readonly card: Card }) {
  const { api, actions, tiles } = useCanvas();
  const { id, context } = card;
  const pinned = useBoard(({ saved }) => saved.pins[id] === true);
  const noted = useBoard((state) => hasNote(state, id));
  const panels = useBoard(() => PANELS.filter((kind) => kind.on(card, api) === true), sameList);
  const open = useBoard((state) => PANELS.filter(({ type }) => tiles.isOpen(state, id, type)), sameList);
  return (
    <div className="fc-row">
      <Act icon="pin" label={pinned ? "Unpin" : "Pin here"} aria-pressed={pinned} onClick={() => (pinned ? actions.unpin(id) : actions.pin(id))} />
      {panels.map((kind) => (
        <Act
          key={kind.type}
          icon={kind.icon}
          label={kind.label}
          aria-pressed={open.includes(kind)}
          data-noted={(kind.type === "note" && noted) || undefined}
          onClick={() => tiles.toggle(card, kind.type)}
        />
      ))}
      {context ? (
        <span className="fc-context" title={`${context.used.toLocaleString()} of ${context.most.toLocaleString()} tokens of the context window`}>
          {Math.round((100 * context.used) / context.most)}%
        </span>
      ) : null}
    </div>
  );
}

function Title({ card, open }: { readonly card: Card; readonly open: () => void }) {
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Enter") return open();
    if (event.key !== "F10" || !event.shiftKey) return;
    // A Mac makes no right-click of this key by itself, as other systems do.
    event.preventDefault();
    const { left: clientX, bottom: clientY } = event.currentTarget.getBoundingClientRect();
    event.currentTarget.dispatchEvent(new globalThis.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX, clientY }));
  };
  const about = [card.title, card.branch, card.machineName, "Click to open, drag to move and pin."];
  return (
    <strong role="link" tabIndex={0} className="fc-focus" title={about.filter(Boolean).join("\n")} onKeyDown={onKeyDown}>
      {card.title}
    </strong>
  );
}

function Inside({ card, open }: { readonly card: Card; readonly open: () => void }) {
  const { actions } = useCanvas();
  const tiny = useBoard((state) => state.tiny);
  const chats = useBoard((state) => state.chats.has(card.id));
  const title = <Title card={card} open={open} />;
  if (tiny) {
    return (
      <>
        <i className="fc-dot" />
        {title}
      </>
    );
  }
  return (
    <>
      <Top card={card} />
      {title}
      {chats ? (
        <CardChat card={card} />
      ) : (
        <p>
          {card.ask ? <b>{card.ask}. </b> : null}
          {card.line}
        </p>
      )}
      <Foot card={card} />
      <Row card={card} />
      {card.news ? <Act className="notice" icon="bell" size={15} label="Mark as read" onClick={() => actions.markRead(card.id)} /> : null}
      <span className="resize" data-resize />
    </>
  );
}

/** What the stylesheet has to know about a card besides its thread. */
const marksOf = ({ chats, tiny, ui }: BoardState, id: ItemId) =>
  [
    chats.has(id) && "fc-chats",
    tiny && "fc-tiny",
    ui.selected.has(id) && "fc-selected",
    ui.flash.has(id) && "fc-flash",
    ui.leaving.has(id) && `fc-leaving-${ui.leaving.get(id)}`,
  ]
    .filter(Boolean)
    .join(" ");

/** Whether a click hit something in the card that has a use of its own. The path is what was there when it was pressed. */
function hitsPart({ nativeEvent, currentTarget }: MouseEvent) {
  const path = nativeEvent.composedPath();
  return path.slice(0, path.indexOf(currentTarget)).some((step) => step instanceof Element && step.matches("button, a, [data-own], [data-resize]"));
}

const CardView = memo(function CardView({ id }: { readonly id: ItemId }) {
  const { stage, peek } = useCanvas();
  const card = useCard(id);
  const marks = useBoard((state) => marksOf(state, id));
  if (!card) return null;
  const open = () => peek.openPeek(peekOf(card), stage.screenOf(id));
  return (
    <article
      ref={stage.bind(id)}
      className={`node ${card.news || card.ask ? "unread" : ""} ${marks}`}
      data-item={id}
      data-kind="card"
      data-grip
      data-state={card.state}
      data-news={card.news ?? undefined}
      data-dim={card.dim || undefined}
      aria-label={card.title}
      onClick={(event) => {
        if (!hitsPart(event)) open();
      }}
    >
      <Part name="card">
        <Inside card={card} open={open} />
      </Part>
    </article>
  );
});

export function Cards() {
  const ids = useBoard(({ model, layout, near }) => model.shown.filter((id) => layout.boxes.has(id) && (near === null || near.has(id))), sameList);
  return ids.map((id) => <CardView key={id} id={id} />);
}
