import { useEffect, useState, type ComponentType } from "react";

import { updateConfig, useConfig, type CardId, type FeatureId, type FoyerConfig } from "../../core/config";
import { useMetrics, useStartThread, useWorkspace } from "../../core/data";
import { clock, duration, until, when } from "../../core/format";
import {
  inbox,
  inCategory,
  insights,
  modelTrends,
  nextStep,
  projectBars,
  readyToReview,
  running,
  sparkline,
  type ProjectActivity,
  type Severity,
} from "../../core/model";
import { openSettings } from "../../core/ui-state";
import { useNavigation } from "../../host/navigation";
import { useRunSchedule, useSchedules } from "../../host/schedules";
import { useLocalEnvironment } from "../../host/files";
import type { FoyerProject, FoyerSchedule } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import { Button, Empty, Icon, IconButton, toast, useNow } from "../../ui/kit";
import { ProjectIcon } from "../../ui/project-icon";
import { useVaultStep } from "../pages/vault-step";
import { dismissAsk, useAsks } from "../review/asks";
import { AskBar } from "./AskBar";

function Card({
  id,
  title,
  subtitle,
  aside,
  children,
  live = false,
}: {
  readonly id: CardId;
  readonly title: React.ReactNode;
  readonly subtitle?: string;
  readonly aside?: React.ReactNode;
  readonly children: React.ReactNode;
  readonly live?: boolean;
}) {
  return (
    <section className="fy-card" data-card={id}>
      <header>
        <h2>
          {live ? <span className="fy-dot" data-severity="good" /> : null}
          {title}
        </h2>
        <div className="fy-aside">{aside}</div>
        {subtitle ? <p>{subtitle}</p> : null}
      </header>
      {children}
    </section>
  );
}

const STATE_ICON: Record<Severity, string> = {
  ask: "question",
  bad: "alert",
  warn: "warning",
  good: "done",
};

