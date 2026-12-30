// Everything the user can change, its defaults, and where it is stored.
import { useSyncExternalStore } from "react";

export const STORAGE_KEY = "foyer:config:v1";

export type FeatureId =
  | "greeting"
  | "dashboard"
  | "hideDetails"
  | "cardInbox"
  | "cardResume"
  | "cardBars"
  | "cardTrends"
  | "cardLoops"
  | "cardNotes"
  | "askBar"
  | "insight"
  | "composerModes"
  | "answerNotes"
  | "boxComments"
  | "composerGlass"
  | "composerAccent"
  | "wallpaper"
  | "wallpaperSwitcher"
  | "t3Icons"
  | "focusMode"
  | "headerDecisions"
  | "saveDecisions"
  | "headerArtifacts"
  | "headerActivity"
  | "headerLoops"
  | "headerContext"
  | "headerUsage"
  | "clashWarnings"
  | "writtenQuestions"
  | "documentChanges"
  | "sidebarNav"
  | "sidebarCategories"
  | "sidebarProjects"
  | "categorySwipe"
  | "sidebarRouted"
  | "sidebarAgents"
  | "sidebarStatus"
  | "nextWaiting"
  | "sidebarAppearance"
  | "sidebarAurora"
  | "projectPage"
  | "openLoopsPage"
  | "vaultPage"
  | "fleet"
  | "fleetChats"
  | "fleetDrawing"
  | "fleetTerminals"
  | "fleetScreens"
  | "shortcuts";

export type CardId = "inbox" | "resume" | "bars" | "trends" | "loops" | "notes";
export type NavTarget =
  | "home"
  | "loops"
  | "vault"
  | "fleet"
  | "schedules"
  | "usage"
  | "pullRequests"
  | "issues"
  | "workflows"
  | "settings"
  | "project"
  | "link";

export interface NavItem {
  readonly id: string;
  readonly label: string;
  readonly icon: string;
  readonly target: NavTarget;
  /** A project key for `project`, a folder in the vault for `vault`, or an address for `link`. */
  readonly value: string;
  readonly more: boolean;
}

export const CATEGORY_COLOURS = ["blue", "teal", "green", "amber", "orange", "red", "pink", "violet"] as const;
export const MOST_CATEGORIES = 12;

export interface Category {
  readonly id: string;
  readonly label: string;
  /** One of Foyer's icons, and one of the colours above. Both can be empty. */
  readonly icon?: string | undefined;
  readonly colour?: string | undefined;
}

export interface ProjectNotes {
  readonly category: string;
  readonly tags: ReadonlyArray<string>;
  readonly link: string;
  readonly nextStep: string;
  readonly nextStepAt: number;
}

export interface FoyerConfig {
  readonly version: 1;
  readonly name: string;
  readonly subtitle: string;
  readonly features: Readonly<Record<FeatureId, boolean>>;
  readonly home: {
    readonly columns: ReadonlyArray<ReadonlyArray<CardId>>;
    readonly inboxLimit: number;
    readonly resumeLimit: number;
    readonly days: number;
    readonly notes: string;
  };
  readonly glass: {
    readonly tone: "auto" | "theme" | "light" | "dark";
    readonly opacity: number;
    readonly blur: number;
    readonly radius: number;
  };
  readonly wallpaper: {
    /** The name of a wallpaper, "auto" for the one that belongs to the theme, or "none". */
    readonly home: string;
    /** The same for Foyer's own pages and for conversations, or "same" to follow Home. */
    readonly pages: string;
    readonly chats: string;
    readonly dim: number;
    readonly blur: number;
  };
  readonly nav: ReadonlyArray<NavItem>;
  readonly categories: ReadonlyArray<Category>;
  readonly projects: Readonly<Record<string, ProjectNotes>>;
  readonly vault: {
    readonly path: string;
    readonly inboxFolder: string;
    readonly projectsFolder: string;
    readonly askProject: string;
    readonly askPrompt: string;
  };
  readonly data: {
    /** A JSON file on this machine that fills the bars and trends cards. Empty uses T3's own data. */
    readonly metricsFile: string;
  };
  readonly swarm: {
    readonly count: number;
    readonly prompt: string;
  };
  readonly prompts: {
    readonly brief: string;
    readonly plan: string;
  };
}

