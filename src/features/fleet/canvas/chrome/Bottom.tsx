// Everything along the bottom, the list of waiting threads, the notice and the message on an empty board.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

import { countOf, peekOf } from "../cards/text";
import { sameList, useBoard, useCanvas, useCard } from "../context";
import { around, clamp, middleOf, ZOOM } from "../geometry";
import { Act } from "../parts";
import type { Canvas, ItemId, Scope } from "../types";

export { Shelf } from "./Shelf";

/** What stays free around cards that are brought into view, for the header and the bars. */
const ROOM = { x: 44, y: 94 };

/** Brings every card with news into view, unless all of them are there already, and lights them. */
function showNews({ store, stage, camera, actions }: Canvas) {
  const { news } = store.get().model;
  const box = around(news.flatMap((id) => stage.boxOf(id) ?? []));
  if (!box) return;
  const { w, h } = camera.size();
  const { left, top, width, height } = camera.toScreen(box);
  const isSeen = left >= 0 && top >= ROOM.y / 2 && left + width <= w && top + height <= h - ROOM.y / 2;
  if (!isSeen) {
    const z = clamp(Math.min((w - 2 * ROOM.x) / box.w, (h - 2 * ROOM.y) / box.h), 0.12, 1);
    const { x, y } = middleOf(box);
    camera.glide({ x: w / 2 - x * z, y: h / 2 - y * z, z });
  }
  actions.flash(news);
}

function Machines() {
  const all = useBoard(({ model }) => model.machines.size);
  const online = useBoard(({ model }) => [...model.machines.values()].filter((machine) => machine.online).length);
  if (all === 0) return null;
  return <span className="fc-wide">{all > 1 ? `${online} of ${all} machines online` : online ? "Machine online" : "Machine offline"}</span>;
}

/** Saved things that this version cannot show. They stay saved. */
function Unreadable() {
  const { ink } = useCanvas();
  const tiles = useBoard(({ saved }) => Object.keys(saved.kept.entries.tiles ?? {}).length);
  const drawings = useSyncExternalStore(ink.onChange, ink.unreadable);
  const count = tiles + drawings;
  if (count === 0) return null;
  return <span title="This version cannot show them. They stay saved, and nothing changes them.">{countOf(count, "item")} not shown</span>;
}

export function Summary() {
  const canvas = useCanvas();
  const { store, actions } = canvas;
  const fault = useBoard((state) => state.fault);
  const running = useBoard(({ model }) => model.running);
  const news = useBoard(({ model }) => model.news.length);
  const asks = useBoard(({ model }) => model.asks.length);
  const listed = useBoard(({ ui }) => ui.asks);
  if (fault !== null) {
    return (
      <div className="summary" data-own>
        <Act icon="refresh" label={`The canvas could not be drawn. ${fault}`} data-action="retryBoard" onClick={actions.retry}>
          Draw the canvas again
        </Act>
      </div>
    );
  }
  return (
    <div className="summary" data-own>
      <span data-state={running > 0 ? "Running" : "Idle"}>
        <i className="fc-dot" />
        {running > 0 ? `${running} running` : "Nothing running"}
      </span>
      <Machines />
      <Unreadable />
      {asks > 0 ? (
        <Act icon="question" label="List what waits for you" data-state="Input" className="fc-tinted" aria-expanded={listed} onClick={() => store.ui({ asks: !listed })}>
          {asks} <span>waiting</span>
        </Act>
      ) : null}
      {news > 0 ? (
        <Act icon="bell" label="Show what is new" data-state="Done" className="fc-tinted" onClick={() => showNews(canvas)}>
          {news} <span>new</span>
        </Act>
      ) : null}
    </div>
  );
}

function Ask({ id }: { readonly id: ItemId }) {
  const { peek } = useCanvas();
  const card = useCard(id);
  if (!card) return null;
  const { title, ask, state, machineName, projectName } = card;
  return (
    <button type="button" className="fc-ask fc-names fc-focus" data-state={state} onClick={({ currentTarget }) => peek.openPeek(peekOf(card), currentTarget.getBoundingClientRect())}>
      <strong>{title}</strong>
      <span>{ask}</span>
      <small>{[machineName, projectName].filter(Boolean).join(" · ")}</small>
    </button>
  );
}

