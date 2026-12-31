// The lists of the activity panel. The live tree has a file of its own.
import { memo, useEffect, useMemo, useRef, useState } from "react";

import { nameOf, parentOf, shortFolder, type FileAct, type Touch } from "../../core/activity";
import { plural, when } from "../../core/format";
import { useLoadEarlier, useTurns } from "../../host/activity";
import type { FoyerThreadRef, FoyerToolCalls, FoyerTurn } from "../../host/types";
import { Button, Empty, Icon, IconButton, useNow } from "../../ui/kit";
import { ActTag, LongList } from "./parts";

type OpenFile = (path: string) => void;

function About({ act, now, times = 1 }: { readonly act: FileAct; readonly now: number; readonly times?: number }) {
  const git = act.act === "git";
  // A folder has a slash at the end.
  const path = act.path.replace(/\/$/, "");
  const folder = shortFolder(git ? path : parentOf(path));
  return (
    <>
      <Icon name={git ? "branch" : path === act.path ? "file" : "folder"} size={15} />
      <span className="fy-row-text">
        <strong>{git ? act.label : nameOf(path)}</strong>
        <span>
          {folder || (git && act.guessed ? "Folder not known" : "Project folder")} · {act.act === "changed" ? act.label : when(act.at, now)}
          {times > 1 ? ` · ${times} times` : ""}
        </span>
      </span>
    </>
  );
}

const TouchedRow = memo(function TouchedRow({
  act,
  times,
  now,
  onHistory,
  onOpen,
}: {
  readonly act: FileAct;
  readonly times: number;
  readonly now: number;
  readonly onHistory: OpenFile;
  readonly onOpen: OpenFile;
}) {
  return (
    <li className="fy-act-row">
      <button type="button" title={`History of ${act.path}`} onClick={() => onHistory(act.path)}>
        <About act={act} now={now} times={times} />
        <ActTag act={act} />
      </button>
      <IconButton
        label="Open the file"
        icon="out"
        disabled={act.act === "delete"}
        onClick={() => onOpen(act.path)}
      />
    </li>
  );
});

export function Touched({
  files,
  changed,
  onHistory,
  onOpen,
}: {
  readonly files: ReadonlyArray<Touch>;
  /** Files that Git sees a change in, although no step named them. */
  readonly changed: ReadonlyArray<FileAct>;
  readonly onHistory: OpenFile;
  readonly onOpen: OpenFile;
}) {
  const now = useNow();
  const others = useMemo(() => changed.toSorted((a, b) => b.at - a.at || a.path.localeCompare(b.path)), [changed]);
  if (files.length === 0 && others.length === 0) return <Empty>No files yet. They show up here while the agent works.</Empty>;
  return (
    <>
      <LongList rows={files}>
        {({ last, times }) => (
          <TouchedRow key={last.path} act={last} times={times} now={now} onHistory={onHistory} onOpen={onOpen} />
        )}
      </LongList>
      {others.length > 0 ? (
        <>
          <p className="fy-act-others">
            Changed in Git <span>By a script, or by someone else. No step names them.</span>
          </p>
          <LongList rows={others}>{(act) => <LogRow key={act.path} act={act} now={now} onOpen={onOpen} />}</LongList>
        </>
      ) : null}
    </>
  );
}

const LogRow = memo(function LogRow({
  act,
  now,
  onOpen,
}: {
  readonly act: FileAct;
  readonly now: number;
  readonly onOpen: OpenFile;
}) {
  if (act.act === "git" || act.path.endsWith("/")) {
    return (
      <li>
        <div>
          <About act={act} now={now} />
          {act.act === "git" ? null : <ActTag act={act} />}
        </div>
      </li>
    );
  }
  return (
    <li>
      <button type="button" title={act.path} onClick={() => onOpen(act.path)}>
        <About act={act} now={now} />
        <ActTag act={act} />
      </button>
    </li>
  );
});

