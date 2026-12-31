// What the canvas reads from T3 and what it calls.
// The fleet*.ts files beside this one check T3's real objects against these shapes.

export interface ThreadRef {
  readonly environmentId: string;
  readonly threadId: string;
}

type Text = string | null | undefined;

/** One of T3's live values. The canvas only hands it back to T3's store. */
export interface FleetAtom<out A> {
  readonly read: (get: never) => A;
}

export interface FleetStore {
  readonly get: <A>(atom: FleetAtom<A>) => A;
  /** Returns what ends the subscription. */
  readonly subscribe: <A>(atom: FleetAtom<A>, listener: (value: A) => void) => () => void;
  readonly refresh: (atom: FleetAtom<unknown>) => void;
}

/** An answer from a machine. `Initial` means that it has not come yet. */
export type FleetResult<A> =
  | { readonly _tag: "Initial"; readonly waiting: boolean }
  | { readonly _tag: "Success"; readonly value: A; readonly timestamp: number; readonly waiting: boolean }
  | { readonly _tag: "Failure"; readonly cause: unknown; readonly waiting: boolean };

/** Something T3 can be told to do. The two types only exist for the checker. */
export interface FleetCommand<in Input, out Output> {
  readonly label: string;
  readonly takes?: (input: Input) => void;
  readonly gives?: Output;
}

/** The promise can also reject. */
export type FleetRun = <Input, Output>(
  store: FleetStore,
  command: FleetCommand<Input, Output>,
  target: { readonly environmentId: string; readonly input: Input },
  options: { readonly reportFailure: false },
) => Promise<Exclude<FleetResult<Output>, { readonly _tag: "Initial" }>>;

/** A live value for one machine and one question. */
export type FleetQuery<Input, Output> = (target: {
  readonly environmentId: string;
  readonly input: Input;
}) => FleetAtom<FleetResult<Output>>;

export interface FleetMachine {
  readonly environmentId: string;
  readonly environmentLabel: string;
  readonly connectionState: string;
  readonly isEnabled: boolean;
}

export interface FleetProject {
  readonly environmentId: string;
  readonly id: string;
  readonly title: string;
  readonly workspaceRoot: string;
  readonly archivedAt?: Text;
  readonly deletedAt?: Text;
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
  /** The thread on another machine that handed this one its work. */
  readonly delegatedFrom?: ThreadRef | null | undefined;
  /** `departed` means that it now lives on another machine. */
  readonly handoff: { readonly state: string } | null;
  readonly hasPendingApprovals: boolean;
  readonly hasPendingUserInput: boolean;
  readonly pendingSubagentRequest?: Text;
  readonly pendingGuestMessageCount?: number | undefined;
  readonly runningSubagentCount?: number | undefined;
  readonly latestRun: {
    readonly runId: string;
    readonly status: string;
    readonly requestedAt: Text;
    readonly startedAt: Text;
    readonly completedAt: Text;
  } | null;
  readonly source: {
    readonly latestVisibleMessage?: { readonly text: string } | null | undefined;
    readonly lastError?: Text;
  };
}

interface Moment {
  readonly epochMilliseconds: number;
}

/** One step of a thread. Which fields it has depends on its type, and any T3 release can add a type. */
export interface FleetStep {
  readonly type: string;
  readonly text?: string;
  readonly input?: unknown;
  readonly output?: unknown;
  readonly fileName?: string;
  readonly toolName?: string | null;
}

export interface FleetSubagent {
  readonly id: string;
  readonly runId: string | null;
  readonly childThreadId: string | null;
  readonly remoteChild?: ThreadRef | undefined;
  readonly parentNodeId: string;
  readonly status: string;
  readonly title: string | null;
  readonly prompt: string;
  readonly progress?: string | undefined;
  readonly result: string | null;
  readonly model: string | null;
  readonly startedAt: Moment | null;
  readonly updatedAt: Moment;
}

/** A thread with everything in it. Only read for the few that need it. */
export interface FleetDetail {
  readonly projection: {
    readonly thread: { readonly activeProviderThreadId: string | null };
    readonly visibleTurnItems: ReadonlyArray<{ readonly item: FleetStep }>;
    readonly subagents: ReadonlyArray<FleetSubagent>;
    readonly providerThreads: ReadonlyArray<{
      readonly id: string;
      readonly ownerNodeId: string | null;
      readonly contextUsage?: { readonly usedTokens: number; readonly maxTokens?: number | undefined } | null | undefined;
    }>;
    readonly providerTurns: ReadonlyArray<{
      readonly providerThreadId: string;
      readonly tokenUsage?: { readonly usedTokens: number; readonly maxTokens?: number | null | undefined } | undefined;
    }>;
  };
}

