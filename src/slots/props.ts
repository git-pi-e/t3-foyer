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
  /** Whether the list of models is open. T3 keeps it in a store, so the bar does not draw again for it. */
  readonly modelPickerOpen: {
    readonly getState: () => boolean;
    readonly setState: (open: boolean) => void;
    readonly subscribe: (listener: () => void) => () => void;
  };
  readonly workspaceCwd: string | null;
  readonly routeThreadRef: { readonly environmentId: string; readonly threadId: string };
}

export interface ComposerProps {
  readonly pendingUserInputs: ReadonlyArray<unknown>;
  readonly onSend: (...args: never[]) => void;
  readonly promptRef: { current: string };
  /** A thread, or the id of a draft that is no thread yet. */
  readonly composerDraftTarget: string | { readonly environmentId: string; readonly threadId: string };
  readonly onChangeActivePendingUserInputCustomAnswer: (
    questionId: string,
    value: string,
    cursor: number,
    expandedCursor: number,
    besideMention: boolean,
  ) => void;
  readonly routeThreadRef: { readonly environmentId: string; readonly threadId: string };
}

export interface QuestionProps {
  readonly pendingUserInputs: ReadonlyArray<{
    readonly requestId: string;
    readonly questions: ReadonlyArray<{
      readonly id: string;
      readonly multiSelect?: boolean | undefined;
      readonly allowCustomAnswer?: boolean | undefined;
      readonly required?: boolean | undefined;
      readonly minSelections?: number | undefined;
      readonly options: ReadonlyArray<{ readonly label: string; readonly value?: string | undefined }>;
    }>;
  }>;
  readonly threadRef: { readonly environmentId: string; readonly threadId: string };
  readonly disabled?: boolean | undefined;
  readonly answers: Readonly<
    Record<
      string,
      { readonly selectedOptionValues?: ReadonlyArray<string> | undefined; readonly customAnswer?: string | undefined }
    >
  >;
  readonly questionIndex: number;
  readonly onToggleOption: (questionId: string, optionValue: string) => boolean;
  readonly onAdvance: () => void;
}

/** T3's copy button, which stands under each message. */
export interface MessageProps {
  readonly text: string;
  /** Only given when it copies something else than the message. */
  readonly label?: string | undefined;
}

/** T3's bar beside words that are selected in a reply. */
export interface SelectionProps {
  readonly dismiss: () => void;
  /** Only given for a page inside a frame, where the chat's own selection means nothing. */
  readonly className?: string | undefined;
}

export interface LinkMenuItem {
  readonly id: string;
  readonly label: string;
  readonly children?: ReadonlyArray<LinkMenuItem> | undefined;
}

/** What T3 hands to the function that opens the menu of a link. */
export interface LinkMenuProps {
  showContextMenu(items: ReadonlyArray<LinkMenuItem>, position: { readonly x: number; readonly y: number }): Promise<string | null>;
  readonly openInPreview: (href: string) => Promise<void>;
}

/** What T3 hands to the function that opens an address in its own browser. */
export interface OpenLinkProps {
  readonly url: string;
  readonly profileId?: string | undefined;
}

export interface DocumentProps {
  readonly text: string;
  readonly loading?: boolean | undefined;
  /** T3 only gives this for a file it can save. */
  readonly onTaskListChange?: unknown;
  readonly cwd: string;
  readonly relativePath: string;
  readonly threadRef: { readonly environmentId: string; readonly threadId: string };
}
