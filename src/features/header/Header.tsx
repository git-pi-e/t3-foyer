import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import type { ProjectActivity } from "../../core/model";
import { toggleFocus, useUi } from "../../core/ui-state";
import { knowsActivity, useWorktree } from "../../host/activity";
import { ArtifactPage, useOpenArtifactFile } from "../../host/artifacts";
import { useNavigation } from "../../host/navigation";
import type { FoyerArtifact, FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import type { HeaderProps } from "../../slots/props";
import { Button, Empty, Icon, IconButton, Popover } from "../../ui/kit";
import { ActivityControl } from "../activity/Activity";
import { ScheduleRows } from "../home/Dashboard";
import { ClashWatch } from "../review/Clashes";
import { ProjectDecisions, useOpenQuestions } from "../review/Decisions";
import { MarkButton } from "../review/Mark";
import { UsageButton } from "../review/Usage";
import { WallpaperSwitcher } from "../wallpaper/Switcher";
import { useOnHome } from "../wallpaper/Wallpaper";
import { ArtifactRows, EarlierArtifacts, ProjectContext, useThreadArtifacts } from "./panels";

function PanelButton({
  icon,
  label,
  detail = "",
  count = 0,
  children,
}: {
  readonly icon: string;
  readonly label: string;
  /** What the panel is about, beside its title. */
  readonly detail?: string | undefined;
  readonly count?: number;
  readonly children: (close: () => void) => ReactNode;
}) {
  return (
    <Popover
      className="fy-panel"
      trigger={(button) => (
        <button
          type="button"
          data-slot="button"
          className="fy-button fy-button-pill fy-header-pill"
          title={label}
          {...button}
        >
          <Icon name={icon} size={15} />
          <span>{label}</span>
          {count > 0 ? <em>{count}</em> : null}
        </button>
      )}
    >
      {(close) => (
        <>
          <h2>
            {label}
            {detail ? <small>{detail}</small> : null}
          </h2>
          {children(close)}
        </>
      )}
    </Popover>
  );
}

/** What was asked and answered in one project, and what is still open there. */
export function DecisionsButton({
  entry,
  current = null,
}: {
  readonly entry: ProjectActivity | undefined;
  readonly current?: FoyerThreadRef | null;
}) {
  const { features } = useConfig();
  const project = entry?.project ?? null;
  const open = useOpenQuestions(project);
  if (!features.headerDecisions) return null;
  return (
    <PanelButton icon="decisions" label="Decisions" detail={project?.title} count={open.length}>
      {(close) =>
        project ? (
          <ProjectDecisions key={project.key} project={project} current={current} onOpen={close} />
        ) : (
          <Empty>Choose a project to see its decisions.</Empty>
        )
      }
    </PanelButton>
  );
}

/** The scheduled tasks of one project, or of all on a page that belongs to none. */
export function LoopsButton({ entry }: { readonly entry?: ProjectActivity | undefined }) {
  const { features } = useConfig();
  const navigation = useNavigation();
  const project = entry?.project ?? null;
  if (!features.headerLoops) return null;
  return (
    <PanelButton icon="repeat" label="Loops" detail={project?.title ?? "All projects"}>
      {(close) => (
        <>
          <ScheduleRows limit={12} project={project} />
          <Button
            look="quiet"
            onClick={() => {
              close();
              navigation.openStock("schedules");
            }}
          >
            {project ? "All scheduled tasks" : "Manage scheduled tasks"}
          </Button>
        </>
      )}
    </PanelButton>
  );
}

export function FocusButton() {
  const { features } = useConfig();
  const { focus } = useUi();
  if (!features.focusMode) return null;
  return (
    <IconButton
      label={focus ? "Show the dashboard" : "Focus mode"}
      icon={focus ? "unfocus" : "focus"}
      aria-pressed={focus}
      onClick={toggleFocus}
    />
  );
}

type Room = "full" | "icons" | "few" | "none";

/** T3's own buttons, and a title that can still be read. Home has only its project there. */
const TAKEN = { home: 300, thread: 460 };

/**
 * How much fits beside the breadcrumb: full labels, icons, the icons that matter most, or no more than the activity button.
 * It goes by what is there, hidden or not, so a button that comes and goes cannot make the others flicker.
 */
function roomFor(width: number, controls: HTMLElement, onHome: boolean): Room {
  if (width < 660) return "none";
  const pills = [...controls.querySelectorAll(".fy-header-pill, .fy-header-soon")];
  // An icon, the ends and the gap, and then about seven pixels for each letter.
  const labels = pills.reduce((sum, pill) => sum + 48 + 6.8 * (pill.textContent?.length || 4), 0);
  const others = controls.querySelectorAll(".fy-button:not(.fy-header-pill, .fy-switcher *, .fy-popover *)").length;
  const left = width - TAKEN[onHome ? "home" : "thread"] - others * 40 - (controls.querySelector(".fy-switcher") ? 200 : 0);
  return left >= labels ? "full" : left >= pills.length * 52 ? "icons" : "few";
}

function useRoom(root: React.RefObject<HTMLElement | null>, onHome: boolean) {
  const [room, setRoom] = useState<Room>("full");
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useEffect(() => {
    const controls = root.current;
    const header = controls?.closest("[data-chat-header]");
    if (!controls || !header) return;
    let width = 0;
    const settle = () => {
      if (width === 0) return;
      setRoom(roomFor(width, controls, onHome));
      // With the activity panel beside it, the chat would get narrower than a phone.
      setNarrow(width < 600);
    };
    const size = new ResizeObserver(([entry]) => {
      width = entry?.contentRect.width ?? 0;
      settle();
    });
    const parts = new MutationObserver(settle);
    size.observe(header);
    parts.observe(controls, { childList: true, subtree: true });
    return () => {
      size.disconnect();
      parts.disconnect();
    };
  }, [root, onHome]);
  return { room, narrow };
}

/** The project that the open chat belongs to. */
function useChatProject({ activeProject }: HeaderProps) {
  const { projects } = useWorkspace();
  const projectRef = activeProject ? `${activeProject.environmentId}:${activeProject.id}` : "";
  const entry = projects.find(({ project }) => project.members.some(({ ref }) => ref === projectRef));
  return { entry, member: entry?.project.members.find(({ ref }) => ref === projectRef) };
}

function ArtifactsButton({ chat }: { readonly chat: HeaderProps }) {
  const thread = chat.isServerThread
    ? { environmentId: chat.activeThreadEnvironmentId, id: chat.activeThreadId }
    : null;
  const artifacts = useThreadArtifacts(thread);
  const openFile = useOpenArtifactFile();
  const [page, setPage] = useState<FoyerArtifact | null>(null);
  return (
    <>
      <PanelButton icon="artifacts" label="Artifacts" count={thread ? artifacts.length : 0}>
        {(close) => (
          <>
            <ArtifactRows
              artifacts={artifacts}
              onOpen={(artifact) => {
                // The panel is in the browser's top layer, so it would cover the page.
                close();
                if (artifact.kind === "page") setPage(artifact);
                else if (thread) openFile(thread, artifact.path);
              }}
            />
            <Boundary name="earlier artifacts">
              {thread ? <EarlierArtifacts thread={thread} /> : null}
            </Boundary>
          </>
        )}
      </PanelButton>
      {page && thread ? (
        <Boundary name="artifact page">
          <ArtifactPage key={page.key} thread={thread} artifact={page} onClose={() => setPage(null)} />
        </Boundary>
      ) : null}
    </>
  );
}

function ActivityButton({ chat, narrow }: { readonly chat: HeaderProps; readonly narrow: boolean }) {
  const { member } = useChatProject(chat);
  if (!knowsActivity()) return null;
  return (
    <ActivityControl
      thread={{ environmentId: chat.activeThreadEnvironmentId, id: chat.activeThreadId }}
      projectRoot={member?.root ?? ""}
      narrow={narrow}
    />
  );
}

function Clashes({ chat }: { readonly chat: HeaderProps }) {
  const { member } = useChatProject(chat);
  const thread = { environmentId: chat.activeThreadEnvironmentId, id: chat.activeThreadId };
  const root = useWorktree(thread) ?? member?.root ?? "";
  return <ClashWatch thread={thread} root={root} />;
}

function Decisions({ chat }: { readonly chat: HeaderProps }) {
  const { entry } = useChatProject(chat);
  const { activeThreadEnvironmentId: environmentId, activeThreadId: id, isServerThread } = chat;
  return <DecisionsButton entry={entry} current={isServerThread ? { environmentId, id } : null} />;
}

function Loops({ chat }: { readonly chat: HeaderProps }) {
  return <LoopsButton entry={useChatProject(chat).entry} />;
}

function ContextButton({ chat }: { readonly chat: HeaderProps }) {
  const { entry } = useChatProject(chat);
  return entry ? (
    <PanelButton icon="context" label="Context" detail={entry.project.title}>
      {() => <ProjectContext key={entry.project.key} entry={entry} />}
    </PanelButton>
  ) : null;
}

/** The controls at the right of T3's chat header. Each one can fail without the others. */
export function HeaderControls({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const props = slotProps as unknown as HeaderProps;
  const { features, wallpaper } = useConfig();
  const { focus } = useUi();
  const onHome = useOnHome();
  const root = useRef<HTMLDivElement>(null);
  const { room, narrow } = useRoom(root, onHome);
  const full = room === "none";
  // A draft has no agent yet, so there is nothing to watch.
  const activity = features.headerActivity && props.isServerThread;
  return (
    <div
      ref={root}
      className="fy-header-controls"
      data-room={room}
      data-panel={props.rightPanelOpen}
    >
      {/* Unmeasured, it could open wide for a moment and then stay in the way of a narrow chat. */}
      {activity && narrow !== null ? (
        <Boundary name="header activity">
          <ActivityButton chat={props} narrow={narrow} />
        </Boundary>
      ) : null}
      {/* Both belong to one thread, so another one starts them afresh. */}
      {props.isServerThread ? (
        <Fragment key={`${props.activeThreadEnvironmentId}:${props.activeThreadId}`}>
          {/* A warning has to come in a narrow window as well, and one of its links makes this one narrow. */}
          <Boundary name="header same file">
            <Clashes chat={props} />
          </Boundary>
          {full ? null : (
            <Boundary name="header usage">
              <UsageButton thread={{ environmentId: props.activeThreadEnvironmentId, id: props.activeThreadId }} />
            </Boundary>
          )}
        </Fragment>
      ) : null}
      {onHome && !full ? <FocusButton /> : null}
      {full || (focus && onHome) ? null : (
        <>
          {onHome || wallpaper.show === "everywhere" ? (
            <Boundary name="header wallpapers">
              <WallpaperSwitcher />
            </Boundary>
          ) : null}
          <Boundary name="header decisions">
            <Decisions chat={props} />
          </Boundary>
          {features.headerArtifacts ? (
            <Boundary name="header artifacts">
              {/* A page left open closes with its thread. */}
              <ArtifactsButton key={`${props.activeThreadEnvironmentId}:${props.activeThreadId}`} chat={props} />
            </Boundary>
          ) : null}
          <Boundary name="header loops">
            <Loops chat={props} />
          </Boundary>
          <Boundary name="header mark">
            <MarkButton />
          </Boundary>
          {features.headerContext ? (
            <Boundary name="header context">
              <ContextButton chat={props} />
            </Boundary>
          ) : null}
        </>
      )}
    </div>
  );
}
