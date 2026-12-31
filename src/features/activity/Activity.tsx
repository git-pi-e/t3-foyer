// The live activity panel: which files the open thread's agent touches, and which Git commands it runs.
// Everything comes from what T3 already holds for the thread, and nothing runs while the panel is closed.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { allSteps, currentActs, touchedFiles, unexplained, unnamedCommands } from "../../core/activity";
import { useHelper, useOpenFile, useToolCalls, useWorktree } from "../../host/activity";
import { useFolder } from "../../host/files";
import type { FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import { Empty, Icon, IconButton, Segmented, Switch } from "../../ui/kit";
import { useLive } from "./live";
import { answerShortcut, setPanel, usePanel, type ActivityTab } from "./store";
import { Folders } from "./Folders";
import { useWorkplaces } from "./places";
import { Earlier, Git, Log, Touched, Turns } from "./views";

const TABS: ReadonlyArray<{ readonly value: ActivityTab; readonly label: string }> = [
  { value: "tree", label: "Files" },
  { value: "touched", label: "Touched" },
  { value: "log", label: "Log" },
  { value: "git", label: "Git" },
  { value: "turns", label: "Turns" },
];

function Panel({
  thread,
  projectRoot,
  onClose,
  onLeave,
}: {
  readonly thread: FoyerThreadRef;
  readonly projectRoot: string;
  readonly onClose: () => void;
  /** Takes the panel off a narrow chat for a moment. Beside a wide one it stays. */
  readonly onLeave: () => void;
}) {
  const { tab, follow } = usePanel();
  const root = useWorktree(thread) ?? projectRoot;
  const { calls, running, folded, more } = useToolCalls(thread);
  const helper = useHelper(thread);
  const names = useFolder(thread.environmentId, root, "").data?.map(({ name }) => name).join("\n");
  const reading = useMemo(() => ({ helper, top: names === undefined ? null : new Set(names.split("\n")) }), [helper, names]);
  const steps = useMemo(() => allSteps(calls, root, reading), [calls, root, reading]);
  const current = useMemo(() => currentActs(calls, running, root, reading), [calls, running, root, reading]);
  const acts = useMemo(() => steps.filter(({ act }) => act !== "visit"), [steps]);
  const { outside, placeOf, changed: seen, watchers } = useWorkplaces(thread.environmentId, root, steps, calls.length);
  const changed = useMemo(() => unexplained(acts, seen), [acts, seen]);
  const touched = useMemo(() => touchedFiles(acts), [acts]);
  // In the tree a change counts for more than a read of the same file.
  const marked = useMemo(() => touchedFiles([...acts, ...changed]), [acts, changed]);
  const live = useLive(
    useMemo(() => [...changed, ...steps], [changed, steps]),
    current,
  );
  const unread = useMemo(() => unnamedCommands(calls, acts), [calls, acts]);
  const openFile = useOpenFile();
  const [file, setFile] = useState<string | null>(null);

  const open = useRef((_path: string) => {});
  open.current = (path) => {
    // T3's panel covers a narrow window, and this one would lie on top of it.
    onLeave();
    openFile(thread, path);
  };
  // The same function every time, so rows that did not change are not drawn again.
  const onOpen = useCallback((path: string) => open.current(path), []);
  const onHistory = useCallback((path: string) => {
    setFile(path);
    setPanel({ tab: "log" });
  }, []);
  return (
    <>
      <header>
        <h2>Activity</h2>
        {tab === "tree" ? (
          <span className="fy-act-follow" title="Opens folders to the file the agent is on, and closes them again">
            Follow
            <Switch label="Follow the agent" checked={follow} onChange={(next) => setPanel({ follow: next })} />
          </span>
        ) : null}
        <IconButton label="Close activity" icon="close" onClick={onClose} />
      </header>
      <Segmented
        label="Activity views"
        options={TABS}
        value={tab}
        onChange={(next) => {
          setFile(null);
          setPanel({ tab: next });
        }}
      />
      {watchers}
      <div className="fy-activity-body">
        <Boundary
          key={tab}
          name={`activity ${tab}`}
          fallback={<Empty>This view stopped working. The others may still work, and Customize, Health says why.</Empty>}
        >
        {root === "" ? (
          <Empty>T3 doesn’t say which folder this thread works in.</Empty>
        ) : tab === "tree" ? (
          <Folders
            thread={`${thread.environmentId}:${thread.id}`}
            environmentId={thread.environmentId}
            root={root}
            steps={steps}
            outside={outside}
            placeOf={placeOf}
            acts={acts}
            unread={unread}
            touched={marked}
            live={live}
            follow={follow}
            onFile={onOpen}
          />
        ) : tab === "touched" ? (
          <Touched files={touched} changed={changed} onOpen={onOpen} onHistory={onHistory} />
        ) : tab === "log" ? (
          <Log acts={acts} file={file} onClear={() => setFile(null)} onOpen={onOpen} />
        ) : tab === "git" ? (
          <Git acts={acts} onOpen={onOpen} />
        ) : (
          <Turns thread={thread} onOpen={onOpen} />
        )}
        </Boundary>
      </div>
      {tab === "turns" ? null : (
        <Earlier thread={thread} folded={folded} more={more} empty={acts.length === 0} />
      )}
    </>
  );
}

/** The header button and its panel. The panel takes a place beside the chat, or lies over a narrow one. */
export function ActivityControl({
  thread,
  projectRoot,
  narrow,
}: {
  readonly thread: FoyerThreadRef;
  readonly projectRoot: string;
  readonly narrow: boolean;
}) {
  const { open } = usePanel();
  const [over, setOver] = useState(false);
  const [wasNarrow, setWasNarrow] = useState(narrow);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [place, setPlace] = useState<Element | null>(null);
  if (wasNarrow !== narrow) {
    // A panel that was beside the chat stays in sight when T3's own panel takes its room.
    setWasNarrow(narrow);
    setOver(narrow && open);
  }
  const shown = narrow ? over : open;
  const close = () => {
    setOver(false);
    // Closed by hand, so it must not come back once there is room again.
    setPanel({ open: false });
  };
  const toggle = () => (shown ? close() : narrow ? setOver(true) : setPanel({ open: true }));
  useEffect(() => {
    // T3 draws a thread in a window of its own from here too, and that one has no shortcut.
    if (button?.ownerDocument === document) return answerShortcut(toggle);
  });
  useEffect(() => {
    if (!over || !button) return;
    const page = button.ownerDocument;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (page.querySelector('[data-slot$="popup"][data-open], .fy-popover:popover-open')) return;
      // Marked as used, or T3 would stop the agent with the same press.
      event.preventDefault();
      close();
    };
    page.addEventListener("keydown", onKeyDown);
    return () => page.removeEventListener("keydown", onKeyDown);
  }, [over, button]);
  useLayoutEffect(() => {
    // T3 lays the chat out as a row under its header, so a last child of that row docks itself.
    setPlace(button?.closest("[data-chat-header]")?.nextElementSibling ?? null);
  });
  return (
    <>
      <button
        ref={setButton}
        type="button"
        data-slot="button"
        className="fy-button fy-header-pill fy-header-panel"
        title="Activity"
        aria-label="Activity"
        aria-expanded={shown}
        // The panel stays from thread to thread, so the button stays pressed with it.
        aria-pressed={shown}
        onClick={toggle}
      >
        <Icon name="activity" size={16} />
      </button>
      {shown && place
        ? createPortal(
            <aside className="fy-activity" aria-label="Live activity" data-over={narrow ? "" : undefined}>
              <Boundary
                key={`${thread.environmentId}:${thread.id}`}
                name="activity panel"
                fallback={<Empty>This part stopped working. Customize, Health says why.</Empty>}
              >
                <Panel
                  thread={thread}
                  projectRoot={projectRoot}
                  onClose={close}
                  onLeave={() => setOver(false)}
                />
              </Boundary>
            </aside>,
            place,
          )
        : null}
    </>
  );
}
