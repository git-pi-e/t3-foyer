// What changed in a thread's folder, the folder itself, and merging a worktree.
import { useEffect, useState } from "react";

import { plural } from "../../../../core/format";
import type { FleetGitStatus } from "../../../../host/fleetTypes";
import { useBoard, useCanvas, useLive } from "../context";
import { Act, Sure } from "../parts";
import type { Card, GitTile, Machine, TileProps } from "../types";
import { merge, readMerge, type MergeState } from "./merge";
import { tell } from "./shell";

/** The most files in a list. The rest is a number. */
const MOST = 40;

/** What Git says about a folder: its status, and the branch or why there is none. */
export function useGit({ id, online }: Pick<Machine, "id" | "online">, folder: string): { readonly status: FleetGitStatus | null; readonly branch: string } {
  const { api } = useCanvas();
  const result = useLive(`git ${id} ${folder} ${online}`, () =>
    online ? api.git?.status({ environmentId: id, input: { cwd: folder, omitWorkingTreeFiles: false } }) : null,
  );
  if (result?._tag !== "Success") return { status: null, branch: !online ? "Offline" : result?._tag === "Initial" ? "Reading…" : "Cannot be read" };
  return result.value?.isRepo ? { status: result.value, branch: result.value.refName ?? "No branch" } : { status: null, branch: "Not a Git repository" };
}

/** A folder on a machine with its two buttons. */
export function Folder({ branch, path, isWorktree, machine: { id, name } }: {
  readonly branch: string;
  readonly path: string;
  readonly isWorktree: boolean;
  readonly machine: Pick<Machine, "id" | "name">;
}) {
  const { api, actions } = useCanvas();
  const opens = useLive(`config ${id}`, () => api.config.configValueAtom(id))?.availableEditors.includes("file-manager");
  const open = async () => {
    const shell = await api.loadShell?.().catch(() => undefined);
    const isOpen = await tell(api, id, shell?.openInEditor, { cwd: path, editor: "file-manager" });
    if (!isOpen) actions.notify(`${name} could not open this folder.`);
  };
  const copy = async () => {
    await navigator.clipboard.writeText(path);
    actions.notify("The path is on your clipboard.");
  };
  return (
    <div className="fc-spread">
      <div className="fc-names">
        <b title={branch}>{branch}</b>
        <small>
          {isWorktree ? "Worktree" : "Project folder"} on {name}
        </small>
        <small className="fc-path" title={path}>
          <bdi>{path}</bdi>
        </small>
      </div>
      <span>
        {opens && api.loadShell ? <Act icon="folder" size={14} label={`Open the folder on ${name}`} onClick={() => void open()} /> : null}
        <Act icon="copy" size={14} label={`Copy the path ${path}`} onClick={() => copy().catch(() => actions.notify("The path could not be copied."))} />
      </span>
    </div>
  );
}

/** Nothing for a file that Git does not count, such as a new one. */
const Lines = ({ insertions, deletions }: { readonly insertions: number; readonly deletions: number }) =>
  insertions + deletions === 0 ? null : (
    <span className="fc-lines">
      <ins>+{insertions.toLocaleString()}</ins> <del>−{deletions.toLocaleString()}</del>
    </span>
  );

export function Files({ files }: { readonly files: FleetGitStatus["workingTree"]["files"] }) {
  return (
    <ul className="fc-files">
      {files.slice(0, MOST).map(({ path, ...lines }) => (
        <li key={path} className="fc-spread" title={path}>
          <bdi className="fc-path fc-cut">{path}</bdi>
          <Lines {...lines} />
        </li>
      ))}
      {files.length > MOST ? <li className="fc-hint">and {(files.length - MOST).toLocaleString()} more</li> : null}
    </ul>
  );
}