export function Log({
  acts,
  file,
  onClear,
  onOpen,
}: {
  readonly acts: ReadonlyArray<FileAct>;
  readonly file: string | null;
  readonly onClear: () => void;
  readonly onOpen: OpenFile;
}) {
  const now = useNow();
  const rows = useMemo(
    () => (file === null ? acts : acts.filter(({ act, path }) => act !== "git" && path === file)).toReversed(),
    [acts, file],
  );
  return (
    <>
      {file === null ? null : (
        <p className="fy-act-filter">
          <span title={file}>Only {nameOf(file)}</span>
          <IconButton label="Show every file" icon="close" onClick={onClear} />
        </p>
      )}
      {rows.length === 0 ? (
        <Empty>Nothing yet. Each file and Git command shows up here as it finishes.</Empty>
      ) : (
        <LongList rows={rows}>{(act) => <LogRow key={act.key} act={act} now={now} onOpen={onOpen} />}</LongList>
      )}
    </>
  );
}

export function Git({ acts, onOpen }: { readonly acts: ReadonlyArray<FileAct>; readonly onOpen: OpenFile }) {
  const now = useNow();
  const rows = useMemo(() => acts.filter(({ act }) => act === "git").toReversed(), [acts]);
  return (
    <>
      {rows.length === 0 ? <Empty>No Git commands yet.</Empty> : null}
      <LongList rows={rows}>{(act) => <LogRow key={act.key} act={act} now={now} onOpen={onOpen} />}</LongList>
      <p className="fy-faint">
        Commands inside loops and conditions are left out, because nobody can say which of them ran.
      </p>
    </>
  );
}

const TurnRow = memo(function TurnRow({
  turn: { number, at, files, total },
  now,
  first,
  onOpen,
}: {
  readonly turn: FoyerTurn;
  readonly now: number;
  readonly first: boolean;
  readonly onOpen: OpenFile;
}) {
  return (
    <li>
      <details open={first}>
        <summary>
          <span className="fy-row-text">
            <strong>Turn {number}</strong>
            <span>
              {plural(total, "file")} · {when(at, now)}
            </span>
          </span>
        </summary>
        <ul>
          {files.map(({ path, added, removed }) => (
            <li key={path}>
              <button type="button" title={path} onClick={() => onOpen(path)}>
                <span>{path}</span>
                <small>
                  +{added.toLocaleString()} −{removed.toLocaleString()}
                </small>
              </button>
            </li>
          ))}
        </ul>
        {total > files.length ? <Empty>T3 lists the first {files.length} files of this turn.</Empty> : null}
      </details>
    </li>
  );
});

export function Turns({ thread, onOpen }: { readonly thread: FoyerThreadRef; readonly onOpen: OpenFile }) {
  const turns = useTurns(thread);
  const now = useNow();
  if (turns.length === 0) return <Empty>Each finished turn that changed files shows up here.</Empty>;
  return (
    <LongList rows={turns}>
      {(turn) => (
        <TurnRow key={turn.key} turn={turn} now={now} first={turn.key === turns[0]!.key} onOpen={onOpen} />
      )}
    </LongList>
  );
}

/** T3 sends only the latest part of a thread, so the panel says what is missing and offers to fetch it. */
export function Earlier({
  thread,
  folded,
  more,
  empty,
}: Pick<FoyerToolCalls, "folded" | "more"> & {
  readonly thread: FoyerThreadRef;
  readonly empty: boolean;
}) {
  const load = useLoadEarlier();
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");
  const tried = useRef(false);
  const include = async (anchors: ReadonlyArray<string | null>) => {
    setState("loading");
    let worked = true;
    for (const anchor of anchors) worked = (await load(thread, anchor)) && worked;
    setState(worked ? "idle" : "failed");
  };
  const newest = folded.map(({ anchor }) => anchor).toReversed();
  useEffect(() => {
    // An old thread would open on an empty panel, so its last turn comes by itself.
    if (tried.current || !empty || newest.length === 0) return;
    tried.current = true;
    void include(newest.slice(0, 1));
  });
  if (folded.length === 0 && !more) return null;
  const steps = folded.reduce((sum, turn) => sum + turn.steps, 0);
  return (
    <footer className="fy-faint">
      <p>
        {state === "failed"
          ? "T3 could not load them. Try again."
          : steps > 0 && !more
            ? `${plural(steps, "earlier step")} not included yet.`
            : "Earlier steps are not included yet."}
      </p>
      <Button
        disabled={state === "loading"}
        onClick={() => void include(newest.length > 0 ? newest.slice(0, 10) : [null])}
      >
        {state === "loading" ? "Loading…" : "Include more"}
      </Button>
    </footer>
  );
}
