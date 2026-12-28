// The props Foyer reads from each upstream component it wraps.
// The files in ./checks prove that the upstream component still has them.

interface ProjectRef {
  readonly environmentId: string;
  readonly projectId: string;
}

export interface LayoutProps {
  readonly children: React.ReactNode;
  readonly showSidebar?: boolean | undefined;
}

export interface SidebarTopProps {
  readonly isSearching: boolean;
}

export interface HeroProps {
  readonly draftId: string | null;
  readonly activeProjectRef: ProjectRef | null;
}

export interface HeaderProps {
  readonly activeThreadEnvironmentId: string;
  readonly activeThreadId: string;
  readonly isServerThread: boolean;
  readonly activeProject: { readonly environmentId: string; readonly id: string } | null;
  readonly rightPanelOpen: boolean;
}

export interface ComposerBarProps {
  readonly routeKind: "server" | "draft";
  readonly isSendBusy: boolean;
  readonly multipleModelsEnabled: boolean;
  readonly multipleModelSelections: ReadonlyArray<unknown> | null;
  readonly selectedModelSelection: unknown;
  readonly onMultipleModelSelectionsChange: (next: never) => void;
  readonly modelPickerOpen: boolean;
  readonly onModelPickerOpenChange: (open: boolean) => void;
  readonly workspaceCwd: string | null;
  readonly routeThreadRef: { readonly environmentId: string; readonly threadId: string };
}

export interface ComposerProps {
  readonly pendingUserInputs: ReadonlyArray<unknown>;
  readonly onSend: (...args: never[]) => void;
  readonly promptRef: { current: string };
  readonly routeThreadRef: { readonly environmentId: string; readonly threadId: string };
}
