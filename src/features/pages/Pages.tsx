import { useLayoutEffect, useState, type ReactNode } from "react";

import { saveProjectNotes, updateConfig, useConfig, EMPTY_NOTES } from "../../core/config";
import { useStartThread, useWorkspace } from "../../core/data";
import { duration, foldersFirst, plural, when } from "../../core/format";
import { fill, inbox, nextStep, projectNamed, readyToReview, running, type ProjectActivity } from "../../core/model";
import { useFolder, useLocalEnvironment } from "../../host/files";
import { useLocation, useNavigation } from "../../host/navigation";
import type { FoyerEntry, FoyerRun, FoyerThread, FoyerView } from "../../host/types";
import { useOpenRun, useWorkflowRuns } from "../../host/workflows";
import { Boundary } from "../../kernel/slot";
import { Button, Empty, Icon, useNow } from "../../ui/kit";
import { ProjectIcon } from "../../ui/project-icon";
import { DecisionsButton, Group, LoopsButton } from "../header/Header";
import { FilePreview, ProjectContext } from "../header/panels";
import { useAsks } from "../review/asks";
import { WallpaperButton } from "../wallpaper/Picker";
import { PageWallpaper, useReportPlace, useWallpaperOf } from "../wallpaper/Wallpaper";
import { useVaultStep } from "./vault-step";

function PageFrame({
  crumbs,
  entry,
  children,
}: {
  readonly crumbs: ReadonlyArray<string>;
  /** The project that the page is about. */
  readonly entry?: ProjectActivity;
  readonly children: ReactNode;
}) {
  const hasWallpaper = useWallpaperOf("pages") !== null;
  return (
    <main className="fy-page" data-foyer-wall={hasWallpaper ? "page" : undefined}>
      <PageWallpaper />
      <header className="fy-page-header">
        <p>{crumbs.join(" / ")}</p>
        <div className="fy-header-controls" data-room="full">
          {/* The same tray as in a thread's header. */}
          <Group kind="lists" label="Lists">
            {entry ? (
              <Boundary name="header decisions">
                <DecisionsButton entry={entry} />
              </Boundary>
            ) : null}
            <Boundary name="header loops">
              <LoopsButton entry={entry} />
            </Boundary>
          </Group>
          <Group kind="look" label="Look">
            <WallpaperButton />
          </Group>
        </div>
      </header>
      <div className="fy-page-body">{children}</div>
    </main>
  );
}

const STEP_SOURCE = {
  note: "Your note",
  vault: "From status.md",
  thread: "Suggested",
  none: "",
} as const;

function NextStep({ entry }: { readonly entry: ProjectActivity }) {
  const config = useConfig();
  const start = useStartThread();
  const now = useNow();
  const { project } = entry;
  const fromVault = useVaultStep(project);
  const step = nextStep(config.projects[project.key], fromVault, entry.threads);
  const [draft, setDraft] = useState<string | null>(null);
  if (draft !== null) {
    return (
      <form
        className="fy-form"
        onSubmit={(event) => {
          event.preventDefault();
          saveProjectNotes(project.key, { nextStep: draft.trim(), nextStepAt: Date.now() });
          setDraft(null);
        }}
      >
        <label htmlFor="fy-step">Next step</label>
        <textarea
          id="fy-step"
          autoFocus
          rows={3}
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <div className="fy-actions">
          <Button type="submit" look="solid">
            Save
          </Button>
          <Button look="quiet" onClick={() => setDraft(null)}>
            Cancel
          </Button>
        </div>
      </form>
    );
  }
  return (
    <>
      <h3>Next step</h3>
      <p className="fy-step">{step.text || "Nothing planned yet."}</p>
      <div className="fy-actions">
        {step.text ? (
          <Button
            look="solid"
            onClick={() => void start(entry, fill(config.prompts.plan, { step: step.text }))}
          >
            Draft a plan
            <Icon name="arrow" size={15} />
          </Button>
        ) : null}
        <Button
          look="quiet"
          onClick={() => setDraft(step.source === "note" ? step.text : "")}
        >
          {step.source === "note" ? "Edit" : "Write your own"}
        </Button>
      </div>
      {step.at > 0 ? (
        <p className="fy-faint">
          {STEP_SOURCE[step.source]} · {when(step.at, now)}
        </p>
      ) : null}
    </>
  );
}