export const FEATURE_IDS: ReadonlyArray<FeatureId> = [
  "greeting",
  "dashboard",
  "hideDetails",
  "cardInbox",
  "cardResume",
  "cardBars",
  "cardTrends",
  "cardLoops",
  "cardNotes",
  "askBar",
  "insight",
  "composerModes",
  "answerNotes",
  "boxComments",
  "composerGlass",
  "composerAccent",
  "wallpaper",
  "wallpaperSwitcher",
  "t3Icons",
  "focusMode",
  "headerDecisions",
  "saveDecisions",
  "headerArtifacts",
  "headerActivity",
  "headerLoops",
  "headerContext",
  "headerUsage",
  "clashWarnings",
  "writtenQuestions",
  "documentChanges",
  "sidebarNav",
  "sidebarCategories",
  "sidebarProjects",
  "categorySwipe",
  "sidebarRouted",
  "sidebarAgents",
  "sidebarStatus",
  "nextWaiting",
  "sidebarAppearance",
  "sidebarAurora",
  "projectPage",
  "openLoopsPage",
  "vaultPage",
  "fleet",
  "fleetChats",
  "fleetDrawing",
  "fleetTerminals",
  "fleetScreens",
  "shortcuts",
];

const all = (value: boolean) =>
  Object.fromEntries(FEATURE_IDS.map((id) => [id, value])) as Record<FeatureId, boolean>;

export const PRESETS: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  readonly features: Readonly<Record<FeatureId, boolean>>;
}> = [
  {
    id: "foyer",
    label: "Foyer",
    detail: "The full front page, sidebar and pages. The composer’s colour strip and two cards stay off.",
    features: { ...all(true), cardLoops: false, cardNotes: false, composerAccent: false },
  },
  {
    id: "calm",
    label: "Calm",
    detail: "Greeting, inbox, recent work and the status line. No wallpaper.",
    features: {
      ...all(false),
      greeting: true,
      dashboard: true,
      cardInbox: true,
      cardResume: true,
      composerModes: true,
      answerNotes: true,
      headerDecisions: true,
      headerUsage: true,
      writtenQuestions: true,
      sidebarNav: true,
      sidebarStatus: true,
      nextWaiting: true,
      openLoopsPage: true,
      projectPage: true,
      shortcuts: true,
    },
  },
  {
    id: "all",
    label: "Everything",
    detail: "Every feature, with the scheduled tasks and notes cards.",
    features: all(true),
  },
  {
    id: "stock",
    label: "Stock T3 Code",
    detail: "Turns everything off. The Customize button stays in the sidebar.",
    features: all(false),
  },
];

const FLEET: NavItem = { id: "fleet", label: "Fleet", icon: "fleet", target: "fleet", value: "", more: false };

