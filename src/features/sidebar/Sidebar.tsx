import { useLayoutEffect, useRef, useState } from "react";

import { useConfig, type NavItem } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { age, DAY, plural, webLink } from "../../core/format";
import { inbox, inCategory, running } from "../../core/model";
import { openSettings, useUi } from "../../core/ui-state";
import { useAppearance } from "../../host/appearance";
import { useLocation, useNavigation } from "../../host/navigation";
import { useAgents } from "../../host/providers";
import { useSchedules } from "../../host/schedules";
import type { FoyerView } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import type { SidebarTopProps } from "../../slots/props";
import { Empty, Icon, IconButton, useNow } from "../../ui/kit";
import { ProjectIcon } from "../../ui/project-icon";
import { fleetFits, openFleet } from "../fleet/Fleet";
import { useAsks } from "../review/asks";
import { useNextWaiting } from "../review/next";
import { useOnHome } from "../wallpaper/Wallpaper";
import { useCategory, useCategorySteps, useCategorySync, useStepper } from "./category";
import { AddProjects, EditCategory } from "./CategoryEdit";
import { CategorySwitch } from "./CategorySwitch";
import { useSwipe } from "./swipe";

function isCurrent(item: NavItem, view: FoyerView | null, onHome: boolean, path: string): boolean {
  switch (item.target) {
    case "home":
      return onHome && view === null;
    case "loops":
      return view?.page === "loops";
    case "vault":
      return view?.page === "vault" && view.folder === item.value;
    case "project":
      return view?.page === "project" && view.key === item.value;
    case "usage":
      return view === null && path.startsWith("/usage");
    case "pullRequests":
      return view === null && path.startsWith("/pull-requests");
    case "issues":
      return view === null && path.startsWith("/issues");
    case "workflows":
      return view === null && path.startsWith("/workflows");
    case "schedules":
      return view === null && path.startsWith("/settings/scheduled-tasks");
    default:
      return false;
  }
}

function NavButton({ item }: { readonly item: NavItem }) {
  const navigation = useNavigation();
  const { view, path } = useLocation();
  const onHome = useOnHome();
  const content = (
    <>
      <Icon name={item.icon} size={16} />
      <span>{item.label}</span>
    </>
  );
  if (item.target === "link") {
    return (
      <a className="fy-nav-item" href={webLink(item.value)} target="_blank" rel="noreferrer">
        {content}
      </a>
    );
  }
  const open = () => {
    const { target, value } = item;
    if (target === "home") navigation.openHome();
    else if (target === "loops") navigation.openView({ page: "loops" });
    else if (target === "vault") navigation.openView({ page: "vault", folder: value });
    else if (target === "project") navigation.openView({ page: "project", key: value });
    else if (target === "fleet") openFleet();
    else if (target !== "link") navigation.openStock(target);
  };
  return (
    <button
      type="button"
      className="fy-nav-item"
      aria-current={isCurrent(item, view, onHome, path) ? "page" : undefined}
      onClick={open}
    >
      {content}
    </button>
  );
}

function Nav() {
  const { nav, features } = useConfig();
  const [more, setMore] = useState(false);
  const available = nav.filter(
    ({ target }) =>
      (target !== "loops" || features.openLoopsPage) &&
      (target !== "vault" || features.vaultPage) &&
      (target !== "fleet" || (features.fleet && fleetFits())) &&
      (target !== "project" || features.projectPage),
  );
  const extra = available.filter((item) => item.more);
  return (
    <nav aria-label="Foyer" className="fy-nav">
      {available
        .filter((item) => !item.more)
        .map((item) => (
          <NavButton key={item.id} item={item} />
        ))}
      {extra.length > 0 ? (
        <button
          type="button"
          className="fy-nav-item"
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Icon name="more" size={16} />
          <span>More tools</span>
          <Icon name={more ? "up" : "down"} size={14} />
        </button>
      ) : null}
      {more ? extra.map((item) => <NavButton key={item.id} item={item} />) : null}
    </nav>
  );
}