export interface FleetLimitWindow {
  readonly id: string;
  readonly kind: string;
  readonly label: string;
  readonly usedPercent: number;
  readonly resetsAt?: string | undefined;
  readonly windowDurationMins?: number | undefined;
}

export interface FleetLimits {
  readonly checkedAt: string;
  readonly windows: ReadonlyArray<FleetLimitWindow>;
  readonly credentialFingerprint?: string | undefined;
  readonly needsUsageAccess?: true | undefined;
  readonly unavailable?: { readonly reason: string; readonly message?: string | undefined } | undefined;
  readonly externalUsage?: { readonly label: string; readonly url: string } | undefined;
}

export interface FleetProvider {
  readonly instanceId: string;
  readonly driver: string;
  readonly displayName?: string | undefined;
  readonly accentColor?: string | undefined;
  readonly enabled: boolean;
  readonly installed: boolean;
  readonly status: string;
  readonly auth: {
    readonly email?: string | undefined;
    readonly label?: string | undefined;
    readonly workspaceId?: string | undefined;
  };
  readonly usageLimits?: FleetLimits | undefined;
}

/** A hub that reports the limits of many accounts at once. */
export interface FleetLimitSource {
  readonly id: string;
  readonly label: string;
  readonly checkedAt: string;
  readonly error?: string | undefined;
  readonly accounts: ReadonlyArray<{
    readonly id: string;
    readonly driver: string;
    readonly email?: string | undefined;
    readonly plan?: string | undefined;
    readonly workspaceId?: string | undefined;
    readonly usageLimits: FleetLimits;
  }>;
  readonly quotaAccounts?:
    | ReadonlyArray<{ readonly id: string; readonly label: string; readonly windows: ReadonlyArray<FleetLimitWindow> }>
    | undefined;
}

export interface FleetServer {
  readonly environment: { readonly platform: { readonly os: string } };
  readonly availableEditors: ReadonlyArray<string>;
  readonly providers: ReadonlyArray<FleetProvider>;
  readonly usageLimitSources?: ReadonlyArray<FleetLimitSource> | undefined;
}

export interface FleetResources {
  readonly sampledAt: number;
  /** From 0 to 1. */
  readonly cpuUtilization: number | null;
  readonly cpuCount: number;
  readonly availableMemoryBytes: number;
  readonly totalMemoryBytes: number;
  readonly diskFreeBytes?: number | null;
  readonly diskTotalBytes?: number | null;
}

/** Where the canvas can take T3's window. */
export type FleetPlace =
  | { readonly to: "/$environmentId/$threadId"; readonly params: ThreadRef; readonly replace?: boolean }
  | { readonly to: "/usage" }
  | { readonly href: string; readonly replace?: boolean };

export interface FleetRouter {
  readonly state: { readonly location: { readonly href: string } };
  readonly navigate: (place: FleetPlace) => Promise<void>;
}

/** The parts the canvas cannot do without. It hands T3's own atoms back to T3's store. */
export interface FleetCore {
  readonly store: FleetStore;
  readonly machines: { readonly environmentsAtom: FleetAtom<ReadonlyArray<FleetMachine>> };
  readonly projects: { readonly projectsAtom: FleetAtom<ReadonlyArray<FleetProject>> };
  readonly threads: { readonly visibleThreadShellsAtom: FleetAtom<ReadonlyArray<FleetThread>> };
  readonly detail: { readonly threadAtom: (ref: ThreadRef) => FleetAtom<FleetDetail | null> };
  /** Loads a thread's subagents into the list of threads, until the returned function is called. */
  readonly families: {
    readonly mount: (store: FleetStore, environmentId: string, threadId: string) => () => void;
  };
  readonly config: {
    readonly configValueAtom: (environmentId: string) => FleetAtom<FleetServer | null>;
    readonly liveHostResources: FleetQuery<object, FleetResources>;
  };
  /** T3's own word for what a thread is doing. */
  readonly status: (thread: FleetThread) => string;
  readonly run: FleetRun;
}

export interface FleetPullRequest {
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly state: string;
  readonly isDraft?: boolean | undefined;
}

export interface FleetGitStatus {
  readonly isRepo: boolean;
  readonly refName: string | null;
  readonly headSha?: string | undefined;
  readonly hasWorkingTreeChanges: boolean;
  readonly workingTree: {
    readonly files: ReadonlyArray<{ readonly path: string; readonly insertions: number; readonly deletions: number }>;
    readonly fileCount?: number | undefined;
    readonly insertions: number;
    readonly deletions: number;
  };
  readonly aheadCount: number;
  readonly behindCount: number;
  readonly pr: FleetPullRequest | null;
}

export interface TerminalRef {
  readonly threadId: string;
  readonly terminalId: string;
}

interface TerminalStart extends TerminalRef {
  readonly cwd: string;
  readonly cols: number;
  readonly rows: number;
}