export const DEFAULT_CONFIG: FoyerConfig = {
  version: 1,
  name: "",
  subtitle: "What are you curious about today?",
  features: PRESETS[0]!.features,
  home: {
    columns: [["inbox", "loops"], ["resume", "notes"], ["bars", "trends"]],
    inboxLimit: 5,
    resumeLimit: 6,
    days: 7,
    notes: "",
  },
  glass: { tone: "auto", opacity: 62, blur: 22, radius: 18 },
  wallpaper: {
    home: "auto",
    pages: "same",
    chats: "none",
    dim: 18,
    blur: 0,
  },
  nav: [
    { id: "home", label: "Home", icon: "home", target: "home", value: "", more: false },
    { id: "loops", label: "Open Loops", icon: "checklist", target: "loops", value: "", more: false },
    { id: "library", label: "Library", icon: "library", target: "vault", value: "", more: false },
    FLEET,
    {
      id: "schedules",
      label: "Scheduled tasks",
      icon: "repeat",
      target: "schedules",
      value: "",
      more: true,
    },
    { id: "usage", label: "Usage", icon: "chart", target: "usage", value: "", more: true },
    {
      id: "pulls",
      label: "Pull requests",
      icon: "pull",
      target: "pullRequests",
      value: "",
      more: true,
    },
    {
      id: "workflows",
      label: "Workflows",
      icon: "workflow",
      target: "workflows",
      value: "",
      more: true,
    },
  ],
  categories: [
    { id: "builds", label: "Builds" },
    { id: "brand", label: "Brand" },
    { id: "work", label: "Work" },
    { id: "fun", label: "Fun" },
    { id: "setup", label: "Setup" },
  ],
  projects: {},
  vault: {
    path: "",
    inboxFolder: "00-inbox",
    projectsFolder: "20-projects",
    askProject: "",
    askPrompt: "Answer from my personal vault at {vault}. Name the notes you used.\n\n{question}",
  },
  data: { metricsFile: "" },
  swarm: {
    count: 4,
    prompt:
      "Work on this as a swarm. Split it into independent parts and give each part to its own subagent, up to {count} at once. Check their results against each other, then combine them into one answer.\n\n{prompt}",
  },
  prompts: {
    brief: "Read this project and write a short brief: where it stands, what is blocked, and the best next step.",
    plan: "Draft a plan for this next step. Do not change any files yet.\n\n{step}",
  },
};

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, fallback: string, max = 4_000) =>
  typeof value === "string" ? value.slice(0, max) : fallback;
