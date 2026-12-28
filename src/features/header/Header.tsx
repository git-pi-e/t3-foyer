import { useEffect, useRef, useState, type ReactNode } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { inbox } from "../../core/model";
import { toggleFocus, useUi } from "../../core/ui-state";
import { knowsActivity } from "../../host/activity";
import { ArtifactPage, useOpenArtifactFile } from "../../host/artifacts";
import { useNavigation } from "../../host/navigation";
import type { FoyerArtifact } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import type { HeaderProps } from "../../slots/props";
import { Button, Icon, IconButton, Popover, useNow } from "../../ui/kit";
import { ActivityControl } from "../activity/Activity";
import { ScheduleRows } from "../home/Dashboard";
import { WallpaperSwitcher } from "../wallpaper/Switcher";
import { useOnHome } from "../wallpaper/Wallpaper";
import { ArtifactRows, DecisionRows, EarlierArtifacts, ProjectContext, useThreadArtifacts } from "./panels";

function PanelButton({
  icon,
  label,
  count = 0,
  children,
}: {
  readonly icon: string;
  readonly label: string;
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
          <h2>{label}</h2>
          {children(close)}
        </>
      )}
    </Popover>
  );
}

export function DecisionsButton() {
  const { features, home } = useConfig();
  const { threads } = useWorkspace();
  const now = useNow();
  if (!features.headerDecisions) return null;
  const count = inbox(threads, home.days, now).filter(({ severity }) => severity === "ask").length;
  return (
    <PanelButton icon="decisions" label="Decisions" count={count}>
      {(close) => <DecisionRows onOpen={close} />}
    </PanelButton>
  );
}

export function LoopsButton() {
  const { features } = useConfig();
  const navigation = useNavigation();
  if (!features.headerLoops) return null;
  return (
    <PanelButton icon="repeat" label="Loops">
      {(close) => (
        <>
          <ScheduleRows limit={12} />
          <Button
            look="quiet"
            onClick={() => {
              close();
              navigation.openStock("schedules");
            }}
          >
            Manage scheduled tasks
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

/** How much fits beside the breadcrumb: full labels, icons only, or no more than the activity button. */
function useRoom(root: React.RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState<"full" | "icons" | "none">("full");
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useEffect(() => {
    const header = root.current?.closest("[data-chat-header]");
    if (!header) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      setRoom(width >= 1_020 ? "full" : width >= 660 ? "icons" : "none");
      // With the activity panel beside it, the chat would get narrower than a phone.
      setNarrow(width < 600);
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, [root]);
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

function ContextButton({ chat }: { readonly chat: HeaderProps }) {
  const { entry } = useChatProject(chat);
  return entry ? (
    <PanelButton icon="context" label="Context">
      {() => <ProjectContext entry={entry} />}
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
  const { room, narrow } = useRoom(root);
  const full = room === "none";
  // A draft has no agent yet, so there is nothing to watch.
  const activity = features.headerActivity && props.isServerThread;
  return (
    <div
      ref={root}
      className="fy-header-controls"
      data-room={room}
      data-panel={props.rightPanelOpen}
      hidden={full && !activity}
    >
      {/* Unmeasured, it could open wide for a moment and then stay in the way of a narrow chat. */}
      {activity && narrow !== null ? (
        <Boundary name="header activity">
          <ActivityButton chat={props} narrow={narrow} />
        </Boundary>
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
            <DecisionsButton />
          </Boundary>
          {features.headerArtifacts ? (
            <Boundary name="header artifacts">
              {/* A page left open closes with its thread. */}
              <ArtifactsButton key={`${props.activeThreadEnvironmentId}:${props.activeThreadId}`} chat={props} />
            </Boundary>
          ) : null}
          <Boundary name="header loops">
            <LoopsButton />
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
