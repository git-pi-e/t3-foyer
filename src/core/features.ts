// What each switch in the settings is called, and which parts of T3 it needs.
import type { FeatureId } from "./config";

export interface FeatureInfo {
  readonly id: FeatureId;
  readonly label: string;
  readonly detail: string;
  /** Slot ids the feature cannot work without. */
  readonly slots: ReadonlyArray<string>;
  /** Capability ids the feature cannot work without. */
  readonly needs: ReadonlyArray<string>;
}

export const FEATURE_GROUPS: ReadonlyArray<{
  readonly label: string;
  readonly features: ReadonlyArray<FeatureInfo>;
}> = [
  {
    label: "Home",
    features: [
      {
        id: "greeting",
        label: "Greeting",
        detail: "Good morning, with your name and a line under it",
        slots: ["hero"],
        needs: [],
      },
      {
        id: "dashboard",
        label: "Dashboard cards",
        detail: "The cards under the composer on a new thread",
        slots: ["hero"],
        needs: [],
      },
      {
        id: "hideDetails",
        label: "Hide T3’s details card on Home",
        detail: "The floating card with the branch and changes covers the dashboard",
        slots: ["hero"],
        needs: [],
      },
      {
        id: "cardInbox",
        label: "Inbox card",
        detail: "Approvals, questions, failed runs and what is running",
        slots: ["hero"],
        needs: ["threads", "navigation"],
      },
      {
        id: "cardResume",
        label: "Pick up where you left off",
        detail: "Finished threads and recent projects with their next step",
        slots: ["hero"],
        needs: ["threads", "projects", "navigation"],
      },
      {
        id: "cardBars",
        label: "Activity bars",
        detail: "Busiest projects, or your own numbers from a file",
        slots: ["hero"],
        needs: ["threads", "projects"],
      },
      {
        id: "cardTrends",
        label: "Trend lines",
        detail: "Threads per model over time, or your own numbers",
        slots: ["hero"],
        needs: ["threads"],
      },
      {
        id: "cardLoops",
        label: "Scheduled tasks card",
        detail: "Upcoming runs, with a button to run one now",
        slots: ["hero"],
        needs: ["schedules"],
      },
      {
        id: "cardNotes",
        label: "Notes card",
        detail: "A scratchpad saved on this device",
        slots: ["hero"],
        needs: [],
      },
      {
        id: "askBar",
        label: "Ask my brain",
        detail: "Ask your notes a question, or save a new note",
        slots: ["hero"],
        needs: ["navigation", "files"],
      },
      {
        id: "insight",
        label: "Insight pill",
        detail: "One short fact about your week. Click for the next one",
        slots: ["hero"],
        needs: ["threads", "projects"],
      },
    ],
  },
  {
    label: "Look",
    features: [
      {
        id: "wallpaper",
        label: "Wallpaper",
        detail: "A photo or drawing behind Home, Foyer’s pages and your chats, each with its own choice",
        slots: ["layout", "hero"],
        needs: [],
      },
      {
        id: "t3Icons",
        label: "One set of icons",
        detail: "Draws T3’s own icons like Foyer’s. Off, T3 keeps the ones it ships",
        slots: [],
        needs: [],
      },
      {
        id: "wallpaperSwitcher",
        label: "Wallpaper button",
        detail: "Every wallpaper in a list in the header, with a button to add your own",
        slots: ["header"],
        needs: [],
      },
      {
        id: "composerGlass",
        label: "Glass composer",
        detail: "Lets the wallpaper show through the composer on Home",
        slots: ["hero"],
        needs: [],
      },
      {
        id: "composerAccent",
        label: "Composer tint",
        detail: "A soft band of theme colours along the composer’s controls",
        slots: ["layout"],
        needs: [],
      },
      {
        id: "sidebarAurora",
        label: "Sidebar tint",
        detail: "A soft wash of theme colours behind the sidebar",
        slots: ["layout"],
        needs: [],
      },
      {
        id: "focusMode",
        label: "Focus mode",
        detail: "A header button that hides everything but the composer",
        slots: ["header", "hero"],
        needs: [],
      },
    ],
  },
  {
    label: "Composer",
    features: [
      {
        id: "composerModes",
        label: "One, Compare, Swarm",
        detail: "Run one agent, several models side by side, or a team",
        slots: ["composerBar", "composer"],
        needs: [],
      },
      {
        id: "answerNotes",
        label: "Notes on answers",
        detail: "Pick an answer to an agent’s question and send a note along with it",
        slots: ["questions", "composer"],
        needs: [],
      },
      {
        id: "boxComments",
        label: "Mark a place",
        detail: "Draw a box on a picture, PDF or page, and say what should change",
        slots: ["header", "composer", "layout"],
        needs: ["draft"],
      },
    ],
  },
  {
    label: "Header",
    features: [
      {
        id: "headerDecisions",
        label: "Decisions",
        detail: "What you decided in this project, and what is still open there",
        slots: ["header"],
        needs: ["threads", "navigation"],
      },
      {
        id: "saveDecisions",
        label: "Save as decision",
        detail: "A button under your messages and the last reply of each turn, which adds what was decided there. Needs Decisions",
        slots: ["message", "header"],
        needs: ["messageTools", "threads", "navigation"],
      },
      {
        id: "headerArtifacts",
        label: "Artifacts",
        detail: "The HTML pages, plans, pull requests and issues of a thread",
        slots: ["header"],
        needs: ["artifacts"],
      },
      {
        id: "headerActivity",
        label: "Live activity",
        detail: "A panel beside the chat with the files an agent reads and changes, and its Git commands",
        slots: ["header"],
        needs: ["activity", "projects"],
      },
      {
        id: "headerLoops",
        label: "Loops",
        detail: "The scheduled tasks of this project",
        slots: ["header"],
        needs: ["schedules"],
      },
      {
        id: "headerContext",
        label: "Context",
        detail: "Every README, AGENTS.md, CLAUDE.md and other guide in the project’s folders, with its links and notes",
        slots: ["header"],
        needs: ["files", "projects"],
      },
      {
        id: "headerUsage",
        label: "Cache and tokens",
        detail: "How long the prompt cache stays warm, and what the thread and its subagents have used",
        slots: ["header"],
        needs: ["usage"],
      },
    ],
  },
  {
    label: "Agents’ work",
    features: [
      {
        id: "writtenQuestions",
        label: "Written questions",
        detail: "Lists threads that ended with a question or a next step in plain text, in the Inbox and Open Loops",
        slots: ["layout"],
        needs: ["threads", "replies"],
      },
      {
        id: "clashWarnings",
        label: "Same file warning",
        detail: "Says so when two agents of the open thread change one file within five minutes",
        slots: ["header"],
        needs: ["activity", "family", "projects"],
      },
      {
        id: "documentChanges",
        label: "Keep or undo in documents",
        detail: "Goes through each change agents made to a Markdown file, in T3’s rendered view (the eye button)",
        slots: ["document"],
        needs: ["edits", "family"],
      },
    ],
  },
  {
    label: "Sidebar",
    features: [
      {
        id: "sidebarNav",
        label: "Navigation",
        detail: "Home, Open Loops, Library and your own links",
        slots: ["sidebarTop"],
        needs: ["navigation"],
      },
      {
        id: "sidebarCategories",
        label: "Categories",
        detail: "All, Builds, Brand and any others you name. One shows only its projects’ threads, and T3 notifies you about those only",
        slots: ["sidebarTop"],
        needs: ["projects"],
      },
      {
        id: "sidebarProjects",
        label: "Projects of a category",
        detail: "A fold above the threads that leads to each project’s page",
        slots: ["sidebarTop"],
        needs: ["projects", "navigation"],
      },
      {
        id: "categorySwipe",
        label: "Swipe between categories",
        detail: "Two fingers sideways on the sidebar go from one category to the next, like workspaces",
        slots: ["sidebarTop"],
        needs: ["projects", "projectFilter"],
      },
      {
        id: "sidebarRouted",
        label: "Routed",
        detail: "Threads that an agent or a schedule started",
        slots: ["sidebarTop"],
        needs: ["threads"],
      },
      {
        id: "sidebarAgents",
        label: "Agents and functions",
        detail: "Your agents and active scheduled tasks",
        slots: ["sidebarBottom"],
        needs: ["providers"],
      },
      {
        id: "nextWaiting",
        label: "Next waiting thread",
        detail: "A button in the sidebar, and ⌘⌥J, that go to the next thread that waits for your answer",
        slots: ["sidebarBottom"],
        needs: ["threads", "navigation"],
      },
      {
        id: "sidebarStatus",
        label: "Status line",
        detail: "How many threads need you, and how many are running",
        slots: ["sidebarBottom"],
        needs: ["threads"],
      },
      {
        id: "sidebarAppearance",
        label: "Light and dark button",
        detail: "Switches the theme’s appearance",
        slots: ["sidebarBottom"],
        needs: ["appearance"],
      },
    ],
  },
  {
    label: "Fleet",
    features: [
      {
        id: "fleet",
        label: "Fleet",
        detail: "Every thread on one canvas, across your machines, with notes, web previews and Git changes",
        slots: [],
        needs: ["fleet"],
      },
      {
        id: "fleetChats",
        label: "Chats inside cards",
        detail: "Make a card large enough and it shows the whole conversation",
        slots: [],
        needs: ["fleet", "fleetChat"],
      },
      {
        id: "fleetDrawing",
        label: "Drawing",
        detail: "Pen, shapes, text, sticky notes, pictures and arrows on the canvas",
        slots: [],
        needs: ["fleet"],
      },
      {
        id: "fleetTerminals",
        label: "Terminals and machine checks",
        detail: "Runs commands on your machines when you open a terminal, a machine’s details or a merge",
        slots: [],
        needs: ["fleet", "fleetTools"],
      },
      {
        id: "fleetScreens",
        label: "Browser and device screens",
        detail: "Watch the browser tabs, phones and simulators that a thread uses",
        slots: [],
        needs: ["fleet", "fleetScreens"],
      },
    ],
  },
  {
    label: "Pages",
    features: [
      {
        id: "projectPage",
        label: "Project page",
        detail: "Next step, recent conversations and context for a project",
        slots: ["layout"],
        needs: ["projects", "navigation"],
      },
      {
        id: "openLoopsPage",
        label: "Open Loops page",
        detail: "Everything waiting, stopped, finished or running",
        slots: ["layout"],
        needs: ["threads", "navigation"],
      },
      {
        id: "vaultPage",
        label: "Library page",
        detail: "Browse your notes folder",
        slots: ["layout"],
        needs: ["files", "navigation"],
      },
      {
        id: "shortcuts",
        label: "Keyboard shortcuts",
        detail: "⌘⌥G Home, ⌘⌥O Open Loops, ⌘⌥L Library, ⌘⌥K Fleet, ⌘⌥Y activity, ⌘⌥X mark a place, ⌘⌥[ and ⌘⌥] categories, ⌘⌥F focus, ⌘⌥, settings",
        slots: ["layout"],
        needs: ["navigation"],
      },
    ],
  },
];

/** Why a feature cannot work in this build, or null when it can. */
export function whyOff(
  feature: FeatureInfo,
  offSlots: ReadonlyArray<FoyerOffPart>,
  offCapabilities: ReadonlyArray<FoyerOffPart>,
): string | null {
  const missing =
    offSlots.find(({ id }) => feature.slots.includes(id)) ??
    offCapabilities.find(({ id }) => feature.needs.includes(id));
  return missing ? `Off in this build, because T3 Code changed: ${missing.label}` : null;
}
