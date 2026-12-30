import { Fragment, useEffect, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";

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
import { WallpaperButton } from "../wallpaper/Picker";
import { useOnHome } from "../wallpaper/Wallpaper";
import { ArtifactRows, EarlierArtifacts, ProjectContext, useThreadArtifacts } from "./panels";

/** The narrowest header a button still has a place in. Below that it is in the More menu. */
type Fits = "icons" | "few";

function PanelButton({
  icon,
  label,
  detail = "",
  count = 0,
  quiet = false,
  fits = "icons",
  children,
}: {
  readonly icon: string;
  readonly label: string;
  /** The project or thread that the list belongs to, beside its title. */
  readonly detail?: string | undefined;
  readonly count?: number;
  /** A count of what is there, where the others count what waits for the person. */
  readonly quiet?: boolean;
  readonly fits?: Fits;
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
          aria-label={count > 0 ? `${label}, ${count}` : label}
          data-icon={icon}
          data-fits={fits}
          {...button}
        >
          <Icon name={icon} size={15} />
          <span>{label}</span>
          {count > 0 ? <em data-quiet={quiet ? "" : undefined}>{count}</em> : null}
          <Icon name="down" size={10} />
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
    <PanelButton icon="decisions" label="Decisions" detail={project?.title} count={open.length} fits="few">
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

/** A click this soon after the pointer has opened a list was meant to open it, and must not close it. */
const SETTLED = 400;

/**
 * One tray for buttons that work the same way.
 * With one list open, the pointer opens the others as it moves along, as in the menu bar of a Mac.
 * The stylesheet takes the tray away while none of its buttons shows.
 */
export function Group({ kind, label, children }: { readonly kind: "lists" | "look"; readonly label: string; readonly children: ReactNode }) {
  const switchedAt = useRef(Number.NEGATIVE_INFINITY);
  const follow = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== "mouse" || event.buttons !== 0) return;
    const next = (event.target as Element).closest<HTMLElement>("button[popovertarget]");
    const open = event.currentTarget.querySelector<HTMLElement>('button[popovertarget][aria-expanded="true"]');
    if (!next || !open || next === open) return;
    // What is being typed in the open list would be lost.
    const panel = open.ownerDocument.getElementById(open.getAttribute("popovertarget") ?? "");
    if (panel?.querySelector(":is(input, textarea):focus")) return;
    switchedAt.current = event.timeStamp;
    next.click();
  };
  const keep = (event: MouseEvent<HTMLDivElement>) => {
    // React also sends the clicks inside an open list through here, and those are not for its button.
    if (!event.currentTarget.contains(event.target as Element)) return;
    if (event.nativeEvent.isTrusted && event.timeStamp - switchedAt.current < SETTLED) event.preventDefault();
  };
  return (
    <div role="group" aria-label={label} className="fy-header-group" data-kind={kind} onPointerOver={kind === "lists" ? follow : undefined} onClick={kind === "lists" ? keep : undefined}>
      {children}
    </div>
  );
}

interface Spilled {
  readonly button: HTMLButtonElement;
  readonly icon: string;
  readonly label: string;
  readonly value: string;
}

/** The buttons that the stylesheet took out for lack of room. Read when the menu opens, so nothing has to watch them. */
function spilled(controls: Element | null | undefined): ReadonlyArray<Spilled> {
  return [...(controls?.querySelectorAll<HTMLButtonElement>(".fy-header-pill[data-fits]") ?? [])]
    .filter((button) => button.getClientRects().length === 0)
    .map((button) => {
      const text = button.querySelector(":scope > span")?.textContent ?? "";
      return {
        button,
        icon: button.dataset.icon ?? "circle",
        label: button.dataset.label ?? text,
        value: button.dataset.value ?? button.querySelector("em")?.textContent ?? "",
      };
    });
}

function MoreRows({ read, close }: { readonly read: () => ReadonlyArray<Spilled>; readonly close: () => void }) {
  const [rows] = useState(read);
  return rows.length === 0 ? (
    <Empty>Everything has a place in the header now.</Empty>
  ) : (
    <ul className="fy-spilled">
      {rows.map(({ button, icon, label, value }) => (
        <li key={label}>
          <button
            type="button"
            onClick={() => {
              close();
              // Each row presses the button it stands for, so every panel has one place in the code.
              button.click();
            }}
          >
            <Icon name={icon} size={15} />
            <span>{label}</span>
            {value ? <small>{value}</small> : null}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** What no longer fits in a narrow header stays one click away. */
function MoreButton() {
  const anchor = useRef<HTMLSpanElement>(null);
  return (
    <span ref={anchor} className="fy-header-more" data-overflow-button="">
      <Popover
        className="fy-panel fy-more-panel"
        trigger={(button) => (
          <button type="button" data-slot="button" className="fy-button fy-button-pill fy-button-icon" title="More" aria-label="More" {...button}>
            <Icon name="more" size={15} />
          </button>
        )}
      >
        {(close) => <MoreRows read={() => spilled(anchor.current?.closest(".fy-header-controls"))} close={close} />}
      </Popover>
    </span>
  );
}

type Room = "full" | "icons" | "few" | "none";

/** T3's own buttons, and a title that can still be read. Home has only its project there. */
const TAKEN = { home: 300, thread: 460 };

/**
 * How much fits beside the breadcrumb. The names go first.
 * After that the lists that matter less move into the menu for more, and at last everything but the activity button does.
 * It goes by what is there, hidden or not, so a button that comes and goes cannot make the others flicker.
 */
function roomFor(width: number, controls: HTMLElement, onHome: boolean): Room {
  if (width < 660) return "none";
  const pills = [...controls.querySelectorAll(".fy-header-pill:not(.fy-header-panel, .fy-wall-button), .fy-header-soon")];
  // The ends and the arrow, and then about seven pixels for each letter.
  const labels = pills.reduce((sum, pill) => sum + 38 + 6.8 * (pill.textContent?.length || 10), 0);
  // The number of a readout stays when the names go.
  const icons = pills.reduce((sum, pill) => sum + 44 + 6.8 * (pill.matches(".fy-header-readout") ? (pill.textContent?.length ?? 0) - " tokens".length : (pill.querySelector("em")?.textContent?.length ?? 0)), 0);
  const others = controls.querySelectorAll(".fy-header-panel, .fy-wall-button, .fy-button:not(.fy-header-pill, .fy-header-more *)").length;
  // The ends of each tray and the gaps between them.
  const left = width - TAKEN[onHome ? "home" : "thread"] - others * 36 - controls.querySelectorAll(".fy-header-group").length * 16;
  return left >= labels ? "full" : left >= icons ? "icons" : "few";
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
    // The number of tokens becomes "Cache 4 min" when a turn ends, which is a change of text and five times as wide.
    parts.observe(controls, { childList: true, subtree: true, characterData: true });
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
  const title = useWorkspace().threads.find(({ environmentId, id }) => environmentId === thread?.environmentId && id === thread.id)?.title;
  const openFile = useOpenArtifactFile();
  const [page, setPage] = useState<FoyerArtifact | null>(null);
  return (
    <>
      <PanelButton icon="artifacts" label="Artifacts" detail={title} count={thread ? artifacts.length : 0} quiet>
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

/**
 * The controls at the right of T3's chat header. Each one can fail without the others.
 * They are grouped by what a press does, and each kind looks like it. A number to read is plain text.
 * What drops a list has an arrow, and all of those share one tray. What starts something is outlined.
 * The switch for the activity panel is a bare icon beside T3's own buttons, which show and hide panels too.
 * Whose list it is, the project's or the thread's, stands at the top of the list.
 */
export function HeaderControls({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const props = slotProps as unknown as HeaderProps;
  const { features, wallpaper } = useConfig();
  const { focus } = useUi();
  const onHome = useOnHome();
  const root = useRef<HTMLDivElement>(null);
  const { room, narrow } = useRoom(root, onHome);
  const tight = room === "none";
  // A draft has no agent yet, so there is nothing to watch.
  const activity = features.headerActivity && props.isServerThread;
  const thread = `${props.activeThreadEnvironmentId}:${props.activeThreadId}`;
  // A chat without a wallpaper needs no button for it. Where it is turned off, the button stays until the next chat, or its list would close under the pointer.
  const [hadWallpaper, setHadWallpaper] = useState("");
  if (wallpaper.chats !== "none" && hadWallpaper !== thread) setHadWallpaper(thread);
  const offersWallpaper = wallpaper.chats !== "none" || hadWallpaper === thread;
  // Focus mode leaves Home with its composer and the button that ends it.
  const bare = focus && onHome;
  return (
    <div ref={root} className="fy-header-controls" data-room={room} data-panel={props.rightPanelOpen} data-overflow="">
      {/* Both belong to one thread, so another one starts them afresh. */}
      {props.isServerThread ? (
        <Fragment key={thread}>
          {/* A warning has to come in a narrow window as well, and one of its links makes this one narrow. */}
          <Boundary name="header same file">
            <Clashes chat={props} />
          </Boundary>
          <Boundary name="header usage">
            <UsageButton thread={{ environmentId: props.activeThreadEnvironmentId, id: props.activeThreadId }} />
          </Boundary>
        </Fragment>
      ) : null}
      {bare ? null : (
        <>
          <Group kind="lists" label="Lists">
            <Boundary name="header decisions">
              <Decisions chat={props} />
            </Boundary>
            {features.headerContext ? (
              <Boundary name="header context">
                <ContextButton chat={props} />
              </Boundary>
            ) : null}
            <Boundary name="header loops">
              <Loops chat={props} />
            </Boundary>
            {features.headerArtifacts ? (
              <Boundary name="header artifacts">
                {/* A page left open closes with its thread. */}
                <ArtifactsButton key={thread} chat={props} />
              </Boundary>
            ) : null}
            {room === "few" || tight ? (
              <Boundary name="header more">
                <MoreButton />
              </Boundary>
            ) : null}
          </Group>
          <Boundary name="header mark">
            <MarkButton />
          </Boundary>
        </>
      )}
      {/* Focus mode keeps the button that ends it, however narrow the window is. */}
      {onHome || offersWallpaper ? (
        <Group kind="look" label="Look">
          {onHome && (!tight || bare) ? <FocusButton /> : null}
          {bare ? null : (
            <Boundary name="header wallpapers">
              <WallpaperButton />
            </Boundary>
          )}
        </Group>
      ) : null}
      {/* Last, so it stands with T3's own buttons for panels. */}
      {/* Unmeasured, it could open wide for a moment and then stay in the way of a narrow chat. */}
      {activity && narrow !== null ? (
        <Boundary name="header activity">
          <ActivityButton chat={props} narrow={narrow} />
        </Boundary>
      ) : null}
    </div>
  );
}
