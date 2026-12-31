// The browser tabs of a thread, to look at. Nothing connects before a person opens it, and a picture out of view rests.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import type { FleetPreview, ThreadRef } from "../../../../host/fleetTypes";
import { sameList, useBoard, useCanvas } from "../context";
import type { ScreenTile, TileProps } from "../types";
import { Strip } from "./pieces";

/** How long a picture may take, in milliseconds. After that it has failed, as far as anyone waiting for it can tell. */
const PATIENCE = 15_000;
/** Between two pictures of a tab that is open in this window. */
const PAUSE = 500;

export type Status = "connecting" | "live" | "again" | "failed";
const WORDS: Readonly<Record<Exclude<Status, "live">, string>> = {
  connecting: "Connecting…",
  again: "Connecting again…",
  failed: "This screen cannot be shown now.",
};

/** What is around every picture. */
export interface Around {
  /** Its name, or a choice of names. */
  readonly head: ReactNode;
  readonly seen: boolean;
  readonly onRetry: () => void;
}

/** Shows one of several screens. Another one and another try begin anew. */
export function Screens<T extends { readonly id: string; readonly name: string }>({ choices, first, seen, children }: {
  readonly choices: ReadonlyArray<T>;
  readonly first?: string | null | undefined;
  readonly seen: boolean;
  readonly children: (chosen: T, around: Around) => ReactNode;
}) {
  const [wanted, setWanted] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const chosen = choices.find(({ id }) => id === wanted) ?? choices.find(({ id }) => id === first) ?? choices[0];
  if (!chosen) return <p className="fc-empty">This screen was closed.</p>;
  const head =
    choices.length > 1 ? (
      <select className="fc-field" aria-label="Screen" value={chosen.id} onChange={(event) => setWanted(event.target.value)}>
        {choices.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    ) : (
      <span className="fc-cut">{chosen.name}</span>
    );
  return <Fragment key={`${chosen.id} ${round}`}>{children(chosen, { head, seen, onRetry: () => setRound(round + 1) })}</Fragment>;
}

/** A picture with its name above, and a word over it until it is live. */
export function View({ head, seen, onRetry, status, isViewOnly = true, children }: Around & {
  readonly status: Status;
  readonly isViewOnly?: boolean;
  readonly children: ReactNode;
}) {
  const waits = seen && status === "connecting";
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    if (!waits) return;
    const timer = setTimeout(() => setLate(true), PATIENCE);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [waits]);
  const now = isLate ? "failed" : status;
  return (
    <>
      <div className="fc-top-row">
        {head}
        {isViewOnly ? <small>View only</small> : null}
      </div>
      <div className="fc-view">
        {children}
        {now === "live" ? null : <Strip text={WORDS[now]} again={now === "failed" ? "Try again" : null} onAgain={onRetry} />}
      </div>
    </>
  );
}

interface TabElement extends HTMLElement {
  readonly capturePage?: () => Promise<{ readonly isEmpty: () => boolean; readonly toDataURL: () => string }>;
}

/** T3's own view of a tab, when it is open in this window. */
const viewOf = (runtime: string) => document.querySelector<TabElement>(`webview[data-preview-tab="${CSS.escape(runtime)}"]`);

function OpenTab({ runtime, around }: { readonly runtime: string; readonly around: Around }) {
  const { seen } = around;
  const [picture, setPicture] = useState<string | null>(null);
  useEffect(() => {
    if (!seen) return;
    let isOver = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const take = async () => {
      const image = await viewOf(runtime)?.capturePage?.().catch(() => null);
      if (isOver) return;
      if (image && !image.isEmpty()) setPicture(image.toDataURL());
      timer = setTimeout(() => void take(), PAUSE);
    };
    void take();
    return () => {
      isOver = true;
      clearTimeout(timer);
    };
  }, [runtime, seen]);
  return (
    <View {...around} status={picture ? "live" : "connecting"}>
      {picture ? <img src={picture} alt="" /> : null}
    </View>
  );
}

function StreamedTab({ thread: { environmentId, threadId }, tab, around }: { readonly thread: ThreadRef; readonly tab: string; readonly around: Around }) {
  const { api } = useCanvas();
  const [status, setStatus] = useState<Status>("connecting");
  const [stream, setStream] = useState<{ readonly setPaused: (paused: boolean) => void } | null>(null);
  const picture = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let isOver = false;
    let stop = () => {};
    const fail = () => setStatus("failed");
    const start = async () => {
      const browser = await api.loadBrowser!();
      const access = await browser.access(environmentId);
      if (isOver || !picture.current) return;
      if (!access) return fail();
      const painter = browser.painter(picture.current, () => setStatus("live"));
      const made = browser.connect(
        { access, threadId, tabId: tab, maxWidth: 1_280, maxHeight: 1_280, interactive: false },
        {
          onFrame: painter.paint,
          onViewport: () => {},
          onConnectedChange: (connected) => setStatus((now) => (now === "live" && !connected ? "again" : now)),
          onUnauthorized: fail,
          onGone: fail,
          onHostSetup: fail,
          onUnavailable: fail,
        },
      );
      stop = () => {
        made.stop();
        painter.stop();
      };
      setStream(made);
    };
    start().catch(fail);
    return () => {
      isOver = true;
      setStream(null);
      stop();
    };
  }, [api, environmentId, threadId, tab]);
  useEffect(() => stream?.setPaused(!around.seen), [stream, around.seen]);
  return (
    <View {...around} status={status}>
      <canvas ref={picture} hidden={status === "connecting" || status === "failed"} />
    </View>
  );
}

function nameOf({ navStatus: { title, url } }: FleetPreview["sessions"][string]): string {
  if (title) return title;
  return url && URL.canParse(url) ? new URL(url).host || url : "New tab";
}

export function BrowserBody({ card, seen }: TileProps<ScreenTile>) {
  const { api } = useCanvas();
  // Plain reads, so they are asked again with every change of the board.
  const preview = useBoard(() => (card ? api.previews()[`${card.ref.environmentId}:${card.ref.threadId}`] : undefined));
  const sessions = Object.values(preview?.sessions ?? {}).filter(({ tabId }) => !preview?.suppressedTabIds.has(tabId) && !preview?.closingTabIds.has(tabId));
  const runtimeOf = (tab: string) => (card && api.runtimeId?.(card.ref, preview?.serverEpoch ?? null, tab)) ?? "";
  const here = useBoard(() => sessions.filter(({ tabId }) => viewOf(runtimeOf(tabId))).map(({ tabId }) => tabId), sameList);
  const tabs = sessions.map((tab) => ({ id: tab.tabId, name: nameOf(tab), isStreamed: tab.runtime === "server" && !here.includes(tab.tabId) }));
  return (
    <Screens choices={tabs} first={preview?.activeTabId} seen={seen}>
      {({ id, isStreamed }, around) =>
        isStreamed && card ? <StreamedTab thread={card.ref} tab={id} around={around} /> : <OpenTab runtime={runtimeOf(id)} around={around} />
      }
    </Screens>
  );
}