/** What a shell has said. Offsets count from its first character, so a reader knows what is new and what was trimmed. */
export interface FleetTerminalState {
  readonly status: string;
  readonly error: string | null;
  readonly pid: number | null;
  readonly output: {
    readonly chunks: ReadonlyArray<{ readonly startOffset: number; readonly data: string }>;
    readonly nextOffset: number;
    readonly generation: number;
    readonly resetVersion: number;
  };
}

/** Ports of another machine, brought to this one. Only the desktop app can. */
export interface FleetPorts {
  readonly sharesLoopback: (environmentId: string) => Promise<boolean>;
  readonly listPortForwards: () => Promise<
    ReadonlyArray<{ readonly environmentId: string; readonly remotePort: number; readonly localPort: number }>
  >;
  readonly forwardPort: (environmentId: string, remotePort: number) => Promise<{ readonly localPort: number }>;
}

export interface FleetTools {
  readonly terminal: {
    readonly open: FleetCommand<TerminalStart, { readonly pid: number | null }>;
    /** At most 65,536 UTF-16 units at a time. */
    readonly write: FleetCommand<
      TerminalRef & { readonly data: string; readonly binary?: boolean; readonly reply?: boolean; readonly expectedPid?: number },
      unknown
    >;
    readonly resize: FleetCommand<TerminalRef & { readonly cols: number; readonly rows: number }, unknown>;
    readonly close: FleetCommand<TerminalRef & { readonly deleteHistory: boolean }, unknown>;
    readonly attach: FleetQuery<TerminalStart & { readonly restartIfNotRunning: boolean }, FleetTerminalState>;
  };
  readonly git: {
    readonly status: FleetQuery<{ readonly cwd: string; readonly omitWorkingTreeFiles: boolean }, FleetGitStatus | null>;
  };
  readonly loadShell: () => Promise<{
    readonly openInEditor: FleetCommand<{ readonly cwd: string; readonly editor: "file-manager" }, unknown>;
  }>;
  /** Null in a plain browser. */
  readonly ports: () => FleetPorts | null;
}

export interface TerminalColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

export interface TerminalColors {
  readonly foreground: TerminalColor;
  readonly background: TerminalColor;
  readonly cursor: TerminalColor;
  readonly palette?: ReadonlyArray<TerminalColor>;
  readonly selectionBackground?: string;
}

/** T3's terminal, drawing into an element. */
export interface TerminalSurface {
  readonly cols: number;
  readonly rows: number;
  readonly write: (data: string) => void;
  readonly resetAndWrite: (data: string) => void;
  readonly setTheme: (theme: TerminalColors) => void;
  readonly setVisible: (visible: boolean) => void;
  readonly fit: () => boolean;
  readonly focus: () => void;
  readonly dispose: () => void;
}

export interface TerminalRenderer {
  readonly create: (
    mount: HTMLElement,
    options: {
      readonly theme: TerminalColors;
      readonly font?: { readonly size?: number };
      readonly visible?: boolean;
      readonly onData: (data: string) => void;
      readonly onBinary: (data: string) => void;
      /** The terminal's own answers to the program in it. */
      readonly onReply: (data: string) => void;
      readonly onResize: (cols: number, rows: number) => void;
      readonly onSelectionChange: () => void;
      /** False keeps the key from the terminal. */
      readonly beforeKey: (event: KeyboardEvent) => boolean;
      readonly onLinkActivate: (text: string, event: MouseEvent) => void;
      readonly host?: object;
    },
  ) => Promise<TerminalSurface>;
}

export interface FleetTerminal {
  readonly loadTerminal: () => Promise<{ readonly renderer: TerminalRenderer; readonly host: object }>;
  /** T3's own terminal colours for this place in the page, or null before the first terminal has loaded. */
  readonly readTerminalTheme: (element: HTMLElement) => TerminalColors | null;
}

export interface FleetPreview {
  readonly sessions: Readonly<
    Record<
      string,
      {
        readonly tabId: string;
        readonly runtime?: string | undefined;
        readonly navStatus: { readonly _tag: string; readonly url?: string; readonly title?: string };
      }
    >
  >;
  readonly activeTabId: string | null;
  readonly serverEpoch: string | null;
  readonly suppressedTabIds: ReadonlySet<string>;
  readonly closingTabIds: ReadonlySet<string>;
}

/** Proof that this window may watch a screen. Only T3's own code looks inside. */
export interface StreamAccess {
  readonly httpBase: string;
}