function Categories() {
  const config = useConfig();
  const { features } = config;
  const { projects } = useWorkspace();
  const state = useCategory();
  const { category, categories, filter, keysOf, pick } = state;
  useCategorySync(state);
  // Kept here, because each category draws its part anew.
  const [isFoldOpen, setFoldOpen] = useState(false);
  // T3 lists every thread when it knows none of the projects in its filter, so the category then shows no list at all.
  const filtered = filter === null ? [] : filter.groups.filter(({ key, listed }) => listed && filter.keys.includes(key));
  const isFiltered = category !== "" && filtered.length > 0;
  const own = keysOf(category);
  const isExact = isFiltered && own.length === filter?.keys.length && own.every((key) => filter.keys.includes(key));
  const current = categories.find(({ id }) => id === category);
  const label = current?.label ?? "";
  // Without T3's list, the projects of the category stand in its place.
  const listed = filtered.length > 0 ? filtered.flatMap(({ refs }) => refs) : inCategory(projects, config, category).flatMap(({ project }) => project.members.map(({ ref }) => ref));
  const root = useRef<HTMLDivElement>(null);
  const { has, step } = useCategorySteps(state);
  useStepper(useSwipe(root, features.categorySwipe, has, step));
  const hasFold = isFiltered && features.sidebarProjects;
  const isAlone = category !== "" && !isFiltered;
  // T3 would list every thread under a category that has none, so a mark on the sidebar hides its list.
  // The stylesheet could find that out by itself, but only by searching the sidebar again for every row that changes.
  useLayoutEffect(() => {
    const sidebar = root.current?.closest<HTMLElement>('[data-slot="sidebar-inner"], [data-slot="sidebar"]');
    if (!sidebar || !isAlone) return;
    sidebar.dataset.foyerAlone = "";
    return () => {
      delete sidebar.dataset.foyerAlone;
    };
  }, [isAlone]);
  return (
    <>
      <CategorySwitch state={state} listed={listed} root={root} />
      {category === "" ? null : (
        <div key={category} className="fy-category" data-exact={isExact ? "" : undefined}>
          {!isFiltered ? (
            <CategoryProjects category={category} alone isLoading={filter !== null && !filter.ready && filter.keys.length > 0} />
          ) : hasFold ? (
            <CategoryProjects category={category} isOpen={isFoldOpen} onToggle={setFoldOpen} />
          ) : null}
          {/* One place for both looks, so the open list stays when the first project turns one into the other. */}
          <AddProjects category={category} label={label} inWords={!hasFold} />
          {current ? <EditCategory category={current} onRemoved={() => pick("")} /> : null}
        </div>
      )}
    </>
  );
}

/** The projects of a category: a fold above its threads, or by themselves where T3 has no threads to show for it. */
function CategoryProjects({
  category,
  alone = false,
  isLoading = false,
  isOpen = false,
  onToggle,
}: {
  readonly category: string;
  readonly isOpen?: boolean;
  readonly onToggle?: (isOpen: boolean) => void;
  readonly alone?: boolean;
  readonly isLoading?: boolean;
}) {
  const config = useConfig();
  const navigation = useNavigation();
  const { projects } = useWorkspace();
  const { view } = useLocation();
  const shown = inCategory(projects, config, category);
  const list = (
    <div className={`fy-category-projects ${alone ? "fy-category-alone" : ""}`}>
      {alone ? <h3>Projects</h3> : null}
      {shown.map(({ project }) => (
        <button
          key={project.key}
          type="button"
          aria-current={view?.page === "project" && view.key === project.key ? "page" : undefined}
          onClick={() => navigation.openView({ page: "project", key: project.key })}
        >
          <ProjectIcon project={project} size={22} />
          <span>{project.title}</span>
          <Icon name="right" size={14} />
        </button>
      ))}
      {shown.length === 0 && isLoading ? (
        <Empty>T3 has not loaded these projects yet. Their machine may be offline.</Empty>
      ) : shown.length === 0 ? (
        <Empty>No projects here yet.</Empty>
      ) : null}
    </div>
  );
  return alone ? (
    list
  ) : (
    <details className="fy-disclosure" open={isOpen} onToggle={(event) => onToggle?.(event.currentTarget.open)}>
      <summary>{plural(shown.length, "project")}</summary>
      {list}
    </details>
  );
}

/** Threads that an agent or a schedule started, rather than the user. */
function Routed() {
  const config = useConfig();
  const { home } = config;
  const { category } = useUi();
  const { threads, projects, projectOf } = useWorkspace();
  const refs = category === "" || !config.features.sidebarCategories ? null : new Set(inCategory(projects, config, category).flatMap(({ project }) => project.members.map(({ ref }) => ref)));
  const navigation = useNavigation();
  const now = useNow();
  const routed = threads
    .filter(
      ({ startedBy, createdAt, settled, projectRef }) =>
        startedBy !== "user" && !settled && now - createdAt <= home.days * DAY && (refs === null || refs.has(projectRef)),
    )
    .sort((a, b) => b.createdAt - a.createdAt);
  if (routed.length === 0) return null;
  return (
    <details className="fy-disclosure fy-routed">
      <summary>Routed · {plural(routed.length, "delivery", "deliveries")}</summary>
      {routed.slice(0, 12).map((thread) => (
        <button
          key={thread.key}
          type="button"
          className="fy-thread-link"
          onClick={() => navigation.openThread(thread.environmentId, thread.id)}
        >
          <span>
            {thread.title}
            <small>{projectOf(thread)?.title ?? "No project"}</small>
          </span>
          <time>{age(thread.createdAt, now)}</time>
        </button>
      ))}
    </details>
  );
}

