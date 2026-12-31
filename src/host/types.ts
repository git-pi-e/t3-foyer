// Foyer's own view of T3's data.
// Features use these types and never see an upstream one.
import type { ButtonHTMLAttributes, ComponentType } from "react";

import type { ToolCall } from "../core/activity";
import type { Decision } from "../core/decisions";
import type { TurnUsage } from "../core/usage";

export type ThreadState =
  | "approval"
  | "input"
  | "plan"
  | "working"
  | "failed"
  | "limited"
  | "interrupted"
  | "ready";

export interface ThreadLink {
  readonly kind: "pull" | "issue";
  readonly label: string;
  readonly url: string;
}

export interface FoyerThread {
  readonly key: string;
  readonly environmentId: string;
  readonly id: string;
  /** `environment:project`, the key of one checkout on one machine. */
  readonly projectRef: string;
  readonly title: string;
  readonly state: ThreadState;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly completedAt: number | null;
  readonly workingSince: number | null;
  /** Finished since the user last opened it. */
  readonly unread: boolean;
  readonly settled: boolean;
  readonly pinned: boolean;
  readonly snoozed: boolean;
  readonly startedBy: "user" | "agent" | "system";
  readonly provider: string;
  readonly model: string;
  readonly error: string | null;
  readonly preview: string;
  readonly links: ReadonlyArray<ThreadLink>;
}

export interface FoyerProjectMember {
  readonly ref: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly root: string;
}

export interface FoyerProject {
  /** Stable across machines when the checkouts share a repository. */
  readonly key: string;
  readonly title: string;
  readonly pinned: boolean;
  readonly scratch: boolean;
  readonly updatedAt: number;
  readonly members: ReadonlyArray<FoyerProjectMember>;
  readonly webUrl: string;
  /** Passed back to the icon capability and read nowhere else. */
  readonly source: unknown;
}

/** The answered question cards in the loaded part of a thread. */
export interface FoyerAnswers {
  readonly decisions: ReadonlyArray<Decision>;
  /** When this was looked at, and when its first loaded step began. */
  readonly readAt: number;
  readonly oldest: number;
  readonly steps: number;
  /** Older pages exist. */
  readonly more: boolean;
  /** Names a part in the middle that T3 left out, or null. */
  readonly gap: string | null;
}

export interface FoyerSchedule {
  readonly id: string;
  readonly environmentId: string;
  /** `environment:project`, as in FoyerThread. */
  readonly projectRef: string;
  readonly title: string;
  readonly enabled: boolean;
  readonly nextRunAt: number | null;
  readonly lastRunAt: number | null;
  readonly lastStatus: "never" | "running" | "succeeded" | "failed";
  readonly lastError: string | null;
  readonly every: string;
}

export interface FoyerAgent {
  readonly key: string;
  readonly environmentId: string;
  readonly id: string;
  readonly name: string;
  readonly driver: string;
  readonly ready: boolean;
  readonly detail: string;
}

export interface FoyerEntry {
  readonly path: string;
  readonly name: string;
  readonly folder: boolean;
}

export interface FoyerFile {
  readonly text: string;
  readonly exists: boolean;
  readonly truncated: boolean;
}

export interface FoyerArtifact {
  readonly key: string;
  readonly kind: "file" | "plan" | "page" | "pull" | "issue";
  readonly label: string;
  readonly detail: string;
  /** When it was made, or 0 for a link. */
  readonly at: number;
  /** An address to open in the browser, or an empty string. */
  readonly url: string;
  /** An HTML file on the thread's machine, or an empty string. */
  readonly path: string;
  /** Passed back to the artifacts capability and read nowhere else. */
  readonly source: unknown;
}

export interface FoyerThreadRef {
  readonly environmentId: string;
  readonly id: string;
}

export interface FoyerAddProject {
  /** Whether T3's dialog is on screen. */
  readonly isOpen: boolean;
  /** Whether T3 went to a page while its dialog was open, which it does for the project it added or found. */
  readonly hasLanded: boolean;
  /** The project of the page T3 shows. */
  readonly shown: string | null;
  readonly open: () => void;
}

export interface FoyerProjectFilter {
  /** The projects T3's thread list is limited to. Empty means all. */
  readonly keys: ReadonlyArray<string>;
  readonly set: (keys: ReadonlyArray<string>) => void;
  /** Whether every machine is online and has sent its projects. */
  readonly ready: boolean;
  /** Machines the person hides in T3's menu. */
  readonly hidden: ReadonlyArray<string>;
  /** T3's own grouping of projects, which a setting there changes. */
  readonly groups: ReadonlyArray<{ readonly key: string; readonly refs: ReadonlyArray<string>; readonly listed: boolean }>;
}

export interface FoyerThreadPlace {
  readonly projectRef: string;
  readonly title: string;
}