export interface BrowserStream {
  readonly access: (environmentId: string) => Promise<StreamAccess | null>;
  readonly painter: (
    canvas: HTMLCanvasElement,
    onPainted: () => void,
  ) => { readonly paint: (frame: ArrayBuffer) => void; readonly stop: () => void };
  readonly connect: (
    target: {
      readonly access: StreamAccess;
      readonly threadId: string;
      readonly tabId: string;
      readonly maxWidth: number;
      readonly maxHeight: number;
      readonly interactive: false;
    },
    events: {
      readonly onFrame: (frame: ArrayBuffer) => void;
      readonly onViewport: (size: { readonly width: number; readonly height: number }) => void;
      readonly onConnectedChange: (connected: boolean) => void;
      readonly onUnauthorized: () => void;
      readonly onGone: () => void;
      readonly onHostSetup: () => void;
      readonly onUnavailable: (reason: string) => void;
    },
  ) => { readonly setPaused: (paused: boolean) => void; readonly stop: () => void };
}

export interface FleetDevices {
  readonly sessions: ReadonlyArray<{
    readonly threadId: string;
    readonly hostId: string;
    readonly deviceId: string;
    readonly openedAt: string;
  }>;
  readonly devices: ReadonlyArray<{
    readonly id: string;
    readonly hostId: string;
    readonly platform: string;
    readonly name: string;
    readonly booted: boolean;
  }>;
  readonly hosts: ReadonlyArray<{ readonly id: string; readonly kind: string; readonly label: string }>;
}

export interface DeviceStream {
  readonly canvas: HTMLCanvasElement;
  readonly stream: {
    /** Both numbers go from 0 to 1 across the picture. */
    readonly sendTouch: (phase: "begin" | "move" | "end", x: number, y: number) => void;
    readonly sendKey: (event: KeyboardEvent, phase: "down" | "up") => void;
  };
  readonly state: {
    readonly status: string;
    readonly detail: string | undefined;
    readonly hasFrame: boolean;
    readonly mjpegUrl: string | null;
    readonly mjpegGeneration: number;
    readonly phoneUnavailable: boolean;
    readonly input: { readonly connected: boolean };
  };
}

export interface DeviceViewer {
  readonly fleetStream: (key: {
    readonly environmentId: string;
    readonly hostId: string;
    readonly deviceId: string;
    readonly platform: string;
    readonly access: StreamAccess;
    /** True for a host of the kind `simlock`. */
    readonly serveSimOnly: boolean;
    /** Passed on from `resolve` below. */
    readonly resolve: unknown;
    /** Different for each view, because one picture cannot be in two places. */
    readonly viewId: string;
  }) => FleetAtom<DeviceStream>;
  readonly resolve: unknown;
}

export interface FleetScreens {
  /** By machine and thread, as `machine:thread`. A plain read, so ask again after a change. */
  readonly previews: () => Readonly<Record<string, FleetPreview>>;
  readonly runtimeId: (ref: ThreadRef, serverEpoch: string | null, tabId: string) => string;
  readonly loadBrowser: () => Promise<BrowserStream>;
  readonly devices: { readonly state: FleetQuery<object, FleetDevices> };
  readonly deviceAccess: (environmentId: string, hostId: string) => Promise<StreamAccess | null>;
  readonly loadDevice: () => Promise<DeviceViewer>;
}

export interface FleetNewThread {
  readonly replace?: boolean;
}

/** A picture for a message that is not sent yet. */
export interface DraftPicture {
  readonly type: "image";
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly previewUrl: string;
  readonly file: File;
}

export interface StoredPicture {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly dataUrl: string;
}

/** The target is a thread, or the id of a draft. */
export interface FleetDrafts {
  /** Returns the ids of those it took. A full draft takes none. */
  readonly addImages: (target: ThreadRef | string, images: ReadonlyArray<DraftPicture>) => ReadonlyArray<string>;
  /** Keeps them over a reload. */
  readonly appendPersistedAttachments: (
    target: ThreadRef | string,
    images: ReadonlyArray<DraftPicture>,
    stored: ReadonlyArray<StoredPicture>,
  ) => Promise<boolean>;
}

export interface FleetActions {
  readonly threadCommands: {
    readonly settle: FleetCommand<{ readonly threadId: string }, unknown>;
  };
  readonly composerDrafts: () => FleetDrafts;
  readonly scratch: (environmentId: string) => Promise<{ readonly id: string } | null>;
  readonly newThread: (
    project: { readonly environmentId: string; readonly projectId: string },
    options: FleetNewThread,
  ) => Promise<{ readonly threadId: string; readonly draftId: string } | null>;
}

export interface FleetUsage {
  /** T3's own logo for each provider, as SVG markup. */
  readonly providerIcons: Readonly<Record<string, { readonly svg: string }>>;
}

export interface ChatCard {
  readonly element: HTMLElement;
  readonly ref: ThreadRef;
  /** Whether someone is using the chat now. Only then does T3 count the thread as read. */
  readonly engaged: boolean;
}
