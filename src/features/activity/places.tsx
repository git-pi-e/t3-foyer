// Finds the repository around each folder the agent works in, and what Git sees changed there.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { below, foldersInside, foldersOutside, isAbsolute, ownChange, parentOf, placeIn, type FileAct } from "../../core/activity";
import { useChangedFiles } from "../../host/changes";
import { useFile, useFolder } from "../../host/files";
import { Boundary } from "../../kernel/slot";

/** How many searches for a repository run at a time, and among how many of the latest folders. */
const AT_ONCE = 4;
const MOST_SEARCHED = 24;
/** A folder T3 cannot list is tried again later, and each time a little less soon. */
const RETRY = 60_000;
/** Each repository costs T3 a look with Git, again and again while the agent works in it. */
const MOST_WATCHED = 6;
const MOST_CHANGED = 500;
const FIRST_LOOKS = 4_000;
/** How many of the last steps say where the agent is. */
export const LATELY = 12;

/** What a search found. Without a home, the folder is gone or its machine did not answer. */
export interface Place {
  readonly home: string | null;
  readonly git: boolean;
}
const depth = (path: string) => path.split("/").filter(Boolean).length;
/** Above this lie a person's whole home and the disk, which are nobody's project. */
const SHALLOWEST = 3;
/** Folders for passing work sit right below /tmp, and are small enough to list. */
const isTop = (path: string) => depth(path) < (path.startsWith("/tmp/") ? 2 : SHALLOWEST);
/** Downloads or Documents hold far more than one piece of work, so only a repository is shown from there. */
export const isWide = (path: string) => isTop(path) || (/^\/(?:Users|home)\//.test(path) && depth(path) === SHALLOWEST);

type OnPlace = (start: string, place: Place) => void;
interface Search {
  readonly environmentId: string;
  readonly start: string;
  readonly onPlace: OnPlace;
}

/** Walks up from a folder to the repository around it, and no further than `top`. */
function Home({ environmentId, start, at, top, onPlace }: Search & { readonly at: string; readonly top: string | null }) {
  const head = useFile(environmentId, at, ".git/HEAD");
  // While T3 is still asking, an error is the one from before.
  const asked = head.data !== null || (head.error !== null && !head.loading);
  // In a worktree, .git is a file.
  const link = useFile(environmentId, at, asked && !head.data?.exists ? ".git" : null);
  const found = head.data?.exists === true || link.data?.exists === true;
  const done = found || (asked && (link.data !== null || (link.error !== null && !link.loading)));
  const up = parentOf(at);
  useEffect(() => {
    if (found) onPlace(start, { home: at, git: true });
  }, [found, start, at, onPlace]);
  if (!done || found) return null;
  return isTop(up) || at === top ? (
    <Plain environmentId={environmentId} start={start} onPlace={onPlace} />
  ) : (
    <Home key={up} environmentId={environmentId} start={start} at={up} top={top} onPlace={onPlace} />
  );
}

/** A folder in no repository stands for itself, as long as it is there. */
function Plain({ environmentId, start, onPlace }: Search) {
  const { data, error, loading } = useFolder(environmentId, start, "");
  const there = data !== null;
  const failed = !there && error !== null && !loading;
  useEffect(() => {
    if (there || failed) onPlace(start, { home: there ? start : null, git: false });
  }, [there, failed, start, onPlace]);
  return null;
}

/** Where each folder belongs, found out once and kept. */
function usePlaces() {
  const [places, setPlaces] = useState<ReadonlyMap<string, Place & { readonly tries: number; readonly again: number }>>(new Map());
  const onPlace = useCallback<OnPlace>(
    (start, place) =>
      setPlaces((before) => {
        const tries = (before.get(start)?.tries ?? 0) + 1;
        const again = place.home === null ? Date.now() + RETRY * 2 ** Math.min(tries - 1, 5) : Infinity;
        return new Map(before).set(start, { ...place, tries, again });
      }),
    [],
  );
  const next = Math.min(...[...places.values()].map(({ again }) => again));
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(
      () =>
        setPlaces((before) => new Map([...before].map(([start, entry]) => [start, entry.again <= Date.now() ? { ...entry, again: -1 } : entry]))),
      Math.max(0, next - Date.now()) + 50,
    );
    return () => clearTimeout(timer);
  }, [next]);
  const placeOf = useMemo(() => {
    const repositories = [...new Set([...places.values()].flatMap(({ home, git }) => (git && home !== null ? [home] : [])))];
    return (start: string): Place | undefined => {
      const known = places.get(start);
      if (known && known.again >= 0) return known;
      const home = repositories.find((folder) => start === folder || below(folder, start) !== null);
      return home === undefined ? undefined : { home, git: true };
    };
  }, [places]);
  return { placeOf, onPlace };
}

