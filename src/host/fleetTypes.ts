// What Fleet reads from T3 and what it calls.
// The fleet*.ts files beside this one check T3's real objects against these shapes.

export interface ThreadRef {
  readonly environmentId: string;
  readonly threadId: string;
}

type Text = string | null | undefined;

export interface FleetMachine {
  readonly environmentId: string;
  readonly environmentLabel: string;
  readonly connectionState: string;
}

export interface FleetProject {
  readonly environmentId: string;
  readonly id: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly archivedAt?: Text;
  readonly isScratch?: boolean | undefined;
}

export interface FleetThread {
  readonly environmentId: string;
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly archivedAt: Text;
  readonly deletedAt: Text;
  readonly updatedAt: Text;
  readonly settledAt: Text;
  readonly settledOverride: Text;
  readonly snoozedUntil?: Text;
  readonly lastVisitedAt?: Text;
  readonly worktreePath: Text;
  readonly branch: Text;
  readonly providerInstanceId: string;
  readonly modelSelection: { readonly instanceId: string; readonly model: string };
  readonly lineage: {
    readonly parentThreadId: Text;
    readonly relationshipToParent: Text;
    readonly sideChat?: boolean | undefined;
    readonly workflowStep?: boolean | undefined;
  };
  readonly hasPendingApprovals: boolean;
  readonly hasPendingUserInput: boolean;
  readonly pendingSubagentRequest?: Text;
  readonly runningSubagentCount?: number | undefined;
  readonly latestRun: {
    readonly runId: string;
    readonly status: string;
    readonly startedAt: Text;
    readonly completedAt: Text;
  } | null;
  readonly source: { readonly latestVisibleMessage?: { readonly text: string } | null | undefined };
}

export interface FleetServer {
  readonly settings: { readonly enableDeviceSupport: boolean };
  readonly environment: { readonly platform: { readonly os: string } };
  readonly availableEditors: ReadonlyArray<string>;
  readonly providers: ReadonlyArray<{
    readonly instanceId: string;
    readonly enabled: boolean;
    readonly status: string;
    readonly models: ReadonlyArray<{ readonly slug: string; readonly name: string }>;
  }>;
}

/** Where Fleet can take T3's window. */
export type FleetPlace =
  | { readonly to: "/$environmentId/$threadId"; readonly params: ThreadRef; readonly replace?: boolean }
  | { readonly to: "/usage" }
  | { readonly href: string; readonly replace?: boolean };

export interface FleetRouter {
  readonly state: { readonly location: { readonly href: string } };
  readonly navigate: (place: FleetPlace) => Promise<void>;
}

/** The parts Fleet cannot draw a canvas without. Fleet hands T3's own atoms back to T3's store. */
export interface FleetCore {
  readonly store: object;
  readonly machines: object;
  readonly projects: object;
  readonly threads: object;
  readonly detail: object;
  readonly families: object;
  readonly config: object;
  readonly status: (thread: never) => string;
  readonly run: (...args: never[]) => Promise<unknown>;
}

export interface FleetTools {
  readonly terminal: object;
  readonly git: object;
  readonly loadShell: () => Promise<object>;
}

export interface FleetTerminal {
  readonly loadTerminal: () => Promise<{ readonly renderer: object; readonly host: object }>;
  /** T3's own terminal colours for this place in the page. */
  readonly readTerminalTheme: (element: HTMLElement) => object;
}

export interface FleetScreens {
  readonly previews: () => object;
  readonly runtimeId: (...args: never[]) => string;
  readonly loadBrowser: () => Promise<object>;
  readonly devices: object;
  readonly deviceAccess: (...args: never[]) => Promise<object | null>;
  readonly loadDevice: () => Promise<object>;
}

export interface FleetNewThread {
  readonly replace?: boolean;
  readonly prompt?: string;
}

export interface FleetActions {
  readonly threadCommands: object;
  readonly composerDrafts: () => object;
  readonly scratch: (environmentId: string) => Promise<{ readonly id: string } | null>;
  readonly newThread: (
    project: { readonly environmentId: string; readonly projectId: string },
    options: FleetNewThread,
  ) => Promise<{ readonly threadId: string; readonly draftId: string } | null>;
}

export interface FleetUsage {
  readonly aggregateUsage: (rows: never) => object;
  /** T3's own logo for each provider, as SVG markup. */
  readonly providerIcons: Readonly<Record<string, { readonly svg: string }>>;
}

export interface ChatCard {
  readonly element: HTMLElement;
  readonly ref: ThreadRef;
  /** Whether someone is using the chat now. Only then does T3 count the thread as read. */
  readonly engaged: boolean;
}
