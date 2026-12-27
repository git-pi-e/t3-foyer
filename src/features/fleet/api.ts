import type {
  FleetActions,
  FleetCore,
  FleetRouter,
  FleetScreens,
  FleetTerminal,
  FleetTools,
  FleetUsage,
  ThreadRef,
} from "../../host/fleetTypes";

/** What Fleet's own code gets. It treats every optional part as one that may be missing. */
export interface FleetApi
  extends FleetCore,
    Partial<FleetTools>,
    Partial<Pick<FleetTerminal, "loadTerminal">>,
    Partial<Omit<FleetScreens, "previews">>,
    Partial<FleetActions>,
    Partial<FleetUsage> {
  readonly router: FleetRouter;
  readonly previews: FleetScreens["previews"];
  readonly canDraw: boolean;
  /** Null leaves the terminal with Fleet's own light or dark colours. */
  readonly terminalTheme: (element: HTMLElement, theme: string) => object | null;
  /** Puts T3's chat into an element, and returns what takes it out again. */
  readonly mountChat?: ((element: HTMLElement, thread: ThreadRef) => () => void) | undefined;
  readonly engageChat: (element: HTMLElement, engaged: boolean) => void;
}

export interface FleetBoard {
  readonly open: () => void;
  readonly close: () => void;
  readonly isOpen: () => boolean;
}
