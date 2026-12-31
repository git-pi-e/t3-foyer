// The project's folders, with the files an agent reads and changes lighting up in place.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { foldersOf, nameOf, parentOf, type Act, type FileAct, type Touch } from "../../core/activity";
import { foldersFirst } from "../../core/format";
import { useFolder } from "../../host/files";
import { Empty, Icon } from "../../ui/kit";
import { ActTag } from "./parts";
import type { Live } from "./live";
import { keepFolders, openedFolders } from "./store";

const MOST_ROWS = 400;

interface Tree {
  readonly environmentId: string;
  readonly root: string;
  readonly live: Live;
  readonly follow: boolean;
  /** The last thing that happened to each file. */
  readonly last: ReadonlyMap<string, FileAct>;
  /** How many of the thread's files are somewhere under each folder. */
  readonly inside: ReadonlyMap<string, number>;
  /** Goes up whenever a folder's listing is out of date. */
  readonly changes: ReadonlyMap<string, number>;
  readonly unread: number;
  readonly isOpen: (folder: string) => boolean;
  readonly toggle: (folder: string) => void;
  readonly onFile: (path: string) => void;
}

const LISTED: ReadonlySet<Act> = new Set<Act>(["create", "write", "delete", "move"]);

/**
 * One file or folder. A folder can show hundreds of these, and every step of the agent draws the tree again.
 * So a row takes only what it shows, and is left alone while none of that changes.
 */
const Row = memo(function Row({
  path,
  folder,
  open,
  lit,
  now,
  reveal,
  last,
  count,
  onToggle,
  onFile,
}: {
  readonly path: string;
  readonly folder: boolean;
  readonly open: boolean;
  readonly lit: boolean;
  /** What the agent is doing to it right now. */
  readonly now: FileAct | undefined;
  /** Goes up when this row should scroll into view. */
  readonly reveal: number;
  readonly last: FileAct | undefined;
  readonly count: number | undefined;
  readonly onToggle: (folder: string) => void;
  readonly onFile: (path: string) => void;
}) {
  const row = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (reveal > 0) row.current?.scrollIntoView({ block: "nearest" });
  }, [reveal]);
  const gone = last?.act === "delete" && lit;
  return (
    <button
      ref={row}
      type="button"
      data-path={path}
      data-lit={lit ? "" : undefined}
      data-now={now ? "" : undefined}
      data-gone={gone ? "" : undefined}
      aria-expanded={folder ? open : undefined}
      disabled={gone}
      title={path}
      onClick={() => (folder ? onToggle(path) : onFile(path))}
    >
      <span className="fy-tree-arrow">{folder ? <Icon name={open ? "down" : "right"} size={13} /> : null}</span>
      <Icon name={folder ? "folder" : "file"} size={15} />
      <span>{nameOf(path)}</span>
      {now ? <ActTag act={now} now /> : last ? <ActTag act={last} /> : null}
      {count ? <small title="Files touched or changed in here">{count}</small> : null}
    </button>
  );
});

