import { useEffect, useRef, useState, type ReactNode } from "react";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { inbox } from "../../core/model";
import { toggleFocus, useUi } from "../../core/ui-state";
import { useNavigation } from "../../host/navigation";
import { Boundary } from "../../kernel/slot";
import type { HeaderProps } from "../../slots/props";
import { Button, Icon, IconButton, Popover, useNow } from "../../ui/kit";
import { ScheduleRows } from "../home/Dashboard";
import { WallpaperSwitcher } from "../wallpaper/Switcher";
import { useOnHome } from "../wallpaper/Wallpaper";
import { ArtifactRows, DecisionRows, ProjectContext, useThreadArtifacts } from "./panels";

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

/** How much fits beside the breadcrumb: full labels, icons only, or nothing. */
function useRoom(root: React.RefObject<HTMLElement | null>): "full" | "icons" | "none" {
  const [room, setRoom] = useState<"full" | "icons" | "none">("full");
  useEffect(() => {
    const header = root.current?.closest("[data-chat-header]");
    if (!header) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      setRoom(width >= 1_020 ? "full" : width >= 660 ? "icons" : "none");
    });
    observer.observe(header);
    return () => observer.disconnect();
  }, [root]);
  return room;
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
  const { member } = useChatProject(chat);
  return (
    <PanelButton icon="artifacts" label="Artifacts" count={thread ? artifacts.length : 0}>
      {() => (
        <ArtifactRows
          artifacts={artifacts}
          environmentId={member?.environmentId ?? null}
          root={member?.root ?? ""}
        />
      )}
    </PanelButton>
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
  const room = useRoom(root);
  return (
    <div
      ref={root}
      className="fy-header-controls"
      data-room={room}
      data-panel={props.rightPanelOpen}
      hidden={room === "none"}
    >
      {onHome ? <FocusButton /> : null}
      {focus && onHome ? null : (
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
              <ArtifactsButton chat={props} />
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