interface Seen {
  readonly repository: boolean;
  readonly changed: ReadonlyArray<FileAct>;
}

/** Keeps an eye on one checkout. What was changed before the first look is old, and only later changes count as new. */
function Watch({
  environmentId,
  root,
  folder,
  step,
  onSeen,
}: {
  readonly environmentId: string;
  readonly root: string;
  readonly folder: string;
  readonly step: number;
  readonly onSeen: (folder: string, seen: Seen | null) => void;
}) {
  const found = useChangedFiles(environmentId, folder, step);
  const before = useRef<ReadonlyMap<string, FileAct>>(new Map());
  const [born] = useState(() => Date.now());
  useEffect(() => {
    if (found === null) return;
    // T3 can answer with an older look first, so what comes right after opening is old as well.
    const at = Date.now() - born < FIRST_LOOKS ? 0 : Date.now();
    const next = new Map<string, FileAct>();
    for (const { path: name, added, removed } of found.files) {
      if (next.size >= MOST_CHANGED) break;
      const own = ownChange(folder, found.folder, name);
      const place = own === null ? null : placeIn(root, `${folder}/${own}`);
      if (!place) continue;
      const isNew = name.endsWith("/");
      const path = isNew ? `${place}/` : place;
      const label = isNew ? "new files" : added + removed === 0 ? "a change" : `+${added} −${removed}`;
      const last = before.current.get(path);
      next.set(path, last?.label === label ? last : { key: `git ${path} ${label}:0`, run: "", at, act: "changed", path, label, guessed: false });
    }
    before.current = next;
    onSeen(folder, { repository: found.repository, changed: [...next.values()] });
  }, [found, root, folder, born, onSeen]);
  useEffect(() => () => onSeen(folder, null), [folder, onSeen]);
  return null;
}

const startOf = (root: string, { path }: FileAct) => (isAbsolute(path) ? parentOf(path) : parentOf(`${root}/${path}`));

/**
 * The folders a thread works in, and the files Git sees changed there.
 * `watchers` has to be drawn somewhere, although it shows nothing.
 */
export function useWorkplaces(environmentId: string, root: string, steps: ReadonlyArray<FileAct>, step: number) {
  const { placeOf, onPlace } = usePlaces();
  const [seen, setSeen] = useState<ReadonlyMap<string, Seen>>(new Map());
  const onSeen = useCallback(
    (folder: string, next: Seen | null) =>
      setSeen((before) => {
        const after = new Map(before);
        if (next === null) after.delete(folder);
        else after.set(folder, next);
        return after;
      }),
    [],
  );
  const outside = useMemo(() => foldersOutside(steps), [steps]);
  // A project folder that is no repository may hold several of them.
  const plain = seen.get(root)?.repository === false;
  const inside = useMemo(
    () => (plain ? foldersInside(steps).map((folder) => (folder === "" ? root : `${root}/${folder}`)) : []),
    [plain, steps, root],
  );
  const { watched, recent } = useMemo(() => {
    const starts = new Set([...inside, ...outside]);
    const homes = new Set<string>();
    const near = new Set<string>();
    steps.toReversed().forEach((entry, index) => {
      const start = startOf(root, entry);
      if (!starts.has(start) || (homes.size >= MOST_WATCHED && index >= LATELY)) return;
      const place = placeOf(start);
      if (!place?.git || place.home === null || place.home === root) return;
      if (homes.size < MOST_WATCHED) homes.add(place.home);
      if (index < LATELY) near.add(place.home);
    });
    return { watched: [...homes], recent: near };
  }, [inside, outside, steps, root, placeOf]);
  const changed = useMemo(() => [...seen.values()].flatMap((entry) => entry.changed), [seen]);
  const searched = [...inside.map((start) => ({ start, top: root })), ...outside.map((start) => ({ start, top: null }))]
    .slice(-MOST_SEARCHED)
    .filter(({ start }) => placeOf(start) === undefined)
    .slice(-AT_ONCE);
  const watchers =
    root === "" ? null : (
      <>
        {searched.map(({ start, top }) => (
          <Boundary key={start} name="activity folders">
            <Home environmentId={environmentId} start={start} at={start} top={top} onPlace={onPlace} />
          </Boundary>
        ))}
        {[root, ...watched].map((folder) => (
          <Boundary key={`git ${folder}`} name="activity changes">
            <Watch
              environmentId={environmentId}
              root={root}
              folder={folder}
              step={folder === root || recent.has(folder) ? step : 0}
              onSeen={onSeen}
            />
          </Boundary>
        ))}
      </>
    );
  return { outside, placeOf, changed, watchers };
}