export interface FoyerToolCalls {
  readonly calls: ReadonlyArray<ToolCall>;
  /** Steps of the turn at work that have started and not ended. */
  readonly running: ReadonlyArray<ToolCall>;
  /** Finished turns whose steps T3 has not sent yet, oldest first. */
  readonly folded: ReadonlyArray<{ readonly anchor: string; readonly steps: number }>;
  /** Older turns exist that the chat has not loaded at all. */
  readonly more: boolean;
}

export interface FoyerChanges {
  /** False for a folder that is under no repository. */
  readonly repository: boolean;
  /** The top of the checkout, which every path starts from. */
  readonly folder: string;
  readonly files: ReadonlyArray<{ readonly path: string; readonly added: number; readonly removed: number }>;
}

export interface FoyerTurn {
  readonly key: string;
  readonly number: number;
  readonly at: number;
  readonly files: ReadonlyArray<{
    readonly path: string;
    readonly added: number;
    readonly removed: number;
  }>;
  /** T3 sends only the first files of a very large turn, so this can be more than `files` holds. */
  readonly total: number;
}

/** How a save went. Nobody knows about `unknown`, because the answer never came. */
export type FoyerSaved = "saved" | "changed" | "busy" | "refused" | "unknown";

export interface FoyerUsage {
  readonly turns: ReadonlyArray<TurnUsage>;
  /** Tokens the next message sends along, or null when the agent does not say. */
  readonly context: number | null;
  readonly window: number | null;
  readonly cacheEndsAt: number | null;
  readonly cacheLifetime: number | null;
  readonly working: boolean;
  /** T3 has not sent every turn, so the sums are too low. */
  readonly partial: boolean;
}

export interface FoyerSubagent extends FoyerThreadRef {
  readonly name: string;
  readonly startedAt: number;
  /** Null while it works, and 0 when it ended at an unknown time. */
  readonly endedAt: number | null;
}

/** One finished edit. Its text is fetched on its own. */
export interface FoyerEdit {
  readonly id: string;
  readonly threadId: string;
  readonly revision: string;
  readonly at: number;
  readonly paths: ReadonlyArray<string>;
}

export interface FoyerRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A place the user drew a box around, for the message being written. */
export interface FoyerMark {
  readonly title: string;
  /** The file or address it came from. */
  readonly source: string;
  readonly comment: string;
  /** Where the box is, in words. */
  readonly place: string;
  readonly rect: FoyerRect;
  readonly picture: {
    readonly dataUrl: string;
    readonly width: number;
    readonly height: number;
    readonly cropRect: FoyerRect;
  } | null;
}

export interface Loaded<T> {
  readonly data: T | null;
  readonly error: string | null;
  readonly loading: boolean;
  readonly refresh: () => void;
}

export type FoyerView =
  | { readonly page: "project"; readonly key: string }
  | { readonly page: "loops" }
  | { readonly page: "vault"; readonly folder: string };

export type StockPage =
  | "schedules"
  | "usage"
  | "pullRequests"
  | "issues"
  | "workflows"
  | "settings"
  | "providers";

export type NewThreadResult = "opened" | "seeded" | "kept" | "failed";

export interface Navigation {
  readonly openThread: (environmentId: string, threadId: string) => void;
  readonly openHome: () => void;
  readonly openStock: (page: StockPage) => void;
  readonly openView: (view: FoyerView) => void;
  readonly closeView: () => void;
  /** Opens T3's own dialog for adding a project. */
  readonly addProject: () => void;
  /** Resolves to `kept` when the project's draft already had text, which stays as it was. */
  readonly newThread: (project: FoyerProjectMember, prompt?: string) => Promise<NewThreadResult>;
}

export interface Themes {
  readonly active: string;
  readonly published: ReadonlyArray<{ readonly id: string; readonly label: string }>;
  /** Returns false when T3 could not save the choice. */
  readonly choose: (id: string) => boolean;
}

export interface Location {
  readonly view: FoyerView | null;
  readonly path: string;
}

export type MessageButtonComponent = ComponentType<
  ButtonHTMLAttributes<HTMLButtonElement> & {
    readonly label: string;
    readonly inWords?: boolean | undefined;
    readonly "data-saved"?: string | undefined;
  }
>;

export type ProjectIconComponent = ComponentType<{
  readonly project: FoyerProject;
  readonly size: number;
}>;

export type MarkdownComponent = ComponentType<{
  readonly text: string;
  /** The machine that has the file. Without one, its pictures cannot be fetched. */
  readonly environmentId: string | null;
  /** The folder that the path, the links and the pictures are counted from. */
  readonly root: string;
  /** The file itself, inside that folder. */
  readonly path: string;
  /** A click on a link to another file in the folder. True means that the caller shows it. */
  readonly onOpen?: ((path: string) => boolean) | undefined;
}>;