function Merge({ machine, folder, project, revision }: { readonly machine: string; readonly folder: string; readonly project: string; readonly revision: string }) {
  const canvas = useCanvas();
  const [state, setState] = useState<MergeState | null>(null);
  const [round, setRound] = useState(0);
  const [isMerging, setMerging] = useState(false);
  // Asked once, after a merge, and when Git says that something moved. Each time takes a shell, so there is no timer.
  useEffect(() => {
    let isOver = false;
    const say = (next: MergeState) => {
      if (!isOver) setState(next);
    };
    readMerge(canvas, { machine, worktree: folder, project }).then(say, () => say({ blocked: "The project’s folder could not be read." }));
    return () => {
      isOver = true;
    };
  }, [canvas, machine, folder, project, revision, round]);

  const look = () => {
    setState(null);
    setRound(round + 1);
  };
  const start = async () => {
    setMerging(true);
    canvas.actions.notify(await merge(canvas, { machine, worktree: folder, project }));
    setMerging(false);
    look();
  };
  const again = <Act icon="refresh" size={14} label="Look again" onClick={look} />;
  if (state === null) return <p className="fc-hint fc-merge fc-spread">Comparing with the project’s folder…</p>;
  if ("blocked" in state) return <p className="fc-hint fc-merge fc-spread">{state.blocked} {again}</p>;
  const { branch, ahead, behind, dirty } = state;
  return (
    <div className="fc-merge fc-spread">
      <p>
        {ahead === 0 ? "Everything is in " : `${plural(ahead, "commit")} not yet in `}
        <b>{branch}</b>.{behind > 0 ? <small> It has {plural(behind, "newer commit")}.</small> : null}
        {dirty > 0 && ahead > 0 ? <small data-tone="wait"> The project’s folder has {plural(dirty, "uncommitted file")}. Commit or stash them first.</small> : null}
      </p>
      {ahead === 0 || dirty > 0 ? again : null}
      {ahead > 0 ? (
        <Sure ask="Press again to merge" className="fc-act fc-main" disabled={dirty > 0 || isMerging} title={`Into ${project}`} onSure={() => void start()}>
          {isMerging ? "Merging…" : `Merge into ${branch}`}
        </Sure>
      ) : null}
    </div>
  );
}

function Changes({ status: { pr, workingTree, hasWorkingTreeChanges } }: { readonly status: FleetGitStatus }) {
  return (
    <>
      {pr ? (
        <small className="fc-cut">
          <a className="fc-focus" href={pr.url} target="_blank" rel="noreferrer" title={pr.title}>
            #{pr.number} {pr.isDraft ? "draft" : pr.state} · {pr.title}
          </a>
        </small>
      ) : null}
      {hasWorkingTreeChanges ? (
        <>
          <p className="fc-total fc-spread">
            {plural(workingTree.fileCount ?? workingTree.files.length, "changed file")} <Lines {...workingTree} />
          </p>
          <Files files={workingTree.files} />
        </>
      ) : (
        <p className="fc-hint">Nothing uncommitted.</p>
      )}
    </>
  );
}

function GitPanel({ card, folder }: { readonly card: Card; readonly folder: string }) {
  const { api } = useCanvas();
  const machine = { id: card.machine, name: card.machineName, online: card.online };
  const { status, branch } = useGit(machine, folder);
  const project = useBoard(({ model }) => model.projects.get(card.project ?? "")?.folder);
  const canAsk = useBoard(({ model }) => Boolean(api.terminal) && ["darwin", "linux"].includes(model.machines.get(card.machine)?.os ?? ""));
  return (
    <>
      <div className="fc-page">
        <Folder branch={branch} path={folder} isWorktree={card.inWorktree} machine={machine} />
        {status ? <Changes status={status} /> : null}
      </div>
      {status && card.inWorktree && project && canAsk ? (
        <Merge machine={card.machine} folder={folder} project={project} revision={`${status.headSha} ${status.aheadCount} ${status.behindCount}`} />
      ) : null}
    </>
  );
}

export function GitBody({ card }: TileProps<GitTile>) {
  if (!card) return <p className="fc-empty">This thread is gone.</p>;
  if (card.folder === null) return <p className="fc-empty">T3 Code does not say which folder this thread is in.</p>;
  return <GitPanel card={card} folder={card.folder} />;
}