function InboxCard() {
  const { home } = useConfig();
  const { threads, projectOf } = useWorkspace();
  const navigation = useNavigation();
  const now = useNow();
  const [all, setAll] = useState(false);
  const asks = useAsks(threads);
  const items = inbox(threads, home.days, now, asks);
  const working = running(threads);
  const shown = all ? items : items.slice(0, home.inboxLimit);
  return (
    <Card
      id="inbox"
      live
      title={
        <>
          Inbox {items.length > 0 ? <span className="fy-count">{items.length}</span> : null}
        </>
      }
      subtitle="Approvals, questions and blockers."
      aside={<span className="fy-good">Updated {clock(now)}</span>}
    >
      <ul className="fy-rows">
        {shown.map(({ thread, severity, tag, detail, action, written }) => (
          <li key={thread.key}>
            <span className="fy-badge-icon" data-severity={severity}>
              <Icon name={STATE_ICON[severity]} size={14} />
            </span>
            <div className="fy-row-text">
              <strong>{thread.title}</strong>
              <span>
                {tag ? <em className="fy-tag" data-severity="good">{tag}</em> : null}
                {detail} · {projectOf(thread)?.title ?? "No project"}
              </span>
            </div>
            <Button onClick={() => navigation.openThread(thread.environmentId, thread.id)}>
              {action}
            </Button>
            {written ? <IconButton label="Not a question for me" icon="close" onClick={() => dismissAsk(thread)} /> : null}
          </li>
        ))}
      </ul>
      {items.length === 0 ? <Empty>Nothing needs you right now.</Empty> : null}
      {items.length > home.inboxLimit ? (
        <button type="button" className="fy-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${items.length}`}
        </button>
      ) : null}
      {working.length > 0 ? (
        <ul className="fy-running">
          {working.slice(0, 4).map((thread) => (
            <li key={thread.key}>
              <button
                type="button"
                onClick={() => navigation.openThread(thread.environmentId, thread.id)}
              >
                <span className="fy-dot" data-severity="ask" />
                <strong>{thread.title}</strong>
                <span>
                  {thread.workingSince ? `working ${duration(now - thread.workingSince)}` : "working"}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}

function RowStep({ entry, now }: { readonly entry: ProjectActivity; readonly now: number }) {
  const notes = useConfig().projects[entry.project.key];
  const fromVault = useVaultStep(entry.project);
  const step = nextStep(notes, fromVault, entry.threads);
  return (
    <>
      {step.text ? <span>{step.text}</span> : null}
      {step.at > 0 ? <span className="fy-faint">{when(step.at, now)}</span> : null}
    </>
  );
}

function BriefButton({ entry }: { readonly entry: ProjectActivity }) {
  const { prompts } = useConfig();
  const start = useStartThread();
  return <Button onClick={() => void start(entry, prompts.brief)}>New brief</Button>;
}

function ProjectRow({ entry, now }: { readonly entry: ProjectActivity; readonly now: number }) {
  const config = useConfig();
  const navigation = useNavigation();
  const notes = config.projects[entry.project.key];
  const category = config.categories.find(({ id }) => id === notes?.category);
  return (
    <li className="fy-project-row">
      <ProjectIcon project={entry.project} size={30} />
      <button
        type="button"
        className="fy-row-text"
        disabled={!config.features.projectPage}
        onClick={() => navigation.openView({ page: "project", key: entry.project.key })}
      >
        <strong>{entry.project.title}</strong>
        {notes?.link ? <span>{notes.link.replace(/^https?:\/\//, "")}</span> : null}
        {category || (notes?.tags.length ?? 0) > 0 ? (
          <span className="fy-tags">
            {notes?.tags.map((tag) => (
              <em key={tag} className="fy-tag" data-severity="good">
                {tag}
              </em>
            ))}
            {category ? (
              <em className="fy-tag" data-severity="ask">
                {category.label}
              </em>
            ) : null}
          </span>
        ) : null}
        <Boundary name="next step">
          <RowStep entry={entry} now={now} />
        </Boundary>
      </button>
      <Boundary name="new brief">
        <BriefButton entry={entry} />
      </Boundary>
    </li>
  );
}

function ResumeCard() {
  const config = useConfig();
  const { threads, projects, projectOf } = useWorkspace();
  const navigation = useNavigation();
  const now = useNow();
  // A thread that asks something is in the Inbox.
  const asks = useAsks(threads);
  const done = readyToReview(threads, asks).slice(0, 3);
  const active = inCategory(projects, config, "").filter(({ lastAt }) => lastAt > 0);
  const shown = active.slice(0, Math.max(1, config.home.resumeLimit - done.length));
  return (
    <Card
      id="resume"
      title="Pick up where you left off"
      subtitle="Most recent activity first."
      aside={done.length + active.length > 0 ? done.length + active.length : null}
    >
      <ul className="fy-rows">
        {done.map((thread) => (
          <li key={thread.key}>
            <span className="fy-badge-icon" data-severity="ask">
              <Icon name="done" size={14} />
            </span>
            <div className="fy-row-text">
              <strong>{thread.title}</strong>
              <span>Finished, ready to review · {projectOf(thread)?.title ?? "No project"}</span>
            </div>
            <Button onClick={() => navigation.openThread(thread.environmentId, thread.id)}>
              Review
            </Button>
          </li>
        ))}
        {shown.map((entry) => (
          <ProjectRow key={entry.project.key} entry={entry} now={now} />
        ))}
      </ul>
      {done.length + active.length === 0 ? (
        <Empty>Projects you work in will show up here.</Empty>
      ) : null}
    </Card>
  );
}

function MetricsProblem({ message, retry }: { readonly message: string; readonly retry: () => void }) {
  return (
    <div className="fy-problem">
      <p>{message}</p>
      <Button onClick={retry}>Read again</Button>
      <Button look="quiet" onClick={() => openSettings("data")}>
        Settings
      </Button>
    </div>
  );
}

const BARS_SHOWN = 3;

function BarsCard() {
  const { home } = useConfig();
  const { projects } = useWorkspace();
  const { metrics, error, refresh } = useMetrics();
  const navigation = useNavigation();
  const now = useNow();
  const [all, setAll] = useState(false);
  const panel = metrics?.bars ?? projectBars(projects, home.days, now);
  const most = Math.max(1, ...panel.items.map(({ value }) => value));
  const shown = all ? panel.items : panel.items.slice(0, BARS_SHOWN);
  return (
    <Card id="bars" title={panel.title} subtitle={panel.subtitle} aside={panel.note}>
      {error ? <MetricsProblem message={error} retry={refresh} /> : null}
      <ul className="fy-bars">
        {shown.map((bar) => (
          <li key={bar.label}>
            {bar.projectKey ? (
              <button
                type="button"
                onClick={() => navigation.openView({ page: "project", key: bar.projectKey })}
              >
                {bar.label}
              </button>
            ) : bar.url ? (
              <a href={bar.url} target="_blank" rel="noreferrer">
                {bar.label}
              </a>
            ) : (
              <span>{bar.label}</span>
            )}
            <strong>{bar.value.toLocaleString()}</strong>
            <span className="fy-bar">
              <span style={{ width: `${(bar.value / most) * 100}%` }} />
            </span>
          </li>
        ))}
      </ul>
      {panel.items.length === 0 ? <Empty>No activity in this window yet.</Empty> : null}
      {panel.items.length > BARS_SHOWN ? (
        <button type="button" className="fy-more" onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${panel.items.length}`}
        </button>
      ) : null}
    </Card>
  );
}

function TrendsCard() {
  const { home } = useConfig();
  const { threads } = useWorkspace();
  const { metrics } = useMetrics();
  const now = useNow();
  const panel = metrics?.trends ?? modelTrends(threads, home.days, now);
  return (
    <Card id="trends" title={panel.title} subtitle={panel.subtitle} aside={panel.note}>
      <ul className="fy-trends">
        {panel.items.slice(0, 8).map((trend) => (
          <li key={`${trend.label}:${trend.sub}`}>
            <div className="fy-row-text">
              <strong>
                {trend.label}
                {trend.badge ? <em className="fy-tag">{trend.badge}</em> : null}
              </strong>
              {trend.sub ? <span>{trend.sub}</span> : null}
            </div>
            <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true">
              <path d={sparkline(trend.points)} />
            </svg>
            <div className="fy-trend-value">
              <strong>{trend.value.toLocaleString()}</strong>
              {trend.delta ? <span>{trend.delta}</span> : null}
            </div>
          </li>
        ))}
      </ul>
      {panel.items.length === 0 ? <Empty>No threads started in this window yet.</Empty> : null}
    </Card>
  );
}

// These two need more of T3 than the tasks do, so each can fail without taking the list along.
function TaskProject({ projectRef }: { readonly projectRef: string }) {
  const { projects } = useWorkspace();
  const entry = projects.find(({ project }) => project.members.some(({ ref }) => ref === projectRef));
  return <> · {entry?.project.title ?? "No project"}</>;
}

/** Only this machine's tasks are read, and a project can live on others as well. */
function OnThisMachine({ project }: { readonly project: FoyerProject }) {
  const local = useLocalEnvironment();
  return project.members.some(({ environmentId }) => environmentId !== local) ? <> on this machine</> : null;
}

/** Scheduled tasks, of one project or of all. */
export function ScheduleRows({ limit, project = null }: { readonly limit: number; readonly project?: FoyerProject | null }) {
  const schedules = useSchedules();
  const run = useRunSchedule();
  const now = useNow();
  const [started, setStarted] = useState<ReadonlySet<string>>(new Set());
  if (schedules.error) return <Empty>{schedules.error}</Empty>;
  if (!schedules.data) return <Empty>Loading scheduled tasks…</Empty>;
  const own = schedules.data.filter(({ projectRef }) => !project || project.members.some(({ ref }) => ref === projectRef));
  if (own.length === 0) {
    return (
      <Empty>
        {project ? (
          <>
            Nothing is scheduled in {project.title}
            <Boundary name="machine of a task">
              <OnThisMachine project={project} />
            </Boundary>
            .
          </>
        ) : (
          "No scheduled tasks yet."
        )}{" "}
        Ask an agent to schedule a task.
      </Empty>
    );
  }
  const start = async (schedule: FoyerSchedule) => {
    setStarted((current) => new Set(current).add(schedule.id));
    const ok = await run(schedule);
    setStarted((current) => new Set([...current].filter((id) => id !== schedule.id)));
    toast(ok ? `Started ${schedule.title}.` : `Could not start ${schedule.title}.`);
  };
  const ordered = [...own].sort(
    (a, b) =>
      Number(b.enabled) - Number(a.enabled) ||
      (a.nextRunAt ?? Number.MAX_SAFE_INTEGER) - (b.nextRunAt ?? Number.MAX_SAFE_INTEGER),
  );
  return (
    <ul className="fy-rows">
      {ordered.slice(0, limit).map((schedule) => {
        const busy = started.has(schedule.id) || schedule.lastStatus === "running";
        const failed = schedule.lastStatus === "failed";
        return (
          <li key={schedule.id}>
            <span className="fy-badge-icon" data-severity={failed ? "bad" : "ask"}>
              <Icon name={failed ? "alert" : "repeat"} size={14} />
            </span>
            <div className="fy-row-text">
              <strong>{schedule.title}</strong>
              <span>
                {schedule.every}
                {schedule.enabled
                  ? schedule.nextRunAt
                    ? ` · next ${until(schedule.nextRunAt, now)}`
                    : ""
                  : " · paused"}
                {failed ? " · last run failed" : ""}
                {project ? null : (
                  <Boundary name="project of a task">
                    <TaskProject projectRef={schedule.projectRef} />
                  </Boundary>
                )}
              </span>
            </div>
            <Button disabled={busy} onClick={() => void start(schedule)}>
              {busy ? "Running" : "Run now"}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}

function LoopsCard() {
  const navigation = useNavigation();
  return (
    <Card
      id="loops"
      title="Scheduled tasks"
      subtitle="What runs without you."
      aside={
        <IconButton
          label="Manage scheduled tasks"
          icon="settings"
          onClick={() => navigation.openStock("schedules")}
        />
      }
    >
      <ScheduleRows limit={5} />
    </Card>
  );
}

function NotesCard() {
  const { notes } = useConfig().home;
  const [draft, setDraft] = useState(notes);
  useEffect(() => {
    if (draft === notes) return;
    const timer = setTimeout(
      () => updateConfig((config) => ({ ...config, home: { ...config.home, notes: draft } })),
      400,
    );
    return () => clearTimeout(timer);
  }, [draft, notes]);
  return (
    <Card id="notes" title="Notes" subtitle="Saved on this device.">
      <textarea
        className="fy-notes"
        aria-label="Notes"
        placeholder="Write anything down."
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
      />
    </Card>
  );
}

const CARDS: Record<CardId, { readonly feature: FeatureId; readonly Card: ComponentType }> = {
  inbox: { feature: "cardInbox", Card: InboxCard },
  resume: { feature: "cardResume", Card: ResumeCard },
  bars: { feature: "cardBars", Card: BarsCard },
  trends: { feature: "cardTrends", Card: TrendsCard },
  loops: { feature: "cardLoops", Card: LoopsCard },
  notes: { feature: "cardNotes", Card: NotesCard },
};

function Insight() {
  const { home } = useConfig();
  const { threads, projects } = useWorkspace();
  const schedules = useSchedules();
  const { metrics } = useMetrics();
  const now = useNow();
  const [index, setIndex] = useState(0);
  const facts = [
    ...(metrics?.insights ?? []),
    ...insights({
      bars: projectBars(projects, home.days, now),
      threads,
      schedules: schedules.data ?? [],
      days: home.days,
      now,
    }),
  ];
  const fact = facts[index % Math.max(1, facts.length)];
  if (!fact) return null;
  return (
    <button
      type="button"
      className="fy-pill fy-insight"
      title={facts.length > 1 ? "Show the next one" : undefined}
      onClick={() => setIndex(index + 1)}
    >
      {fact}
    </button>
  );
}

/** The columns that have a card switched on. */
export const cardColumns = ({ features, home }: Pick<FoyerConfig, "features" | "home">) =>
  features.dashboard
    ? home.columns
        .map((column) => column.filter((id) => features[CARDS[id].feature]))
        .filter((column) => column.length > 0)
    : [];

export function Dashboard() {
  const config = useConfig();
  const { features } = config;
  const columns = cardColumns(config);
  return (
    <div className="fy-dashboard" data-columns={columns.length}>
      {features.askBar || features.insight ? (
        <div className="fy-strip">
          {features.askBar ? (
            <Boundary name="ask bar">
              <AskBar />
            </Boundary>
          ) : null}
          {features.insight ? (
            <Boundary name="insight">
              <Insight />
            </Boundary>
          ) : null}
          <span className="fy-pill fy-strip-end">
            <IconButton
              label="Customize Foyer"
              icon="customize"
              onClick={() => openSettings("features")}
            />
          </span>
        </div>
      ) : null}
      {columns.length > 0 ? (
        <div className="fy-cards" data-columns={columns.length}>
          {columns.map((column) => (
            <div key={column.join()} className="fy-column">
              {column.map((id) => {
                const { Card: Content } = CARDS[id];
                return (
                  <Boundary key={id} name={`card:${id}`}>
                    <Content />
                  </Boundary>
                );
              })}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
