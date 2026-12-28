// The files in a project that explain it, to people or to agents.

/** Asked for one by one, because T3 answers each search with a limited number of files. */
export const GUIDE_SEARCHES = [
  "agents.md",
  "claude.md",
  "gemini.md",
  "readme",
  "contributing.md",
  "architecture.md",
  "copilot-instructions.md",
  ".cursorrules",
] as const;

// In the order they are listed.
const KINDS = [
  /^agents(?:\.[\w-]+)?\.md$/i,
  /^claude(?:\.[\w-]+)?\.md$/i,
  /^gemini\.md$/i,
  /^(?:copilot-instructions\.md|\.cursorrules|\.windsurfrules)$/i,
  /^readme(?:(?:[._-][\w-]+)*\.(?:mdx?|txt|rst))?$/i,
  /^contributing(?:\.(?:mdx?|txt))?$/i,
  /^architecture\.mdx?$/i,
  /^(?:roadmap|todo|status|plan|changelog)\.(?:mdx?|txt)$/i,
];
// Packages that were installed or built here come with guides of their own.
const FOREIGN = /(?:^|\/)(?:\.claude\/worktrees|node_modules|vendor|dist|build|target|venv|site-packages|__pycache__|\.(?!github\/|claude\/|cursor\/)[^/]+)\//;

/**
 * Whether a search that T3 cut short left guides out.
 * T3 also finds paths that are only a little like the name, and lists them last.
 * So guides are missing only when the list still had some at its end, of the kind that is shown here.
 */
export const leftOut = (paths: ReadonlyArray<string>): boolean => paths.slice(-20).some(isGuide);

const kindOf = (path: string) => KINDS.findIndex((kind) => kind.test(path.slice(path.lastIndexOf("/") + 1)));
const isGuide = (path: string) => kindOf(path) >= 0 && !FOREIGN.test(path);

export interface GuideGroup {
  /** The folder right below the project, or empty for the project's own files. */
  readonly folder: string;
  readonly paths: ReadonlyArray<string>;
}

/** The guides among `paths`, by the folder they lie in. Those of the project come first. */
export function guidesIn(paths: ReadonlyArray<string>): ReadonlyArray<GuideGroup> {
  const groups = new Map<string, string[]>();
  for (const path of new Set(paths)) {
    if (!isGuide(path)) continue;
    const folder = path.includes("/") ? path.slice(0, path.indexOf("/")) : "";
    groups.set(folder, [...(groups.get(folder) ?? []), path]);
  }
  const depth = (path: string) => path.split("/").length;
  return [...groups]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([folder, found]) => ({
      folder,
      paths: found.sort((a, b) => depth(a) - depth(b) || kindOf(a) - kindOf(b) || a.localeCompare(b)),
    }));
}