export function SidebarTop({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const { features } = useConfig();
  const { isSearching } = slotProps as unknown as SidebarTopProps;
  // Search results own the sidebar while the user searches.
  if (isSearching) return null;
  return (
    <div className="fy-sidebar-top">
      <Boundary name="sidebar items">{features.sidebarNav ? <Nav /> : null}</Boundary>
      <Boundary name="sidebar categories">{features.sidebarCategories ? <Categories /> : null}</Boundary>
      <Boundary name="sidebar deliveries">{features.sidebarRouted ? <Routed /> : null}</Boundary>
    </div>
  );
}

function AgentsAndFunctions() {
  const agents = useAgents();
  const schedules = useSchedules();
  const navigation = useNavigation();
  const active = (schedules.data ?? []).filter(({ enabled }) => enabled);
  return (
    <details className="fy-disclosure">
      <summary>Agents &amp; Functions</summary>
      {agents.map((agent) => (
        <button
          key={agent.key}
          type="button"
          className="fy-thread-link"
          onClick={() => navigation.openStock("providers")}
        >
          <span>
            <span className="fy-dot" data-severity={agent.ready ? "good" : "warn"} />
            {agent.name}
          </span>
          <time>{agent.ready ? agent.detail : "Needs setup"}</time>
        </button>
      ))}
      {active.map((schedule) => (
        <button
          key={schedule.id}
          type="button"
          className="fy-thread-link"
          onClick={() => navigation.openStock("schedules")}
        >
          <span>
            <Icon name="repeat" size={13} />
            {schedule.title}
          </span>
          <time>{schedule.every}</time>
        </button>
      ))}
      {agents.length + active.length === 0 ? <Empty>No agents are set up yet.</Empty> : null}
    </details>
  );
}

function AppearanceButton() {
  const { appearance, setAppearance } = useAppearance();
  const next = appearance === "dark" ? "light" : "dark";
  return (
    <IconButton
      label={`Switch to ${next} mode`}
      icon={appearance === "dark" ? "sun" : "moon"}
      onClick={() => setAppearance(next)}
    />
  );
}

function StatusButton() {
  const { features, home } = useConfig();
  const { threads } = useWorkspace();
  const navigation = useNavigation();
  const now = useNow();
  const asks = useAsks(threads);
  const issues = inbox(threads, home.days, now, asks).length;
  const working = running(threads).length;
  return (
    <button
      type="button"
      disabled={!features.openLoopsPage}
      onClick={() => navigation.openView({ page: "loops" })}
    >
      <span className="fy-dot" data-severity={issues > 0 ? "bad" : "good"} />
      <span>{issues > 0 ? plural(issues, "issue") : "All clear"}</span>
      {working > 0 ? <strong>{working} running</strong> : null}
    </button>
  );
}

/** Goes from one waiting thread to the next, so nobody has to look for them. */
function NextButton() {
  const next = useNextWaiting();
  return next.thread ? <IconButton label={`Next waiting thread: ${next.thread.title} (⌘⌥J)`} icon="next" onClick={next.go} /> : null;
}

export function SidebarBottom() {
  const { features } = useConfig();
  return (
    <div className="fy-sidebar-bottom">
      <Boundary name="sidebar agents">{features.sidebarAgents ? <AgentsAndFunctions /> : null}</Boundary>
      <div className="fy-status">
        <Boundary name="sidebar status" fallback={<span />}>
          {features.sidebarStatus ? <StatusButton /> : <span />}
        </Boundary>
        <Boundary name="next waiting thread">{features.nextWaiting ? <NextButton /> : null}</Boundary>
        <Boundary name="sidebar appearance">
          {features.sidebarAppearance ? <AppearanceButton /> : null}
        </Boundary>
        {/* Always here, so the settings stay reachable with every feature off. */}
        <IconButton label="Customize Foyer" icon="customize" onClick={() => openSettings()} />
      </div>
    </div>
  );
}
