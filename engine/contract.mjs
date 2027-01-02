// Every place Foyer touches T3 Code, in one list.
// Foyer never edits an upstream file.
// `foyer check` tests this list against the T3 release being built.
// A slot or capability that no longer fits is switched off for that build, and the rest still ships.

/** @typedef {{ id: string, module: string, export: string, label: string, isFunction?: boolean }} Slot */

/**
 * One upstream component each, or a function that takes one object.
 * The build swaps the module for a thin wrapper that runs the original and lets Foyer add to it.
 * @type {Slot[]}
 */
export const SLOTS = [
  {
    id: "layout",
    module: "components/AppSidebarLayout",
    export: "AppSidebarLayout",
    label: "App layout",
  },
  {
    id: "sidebarTop",
    module: "components/sidebar/SidebarThreadHeader",
    export: "SidebarThreadHeader",
    label: "Sidebar, under search",
  },
  {
    id: "hero",
    module: "components/chat/DraftHeroHeadline",
    export: "DraftHeroHeadline",
    label: "New thread headline",
  },
  {
    id: "header",
    module: "components/chat/ChatHeader",
    export: "ChatHeader",
    label: "Chat header",
  },
  {
    id: "composerBar",
    module: "components/chat/ComposerControlsBar",
    export: "ComposerControlsBar",
    label: "Composer controls",
  },
  {
    id: "composer",
    module: "components/chat/ChatComposer",
    export: "ChatComposer",
    label: "Composer send",
  },
  {
    id: "visits",
    module: "components/chat/ThreadVisitWatermark",
    export: "ThreadVisitWatermark",
    label: "Read marks",
  },
  {
    id: "questions",
    module: "components/chat/ComposerPendingUserInputPanel",
    export: "ComposerPendingUserInputPanel",
    label: "Question card",
  },
  {
    id: "document",
    module: "components/files/ChunkedMarkdown",
    export: "ChunkedMarkdown",
    label: "Markdown files",
  },
  {
    id: "message",
    module: "components/chat/MessageCopyButton",
    export: "MessageCopyButton",
    label: "Buttons under a message",
  },
  {
    id: "selection",
    module: "components/chat/AssistantSelectionMenu",
    export: "AssistantSelectionMenu",
    label: "Bar for selected words",
  },
  {
    id: "linkMenu",
    module: "components/chat/externalLinkContextMenu",
    export: "showExternalLinkContextMenu",
    label: "Menu of a link",
    isFunction: true,
  },
  {
    id: "openLink",
    module: "browser/openFileInPreview",
    export: "openUrlInPreview",
    label: "Links in T3’s browser",
    isFunction: true,
  },
];

/**
 * One file each in src/host, and the only files that import T3's data and actions.
 * Each has a twin in src/host/stubs that returns empty data and does nothing.
 */
export const CAPABILITIES = [
  { id: "threads", label: "Threads" },
  { id: "projects", label: "Projects" },
  { id: "navigation", label: "Navigation and new threads" },
  { id: "files", label: "Files" },
  { id: "schedules", label: "Scheduled tasks" },
  { id: "workflows", label: "Workflow runs" },
  { id: "themes", label: "Themes" },
  { id: "projectIcon", label: "Project icons" },
  { id: "markdown", label: "Markdown preview" },
  { id: "artifacts", label: "Thread artifacts" },
  { id: "activity", label: "Live activity" },
  { id: "repository", label: "Git check for Compare" },
  { id: "changes", label: "Changed files" },
  { id: "usage", label: "Cache and tokens" },
  { id: "replies", label: "Text of the last reply" },
  { id: "decisions", label: "Answers to question cards" },
  { id: "addProject", label: "Adding a project" },
  { id: "projectFilter", label: "Project filter of the thread list" },
  { id: "messageTools", label: "Thread of a message" },
  { id: "family", label: "Subagents of a thread" },
  { id: "edits", label: "Recorded edits" },
  { id: "draft", label: "Pictures and notes in a message" },
  { id: "browserProfiles", label: "Browser profiles" },
  { id: "fleet", label: "Fleet canvas" },
  { id: "fleetActions", label: "New sessions in Fleet" },
  { id: "fleetChat", label: "Chats in Fleet" },
  { id: "fleetScreens", label: "Screens in Fleet" },
  { id: "fleetTerminal", label: "Terminals in Fleet" },
  { id: "fleetTools", label: "Git and machine checks in Fleet" },
  { id: "fleetUsage", label: "Provider logos in Fleet" },
];

/** Attributes in T3's markup that Foyer's stylesheet relies on. */
export const DOM_HOOKS = [
  "data-chat-header",
  "data-workspace-area",
  "data-chat-composer-overlay",
  "data-chat-composer-stack",
  "data-chat-composer-form",
  "data-chat-column",
  "data-thread-details-card",
  "data-panel-layout-controls",
  'data-slot="composer-host"',
  'data-slot="composer-shell"',
  'data-slot="composer-context-strip"',
  'data-slot="sidebar-inset"',
  'data-slot="sidebar-wrapper"',
  'data-slot="sidebar-inner"',
  'data-slot="sidebar-content"',
  "data-server-browser-surface",
];