const flag = (value: unknown, fallback: boolean) => (typeof value === "boolean" ? value : fallback);
const within = (value: unknown, fallback: number, min: number, max: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;
const oneOf = <T extends string>(value: unknown, options: ReadonlyArray<T>, fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback;
const strings = (value: unknown, fallback: ReadonlyArray<string>, max = 60) =>
  Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string").slice(0, max)
    : fallback;

const CARDS: ReadonlyArray<CardId> = ["inbox", "resume", "bars", "trends", "loops", "notes"];
const TARGETS: ReadonlyArray<NavTarget> = [
  "home",
  "loops",
  "vault",
  "fleet",
  "schedules",
  "usage",
  "pullRequests",
  "issues",
  "workflows",
  "settings",
  "project",
  "link",
];

function readColumns(value: unknown, fallback: FoyerConfig["home"]["columns"]) {
  if (!Array.isArray(value)) return fallback;
  const seen = new Set<CardId>();
  const columns = value.slice(0, 3).map((column) =>
    strings(column, []).filter((id): id is CardId => {
      if (!CARDS.includes(id as CardId) || seen.has(id as CardId)) return false;
      seen.add(id as CardId);
      return true;
    }),
  );
  while (columns.length < 3) columns.push([]);
  // A card added by a later Foyer version joins the last column instead of going missing.
  columns[2]!.push(...CARDS.filter((id) => !seen.has(id)));
  return columns;
}

function readNav(
  value: unknown,
  fallback: ReadonlyArray<NavItem>,
  savedBeforeFleet: boolean,
): ReadonlyArray<NavItem> {
  if (!Array.isArray(value)) return fallback;
  const items = value.filter(isObject).slice(0, 30).map((item, index) => ({
    id: text(item.id, `nav-${index}`, 80),
    label: text(item.label, "Untitled", 60),
    icon: text(item.icon, "circle", 40),
    target: oneOf(item.target, TARGETS, "home"),
    value: text(item.value, "", 1_000),
    more: flag(item.more, false),
  }));
  // A saved list has no room for an item that came later, so Fleet joins it once, above the More items.
  if (!savedBeforeFleet || items.some(({ target }) => target === "fleet")) return items;
  const place = items.findIndex(({ more }) => more);
  return items.toSpliced(place < 0 ? items.length : place, 0, FLEET);
}

function readProjects(value: unknown): Record<string, ProjectNotes> {
  if (!isObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value)
      .filter((entry): entry is [string, Json] => isObject(entry[1]))
      .slice(0, 500)
      .map(([key, notes]) => [
        key,
        {
          category: text(notes.category, "", 80),
          tags: strings(notes.tags, [], 8),
          link: text(notes.link, "", 1_000),
          nextStep: text(notes.nextStep, "", 500),
          nextStepAt: within(notes.nextStepAt, 0, 0, Number.MAX_SAFE_INTEGER),
        },
      ]),
  );
}

/**
 * What a switch that came after the save starts as.
 * Someone who chose Stock or Calm gets the same answer that starting point gives today.
 */
function newSwitches(saved: Json, base: FoyerConfig["features"]): FoyerConfig["features"] {
  const known = FEATURE_IDS.filter((id) => typeof saved[id] === "boolean");
  // A handful of switches, as in a hand-written file, says nothing about a starting point.
  if (known.length < FEATURE_IDS.length / 2) return base;
  return PRESETS.find(({ features }) => known.every((id) => saved[id] === features[id]))?.features ?? base;
}

/** Reads any saved or imported value. Wrong or missing parts take the defaults. */
/** A file edited by hand can leave an id out or use one twice. Moving one of the two would then lose the other. */
function withOwnId(entry: Category, index: number, all: ReadonlyArray<Category>): Category {
  if (entry.id !== "" && all.findIndex(({ id }) => id === entry.id) === index) return entry;
  // The same each time, because the settings are read again in every window.
  let id = `category-${index}`;
  while (all.some((other) => other.id === id)) id += "+";
  return { ...entry, id };
}

/** Before each place had a choice of its own, there was one wallpaper and a setting for how far it went. */
function readPlaces(saved: Json, base: FoyerConfig["wallpaper"]) {
  const { active, show } = saved;
  const before = { home: ["none", "none"], pages: ["same", "none"], everywhere: ["same", "same"] }[String(show)] ?? [base.pages, base.chats];
  // A theme's own picture was an entry of its own once, and Automatic shows it.
  const read = (value: unknown, fallback: string) => (value === "theme" ? "auto" : text(value, fallback, 120));
  return {
    home: read(saved.home ?? active, base.home),
    pages: read(saved.pages, before[0]!),
    chats: read(saved.chats, before[1]!),
  };
}

export function normalizeConfig(value: unknown, base: FoyerConfig = DEFAULT_CONFIG): FoyerConfig {
  if (!isObject(value)) return base;
  const part = (key: string): Json => (isObject(value[key]) ? (value[key] as Json) : {});
  const features = part("features");
  const unsaved = newSwitches(features, base.features);
  const home = part("home");
  const glass = part("glass");
  const wallpaper = part("wallpaper");
  const vault = part("vault");
  const swarm = part("swarm");
  const prompts = part("prompts");
  return {
    version: 1,
    name: text(value.name, base.name, 60),
    subtitle: text(value.subtitle, base.subtitle, 200),
    features: Object.fromEntries(
      FEATURE_IDS.map((id) => [id, flag(features[id], unsaved[id])]),
    ) as Record<FeatureId, boolean>,
    home: {
      columns: readColumns(home.columns, base.home.columns),
      inboxLimit: within(home.inboxLimit, base.home.inboxLimit, 1, 20),
      resumeLimit: within(home.resumeLimit, base.home.resumeLimit, 1, 20),
      days: within(home.days, base.home.days, 1, 60),
      notes: text(home.notes, base.home.notes, 20_000),
    },
    glass: {
      tone: oneOf(glass.tone, ["auto", "theme", "light", "dark"], base.glass.tone),
      opacity: within(glass.opacity, base.glass.opacity, 10, 100),
      blur: within(glass.blur, base.glass.blur, 0, 60),
      radius: within(glass.radius, base.glass.radius, 0, 32),
    },
    wallpaper: {
      ...readPlaces(wallpaper, base.wallpaper),
      dim: within(wallpaper.dim, base.wallpaper.dim, 0, 90),
      blur: within(wallpaper.blur, base.wallpaper.blur, 0, 40),
    },
    nav: readNav(value.nav, base.nav, isObject(value.features) && !("fleet" in value.features)),
    categories: Array.isArray(value.categories)
      ? value.categories
          .filter(isObject)
          .slice(0, MOST_CATEGORIES)
          .map((entry) => ({
            id: text(entry.id, "", 80),
            label: text(entry.label, "Untitled", 24),
            ...(text(entry.icon, "", 40) === "" ? {} : { icon: text(entry.icon, "", 40) }),
            ...(CATEGORY_COLOURS.some((name) => name === entry.colour) ? { colour: String(entry.colour) } : {}),
          }))
          .map(withOwnId)
      : base.categories,
    projects: isObject(value.projects) ? readProjects(value.projects) : base.projects,
    vault: {
      path: text(vault.path, base.vault.path, 1_000),
      inboxFolder: text(vault.inboxFolder, base.vault.inboxFolder, 200),
      projectsFolder: text(vault.projectsFolder, base.vault.projectsFolder, 200),
      askProject: text(vault.askProject, base.vault.askProject, 300),
      askPrompt: text(vault.askPrompt, base.vault.askPrompt),
    },
    data: { metricsFile: text(part("data").metricsFile, base.data.metricsFile, 1_000) },
    swarm: {
      count: Math.round(within(swarm.count, base.swarm.count, 2, 16)),
      prompt: text(swarm.prompt, base.swarm.prompt),
    },
    prompts: {
      brief: text(prompts.brief, base.prompts.brief),
      plan: text(prompts.plan, base.prompts.plan),
    },
  };
}

const builtDefaults = normalizeConfig(
  typeof __FOYER_DEFAULTS__ === "undefined" ? null : __FOYER_DEFAULTS__,
);

function load(): FoyerConfig {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return stored === null ? builtDefaults : normalizeConfig(JSON.parse(stored), builtDefaults);
  } catch {
    return builtDefaults;
  }
}