function ProjectDetails({ entry }: { readonly entry: ProjectActivity }) {
  const { categories, projects } = useConfig();
  const { key } = entry.project;
  const notes = projects[key] ?? EMPTY_NOTES;
  return (
    <div className="fy-details">
      <label>
        Category
        <select
          value={notes.category}
          onChange={(event) => saveProjectNotes(key, { category: event.currentTarget.value })}
        >
          <option value="">None</option>
          {categories.map(({ id, label }) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Tags
        <input
          defaultValue={notes.tags.join(", ")}
          placeholder="Live, Building"
          onBlur={(event) =>
            saveProjectNotes(key, {
              tags: event.currentTarget.value
                .split(",")
                .map((tag) => tag.trim())
                .filter(Boolean)
                .slice(0, 8),
            })
          }
        />
      </label>
      <label>
        Link
        <input
          type="url"
          defaultValue={notes.link}
          placeholder="https://example.com"
          onBlur={(event) => saveProjectNotes(key, { link: event.currentTarget.value.trim() })}
        />
      </label>
    </div>
  );
}

function ProjectPage({ projectKey }: { readonly projectKey: string }) {
  const config = useConfig();
  const navigation = useNavigation();
  const start = useStartThread();
  const { projects } = useWorkspace();
  const now = useNow();
  const [editing, setEditing] = useState(false);
  const entry = projectNamed(projects, projectKey);
  if (!entry) {
    return (
      <PageFrame crumbs={["Projects"]}>
        <section className="fy-sheet fy-sheet-narrow">
          <Empty>This project is not in T3 Code any more, or its machine is still connecting.</Empty>
          <Button onClick={navigation.openHome}>Go home</Button>
        </section>
      </PageFrame>
    );
  }
  const { project, threads } = entry;
  const category = config.categories.find(({ id }) => id === config.projects[project.key]?.category);
  return (
    <PageFrame crumbs={[category?.label ?? "Projects", project.title]} entry={entry}>
      <section className="fy-sheet">
        <header>
          <ProjectIcon project={project} size={24} />
          <h1>{project.title}</h1>
          <Button look="quiet" onClick={() => void start(entry)}>
            New chat here
          </Button>
          <span className="fy-spacer" />
          <Button look="quiet" icon="edit" aria-expanded={editing} onClick={() => setEditing(!editing)}>
            Details
          </Button>
          <Button look="quiet" icon="home" onClick={navigation.openHome}>
            Home
          </Button>
        </header>
        {editing ? <ProjectDetails key={project.key} entry={entry} /> : null}
        <div className="fy-sheet-columns">
          <div>
            <Boundary key={project.key} name="next step">
              <NextStep entry={entry} />
            </Boundary>
          </div>
          <div>
            <h3>
              <Icon name="chat" size={16} /> Recent conversations
            </h3>
            <ul className="fy-conversations">
              {threads.slice(0, 8).map((thread) => (
                <li key={thread.key}>
                  <button
                    type="button"
                    onClick={() => navigation.openThread(thread.environmentId, thread.id)}
                  >
                    <span>{thread.title}</span>
                    <time>{thread.state === "working" ? "working" : when(thread.updatedAt, now)}</time>
                  </button>
                </li>
              ))}
            </ul>
            {threads.length === 0 ? <Empty>No conversations yet.</Empty> : null}
          </div>
          <div>
            <h3>
              <Icon name="book" size={16} /> Project context
            </h3>
            <Boundary key={project.key} name="project context">
              <ProjectContext entry={entry} />
            </Boundary>
          </div>
        </div>
      </section>
    </PageFrame>
  );
}

function LoopGroup({
  title,
  threads,
  runs = [],
  empty,
  detail,
}: {
  readonly title: string;
  readonly threads: ReadonlyArray<FoyerThread>;
  /** Workflow runs, which have no project. */
  readonly runs?: ReadonlyArray<FoyerRun>;
  readonly empty: string;
  readonly detail: (thread: FoyerThread) => string;
}) {
  const navigation = useNavigation();
  const { projectOf } = useWorkspace();
  const openRun = useOpenRun();
  const count = threads.length + runs.length;
  return (
    <section className="fy-card">
      <header>
        <h2>{title}</h2>
        <div className="fy-aside">{count}</div>
      </header>
      <ul className="fy-rows">
        {threads.map((thread) => (
          <li key={thread.key}>
            <div className="fy-row-text">
              <strong>{thread.title}</strong>
              <span>
                {detail(thread)} · {projectOf(thread)?.title ?? "No project"}
              </span>
            </div>
            <Button onClick={() => navigation.openThread(thread.environmentId, thread.id)}>Open</Button>
          </li>
        ))}
        {runs.map((run) => (
          <li key={run.key}>
            <div className="fy-row-text">
              <strong>{run.title}</strong>
              <span>
                {run.detail} · {run.workflow} workflow
              </span>
            </div>
            <Button onClick={() => openRun(run)}>Open</Button>
          </li>
        ))}
      </ul>
      {count === 0 ? <Empty>{empty}</Empty> : null}
    </section>
  );
}

function LoopsPage() {
  const { home } = useConfig();
  const { threads } = useWorkspace();
  const now = useNow();
  const written = useAsks(threads);
  const runs = useWorkflowRuns();
  const items = inbox(threads, home.days, now, written);
  const detail = new Map(items.map((item) => [item.thread.key, item.detail]));
  const asks = items.filter(({ severity }) => severity === "ask").map(({ thread }) => thread);
  const broken = items.filter(({ severity }) => severity !== "ask").map(({ thread }) => thread);
  // A run whose step waits for the user is listed there as that step, and not as running.
  const blocked = new Set(asks.map(({ runKey }) => runKey));
  return (
    <PageFrame crumbs={["Open Loops"]}>
      <div className="fy-loop-groups">
        <LoopGroup
          title="Waiting for you"
          threads={asks}
          runs={runs.waiting}
          empty="No approvals or questions."
          detail={({ key }) => detail.get(key) ?? ""}
        />
        <LoopGroup
          title="Stopped early"
          threads={broken}
          empty="Nothing failed or was interrupted."
          detail={({ key, error }) => error ?? detail.get(key) ?? ""}
        />
        <LoopGroup
          title="Ready to review"
          threads={readyToReview(threads, written)}
          empty="You have read every finished thread."
          detail={({ updatedAt }) => `Finished ${when(updatedAt, now)}`}
        />
        <LoopGroup
          title="Running"
          threads={running(threads)}
          runs={runs.running.filter(({ runKeys }) => !runKeys.some((key) => blocked.has(key)))}
          empty="Nothing is running."
          detail={({ workingSince }) =>
            workingSince ? `Working ${duration(now - workingSince)}` : "Working"
          }
        />
      </div>
    </PageFrame>
  );
}

function VaultSetup() {
  const { vault } = useConfig();
  const [path, setPath] = useState(vault.path);
  return (
    <form
      className="fy-sheet fy-sheet-narrow fy-form"
      onSubmit={(event) => {
        event.preventDefault();
        updateConfig((config) => ({
          ...config,
          vault: { ...config.vault, path: path.trim().replace(/(.)\/+$/, "$1") },
        }));
      }}
    >
      <h1>Choose your notes folder</h1>
      <p>Any folder of Markdown files on this machine works, such as an Obsidian vault.</p>
      <label htmlFor="fy-vault">Folder</label>
      <input
        id="fy-vault"
        autoFocus
        value={path}
        placeholder="~/vault"
        spellCheck={false}
        onChange={(event) => setPath(event.currentTarget.value)}
      />
      <Button type="submit" look="solid" disabled={path.trim() === ""}>
        Use this folder
      </Button>
    </form>
  );
}

const visible = (entries: ReadonlyArray<FoyerEntry>) =>
  entries.filter(({ name }) => !name.startsWith(".")).sort(foldersFirst);

function TreeLevel({
  root,
  folder,
  onOpen,
}: {
  readonly root: string;
  readonly folder: string;
  readonly onOpen: (path: string) => void;
}) {
  const { vault } = useConfig();
  const listing = useFolder(useLocalEnvironment(), root, folder);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  if (listing.error) return <Empty>{listing.error}</Empty>;
  if (!listing.data) return <Empty>Loading…</Empty>;
  const entries = visible(listing.data);
  if (entries.length === 0) return <Empty>This folder is empty.</Empty>;
  const toggle = (path: string) =>
    setOpen((current) => {
      const next = new Set(current);
      if (!next.delete(path)) next.add(path);
      return next;
    });
  return (
    <ul className="fy-tree">
      {entries.map(({ path, name, folder: isFolder }) => (
        <li key={path}>
          <button
            type="button"
            aria-expanded={isFolder ? open.has(path) : undefined}
            data-projects={path === vault.projectsFolder ? "" : undefined}
            onClick={() => (isFolder ? toggle(path) : onOpen(path))}
          >
            <span className="fy-tree-arrow">
              {isFolder ? <Icon name={open.has(path) ? "down" : "right"} size={13} /> : null}
            </span>
            <Icon name={isFolder ? "folder" : "file"} size={15} />
            <span>{name}</span>
          </button>
          {isFolder && open.has(path) ? <TreeLevel root={root} folder={path} onOpen={onOpen} /> : null}
        </li>
      ))}
    </ul>
  );
}

function VaultPage({ folder }: { readonly folder: string }) {
  const { vault } = useConfig();
  const local = useLocalEnvironment();
  const listing = useFolder(local, vault.path, vault.path === "" ? null : folder);
  const [preview, setPreview] = useState<string | null>(null);
  if (vault.path === "") {
    return (
      <PageFrame crumbs={["Library"]}>
        <VaultSetup />
      </PageFrame>
    );
  }
  const folders = visible(listing.data ?? []).filter((entry) => entry.folder).length;
  return (
    <PageFrame crumbs={["Library", ...(folder ? [folder] : [])]}>
      <section className="fy-sheet fy-vault">
        <header>
          <h1>{folder ? `${vault.path}/${folder}` : vault.path}</h1>
          <span className="fy-spacer" />
          <span>{listing.data ? plural(folders, "folder") : ""}</span>
        </header>
        <TreeLevel key={`${vault.path}:${folder}`} root={vault.path} folder={folder} onOpen={setPreview} />
      </section>
      {preview ? (
        <FilePreview
          environmentId={local}
          root={vault.path}
          path={preview}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </PageFrame>
  );
}

function pageFor(view: FoyerView): ReactNode {
  if (view.page === "project") return <ProjectPage key={view.key} projectKey={view.key} />;
  if (view.page === "loops") return <LoopsPage />;
  return <VaultPage folder={view.folder} />;
}

const PAGE_FEATURE = { project: "projectPage", loops: "openLoopsPage", vault: "vaultPage" } as const;

/** Hides T3's main area. It sits inside the page's boundary, so a page that crashes brings T3's back. */
function TakeOver() {
  useReportPlace("pages");
  useLayoutEffect(() => {
    document.documentElement.dataset.foyerPage = "";
    return () => {
      delete document.documentElement.dataset.foyerPage;
    };
  }, []);
  return null;
}

/** Shows Foyer's page in place of T3's main area, which stays mounted behind it. */
export function PageOutlet() {
  const { view } = useLocation();
  const { features } = useConfig();
  if (view === null || !features[PAGE_FEATURE[view.page]]) return null;
  return (
    <Boundary key={JSON.stringify(view)} name={`page:${view.page}`}>
      <TakeOver />
      {pageFor(view)}
    </Boundary>
  );
}