function Level({ tree, folder }: { readonly tree: Tree; readonly folder: string }) {
  const listing = useFolder(tree.environmentId, tree.root, folder);
  const { refresh } = listing;
  const changes = tree.changes.get(folder) ?? 0;
  const drawn = useRef(changes);
  useEffect(() => {
    if (drawn.current === changes) return;
    drawn.current = changes;
    refresh();
  }, [changes, refresh]);
  // A checkout or a build changes files without naming them, so the listing catches up a little later.
  const caught = useRef(tree.unread);
  useEffect(() => {
    if (caught.current === tree.unread) return;
    const timer = setTimeout(() => {
      caught.current = tree.unread;
      refresh();
    }, 900);
    return () => clearTimeout(timer);
  }, [tree.unread, refresh]);

  const entries = listing.data ?? [];
  const names = new Set(entries.map(({ path }) => path));
  // A file or folder on the way to a lit file that this listing has never heard of.
  const missing = [...tree.live.lit.keys()]
    .filter((path) => folder === "" || (path.startsWith(`${folder}/`) && path.length > folder.length + 1))
    .map((path) => {
      const next = path.indexOf("/", folder === "" ? 0 : folder.length + 1);
      return next < 0 ? path : path.slice(0, next);
    })
    .filter((path) => !names.has(path));
  // One that is being written right now shows before it is there.
  const coming = [...new Set(missing.filter((path) => [...tree.live.current.values()].some((act) => `${act.path}/`.startsWith(`${path}/`) && act.act !== "delete")))];
  const asked = missing.filter((path) => tree.last.get(path)?.act !== "delete").join("\n");
  useEffect(() => {
    if (asked !== "") refresh();
  }, [asked, refresh]);

  if (listing.error) return <Empty>{listing.error}</Empty>;
  if (!listing.data) return <Empty>{listing.loading ? "Loading…" : "T3 can’t list this folder."}</Empty>;
  // A file that was just deleted stays a moment, so the deletion can be seen.
  const deleted = missing.filter((path) => tree.last.get(path)?.act === "delete");
  const rows = [
    ...entries.filter(({ name }) => name !== ".git"),
    ...deleted.map((path) => ({ path, name: nameOf(path), folder: false })),
    ...coming.map((path) => ({ path, name: nameOf(path), folder: !tree.live.current.has(path) })),
  ].sort(foldersFirst);
  if (rows.length === 0) return <Empty>This folder is empty.</Empty>;
  // In a huge folder, the files this thread touched are never the ones left out.
  const shown =
    rows.length <= MOST_ROWS
      ? rows
      : rows.filter(({ path }, index) => index < MOST_ROWS || tree.last.has(path) || tree.inside.has(path));
  return (
    <ul className="fy-tree">
      {shown.map(({ path, folder: isFolder }) => {
        const open = isFolder && names.has(path) && tree.isOpen(path);
        // A folder the agent went to is noted with a slash at the end.
        const noted = isFolder ? `${path}/` : path;
        return (
          <li key={path}>
            <Row
              path={path}
              folder={isFolder}
              open={open}
              lit={tree.live.lit.has(noted)}
              now={tree.live.current.get(noted)}
              reveal={tree.follow && tree.live.latest === noted ? tree.live.pulse : 0}
              last={tree.last.get(noted)}
              count={isFolder && !open ? tree.inside.get(path) : undefined}
              onToggle={tree.toggle}
              onFile={tree.onFile}
            />
            {open ? <Level tree={tree} folder={path} /> : null}
          </li>
        );
      })}
      {shown.length < rows.length ? (
        <li>
          <Empty>{(rows.length - shown.length).toLocaleString()} more in this folder.</Empty>
        </li>
      ) : null}
    </ul>
  );
}

export function LiveTree({
  thread,
  environmentId,
  root,
  acts,
  unread,
  touched,
  live,
  follow,
  onFile,
}: {
  /** The thread's key, which the opened folders are kept under. */
  readonly thread: string;
  readonly environmentId: string;
  /** How many finished commands may have changed files without saying which. */
  readonly unread: number;
  readonly root: string;
  readonly acts: ReadonlyArray<FileAct>;
  readonly touched: ReadonlyArray<Touch>;
  readonly live: Live;
  readonly follow: boolean;
  readonly onFile: (path: string) => void;
}) {
  // Folders the user opened stay open. The ones opened for a lit file close when it goes dark.
  const [mine, setMine] = useState(() => openedFolders(thread));
  useEffect(() => keepFolders(thread, mine), [thread, mine]);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const followed = useMemo(
    () => new Set(follow ? [...live.lit.keys()].flatMap(foldersOf) : []),
    [follow, live.lit],
  );
  const isOpen = (folder: string) => mine.has(folder) || (followed.has(folder) && !shut.has(folder));
  // The rows keep one function for their clicks, so it looks the folders up as they are when it is called.
  const now = useRef({ isOpen, followed });
  useEffect(() => {
    now.current = { isOpen, followed };
  });
  const toggle = useCallback((folder: string) => {
    const open = now.current.isOpen(folder);
    const isFollowed = now.current.followed.has(folder);
    const change = (add: boolean) => (current: ReadonlySet<string>) => {
      const next = new Set(current);
      if (add) next.add(folder);
      else next.delete(folder);
      return next;
    };
    setMine(change(!open));
    setShut(change(open && isFollowed));
  }, []);
  useEffect(() => {
    // A folder closed by hand opens again once the agent has left it and come back.
    setShut((current) => {
      const still = [...current].filter((folder) => followed.has(folder));
      return still.length === current.size ? current : new Set(still);
    });
  }, [followed]);
  const last = useMemo(() => new Map(touched.map((file) => [file.last.path, file.last])), [touched]);
  const inside = useMemo(() => {
    const counts = new Map<string, number>();
    for (const file of touched) {
      for (const folder of foldersOf(file.last.path)) counts.set(folder, (counts.get(folder) ?? 0) + 1);
    }
    return counts;
  }, [touched]);
  const changes = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { act, path } of acts) {
      if (LISTED.has(act)) counts.set(parentOf(path), (counts.get(parentOf(path)) ?? 0) + 1);
    }
    return counts;
  }, [acts]);
  return (
    <Level
      folder=""
      tree={{ environmentId, root, live, follow, last, inside, changes, unread, isOpen, toggle, onFile }}
    />
  );
}