let current: FoyerConfig = typeof window === "undefined" ? builtDefaults : load();
const listeners = new Set<() => void>();

function publish(next: FoyerConfig) {
  current = next;
  for (const listener of listeners) listener();
}

if (typeof window !== "undefined") {
  // Another window of the app changed the settings.
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY) publish(load());
  });
}

export const readConfig = () => current;
export const defaultConfig = () => builtDefaults;

/** T3's icons are drawn before this file has loaded and read the storage themselves, so they are told what counts. */
const tellIcons = () => window.dispatchEvent(new CustomEvent("foyer:icons", { detail: current.features.t3Icons }));

/** Returns false when the browser refused to store the change, which then lasts until a reload. */
export function saveConfig(next: FoyerConfig): boolean {
  publish(next);
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    tellIcons();
    return true;
  } catch {
    return false;
  }
}

/**
 * Stores what switches newer than the last save start as, so code that reads the storage itself sees the same.
 * With nothing stored, nothing is written, because that would hold this device to today's defaults.
 */
export function settleConfig() {
  tellIcons();
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!isObject(stored) || !isObject(stored.features)) return;
    const { features } = stored;
    if (FEATURE_IDS.some((id) => typeof features[id] !== "boolean")) saveConfig(current);
  } catch {
    // Damaged settings stay as they are until the next change.
  }
}

export function updateConfig(change: (config: FoyerConfig) => FoyerConfig): boolean {
  return saveConfig(change(current));
}

export function subscribeConfig(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useConfig(): FoyerConfig {
  return useSyncExternalStore(subscribeConfig, readConfig);
}

export const EMPTY_NOTES: ProjectNotes = {
  category: "",
  tags: [],
  link: "",
  nextStep: "",
  nextStepAt: 0,
};

export function saveProjectNotes(key: string, change: Partial<ProjectNotes>) {
  return updateConfig((config) => ({
    ...config,
    projects: {
      ...config.projects,
      [key]: { ...(config.projects[key] ?? EMPTY_NOTES), ...change },
    },
  }));
}

export function setFeature(id: FeatureId, on: boolean) {
  return updateConfig((config) => ({ ...config, features: { ...config.features, [id]: on } }));
}