export function AsksList() {
  const { store } = useCanvas();
  const open = useBoard(({ ui }) => ui.asks);
  const ids = useBoard(({ model }) => model.asks, sameList);
  if (!open) return null;
  return (
    <div className="attention" role="group" aria-label="Threads that wait for you" data-own>
      <div className="fc-attention-top">
        <strong>Waiting for you</strong>
        <Act icon="close" label="Close this list" onClick={() => store.ui({ asks: false })} />
      </div>
      {ids.map((id) => (
        <Ask key={id} id={id} />
      ))}
    </div>
  );
}

export function ZoomTools() {
  const { camera } = useCanvas();
  const share = useRef<HTMLSpanElement>(null);
  // Written straight into the page, so that zooming draws no component.
  // It stays one text node, because a new one makes the browser check every :has() rule of the page again.
  useLayoutEffect(() => {
    const text = new Text();
    share.current!.replaceChildren(text);
    const write = () => {
      const next = `${Math.round(100 * camera.view().z)}%`;
      if (text.data !== next) text.data = next;
    };
    write();
    return camera.onMove(write);
  }, [camera]);
  return (
    <div className="tools" role="group" aria-label="Zoom" data-own>
      <Act icon="minus" label="Zoom out (-)" onClick={() => camera.zoom(1 / ZOOM.step)} />
      <button type="button" className="fc-act fc-share" title="Actual size (0)" aria-label="Actual size" onClick={camera.actual}>
        <span ref={share} />
      </button>
      <Act icon="plus" label="Zoom in (+)" onClick={() => camera.zoom(ZOOM.step)} />
      <Act icon="focus" label="Fit everything (F)" onClick={() => camera.fit("all")} />
    </div>
  );
}

export function NoticeLine() {
  const { store } = useCanvas();
  const notice = useBoard(({ ui }) => ui.notice);
  const line = useRef<HTMLParagraphElement>(null);
  // Shown anew for each notice, because what is shown last is in front.
  useLayoutEffect(() => {
    const element = line.current;
    if (!element || !notice) return;
    element.showPopover();
    return () => element.hidePopover();
  }, [notice]);
  const run = () => {
    store.ui({ notice: null });
    notice?.action?.run();
  };
  return (
    <p ref={line} popover="manual" className="fc-say" role="status" data-own>
      {notice?.text}
      {notice?.action ? (
        <button type="button" className="fc-act" onClick={run}>
          {notice.action.label}
        </button>
      ) : null}
    </p>
  );
}

const NOTHING: Readonly<Record<Scope, { readonly text: string; readonly label: string; readonly to: Scope }>> = {
  home: { text: "No open threads on the canvas.", label: "Show the last 7 days", to: "week" },
  live: { text: "Nothing is running.", label: "Show open threads", to: "home" },
  week: { text: "Nothing in the last 7 days.", label: "Show open threads", to: "home" },
};

/** Nothing is on the board, or it could not be drawn. */
export function Blank() {
  const { actions, ink } = useCanvas();
  const scope = useBoard((state) => state.scope);
  const broken = useBoard(({ fault }) => fault !== null);
  const empty = useBoard(({ layout }) => layout.boxes.size === 0);
  const known = useBoard(({ model }) => model.machines.size > 0);
  const undrawn = useSyncExternalStore(ink.onChange, ink.isEmpty);
  if (!empty || !(broken || (known && undrawn))) return null;
  const { text, label, to } = NOTHING[scope];
  return (
    <p className="fc-blank" data-own>
      {broken ? "The canvas could not be drawn." : text}
      <button type="button" className="fc-act" onClick={() => (broken ? actions.retry() : actions.setScope(to))}>
        {broken ? "Try again" : label}
      </button>
    </p>
  );
}
