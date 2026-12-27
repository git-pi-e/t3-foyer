// Runs Fleet, the canvas of every thread, from Foyer's own switches and T3's own data.
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";

import { readConfig } from "../../core/config";
import { fleetCore, useFleetRouter } from "../../host/fleet";
import { useFleetActions } from "../../host/fleetActions";
import { FleetChatView } from "../../host/fleetChat";
import { fleetScreens } from "../../host/fleetScreens";
import { fleetTerminal } from "../../host/fleetTerminal";
import { fleetTools } from "../../host/fleetTools";
import type { ChatCard, FleetActions, FleetRouter, ThreadRef } from "../../host/fleetTypes";
import { fleetUsage } from "../../host/fleetUsage";
import { Boundary, reportFault } from "../../kernel/slot";
import { toast } from "../../ui/kit";
import type { FleetApi, FleetBoard } from "./api";
import { InUse } from "./visits";

let cards: ReadonlyArray<ChatCard> = [];
const listeners = new Set<() => void>();

function publish(next: ReadonlyArray<ChatCard>) {
  cards = next;
  for (const listener of listeners) listener();
}

/**
 * T3 leaves room under the messages for its composer, from the composer's height on screen.
 * On a zoomed canvas that height is scaled, so inside a card the composer reports its real one.
 */
function keepRealHeight(element: HTMLElement) {
  const observer = new MutationObserver(() => {
    const composer = element.querySelector<HTMLElement>("[data-chat-composer-overlay]");
    if (!composer) return;
    observer.disconnect();
    composer.getBoundingClientRect = () => {
      const { x, y, width } = HTMLElement.prototype.getBoundingClientRect.call(composer);
      return new DOMRect(x, y, width, composer.offsetHeight);
    };
  });
  observer.observe(element, { childList: true, subtree: true });
  return () => observer.disconnect();
}

function mountChat(element: HTMLElement, ref: ThreadRef) {
  const stop = keepRealHeight(element);
  publish([...cards, { element, ref, engaged: false }]);
  return () => {
    stop();
    publish(cards.filter((card) => card.element !== element));
  };
}

function engageChat(element: HTMLElement, engaged: boolean) {
  if (cards.some((card) => card.element === element && card.engaged !== engaged)) {
    publish(cards.map((card) => (card.element === element ? { ...card, engaged } : card)));
  }
}

/** One of T3's parts, or null when it is off in this build or fails. Fleet works without any of them. */
function part<T>(name: string, get: () => T | null): T | null {
  try {
    return get();
  } catch (error) {
    reportFault(name, error);
    return null;
  }
}

let fits: boolean | null = null;

/** Whether this build has the parts the canvas cannot do without. */
export function fleetFits(): boolean {
  fits ??= part("fleet", fleetCore) !== null;
  return fits;
}

let actions: FleetActions | null = null;
let router: FleetRouter | null = null;
let board: Promise<FleetBoard> | null = null;

/** Fleet asks for each part when it needs it, so a switch works while the canvas is open. */
function createApi(): FleetApi | null {
  const core = fleetCore();
  if (!core || !router) return null;
  const tools = part("fleet tools", fleetTools);
  const terminal = part("fleet terminals", fleetTerminal);
  const screens = part("fleet screens", fleetScreens);
  const usage = part("fleet usage", fleetUsage);
  const on = () => readConfig().features;
  return {
    ...core,
    router,
    engageChat,
    get mountChat() {
      return on().fleetChats ? mountChat : undefined;
    },
    get canDraw() {
      return on().fleetDrawing;
    },
    get git() {
      return tools?.git;
    },
    get terminal() {
      return on().fleetTerminals ? tools?.terminal : undefined;
    },
    get loadTerminal() {
      return on().fleetTerminals ? terminal?.loadTerminal : undefined;
    },
    get loadShell() {
      return tools?.loadShell;
    },
    terminalTheme: (element, theme) =>
      terminal && theme === (document.documentElement.classList.contains("dark") ? "dark" : "light")
        ? terminal.readTerminalTheme(element)
        : null,
    previews: () => (on().fleetScreens && screens ? screens.previews() : {}),
    get devices() {
      return on().fleetScreens ? screens?.devices : undefined;
    },
    ...(screens
      ? {
          runtimeId: screens.runtimeId,
          loadBrowser: screens.loadBrowser,
          deviceAccess: screens.deviceAccess,
          loadDevice: screens.loadDevice,
        }
      : {}),
    get threadCommands() {
      return actions?.threadCommands;
    },
    get composerDrafts() {
      return actions?.composerDrafts;
    },
    get scratch() {
      return actions?.scratch;
    },
    get newThread() {
      return actions?.newThread;
    },
    ...(usage
      ? {
          aggregateUsage: usage.aggregateUsage,
          providerIcons: part("fleet provider icons", () => usage.providerIcons) ?? {},
        }
      : {}),
  } as FleetApi;
}

/** Opens the canvas. The first time also loads it. */
export function openFleet() {
  board ??= import("./load").then(({ install }) => {
    const api = createApi();
    if (!api) throw new Error("T3 Code changed the parts that the canvas needs.");
    return install(api);
  });
  board
    .then(({ isOpen, open }) => {
      if (!isOpen()) open();
    })
    .catch((error: unknown) => {
      board = null;
      reportFault("fleet", error);
      toast("Fleet could not open. Customize Foyer → Health says why.");
    });
}

function Actions() {
  const current = useFleetActions();
  useEffect(() => {
    actions = current;
  }, [current]);
  return null;
}

function Chats() {
  const shown = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => cards,
  );
  return shown.map(({ element, ref, engaged }) =>
    createPortal(
      <Boundary name="fleet chats" fallback={<p>This chat could not be shown. Click the card’s title to open it.</p>}>
        <InUse value={engaged}>
          <FleetChatView
            thread={ref}
            onLeave={() => {
              void board?.then(({ close }) => close());
              void router?.navigate({ to: "/$environmentId/$threadId", params: ref });
            }}
          />
        </InUse>
      </Boundary>,
      element,
      JSON.stringify([ref.environmentId, ref.threadId]),
    ),
  );
}

/** Lives in Foyer's root, because the chats inside cards need T3's providers around them. */
export function FleetHost() {
  const current = useFleetRouter();
  useEffect(() => {
    router = current;
  }, [current]);
  return (
    <>
      <Boundary name="fleet sessions">
        <Actions />
      </Boundary>
      <Chats />
    </>
  );
}
