// The Files view: the project, and every other folder where the agent changed something.
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from "react";

import { below, foldersOutside, isAbsolute, nameOf, parentOf, shortFolder } from "../../core/activity";
import { useFile, useFolder } from "../../host/files";
import { Boundary } from "../../kernel/slot";
import { LiveTree } from "./Tree";

type Props = ComponentProps<typeof LiveTree>;

const MOST_FOLDERS = 6;
/** How many searches for a repository run at a time, and among how many of the latest folders. */
const AT_ONCE = 4;
const MOST_SEARCHED = 24;
/** A folder T3 cannot list is tried again later, and each time a little less soon. */
const RETRY = 60_000;

/** What a search found. Without a home, the folder is gone or its machine did not answer. */
interface Place {
  readonly home: string | null;
  readonly git: boolean;
}
const depth = (path: string) => path.split("/").filter(Boolean).length;
/** Above this lie a person's whole home and the disk, which are nobody's project. */
const SHALLOWEST = 3;

type OnPlace = (start: string, place: Place) => void;
interface Search {
  readonly environmentId: string;
  readonly start: string;
  readonly onPlace: OnPlace;
}

/** Walks up from a folder to the repository around it. */
function Home({ environmentId, start, at, onPlace }: Search & { readonly at: string }) {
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
  return depth(up) < SHALLOWEST ? (
    <Plain environmentId={environmentId} start={start} onPlace={onPlace} />
  ) : (
    <Home key={up} environmentId={environmentId} start={start} at={up} onPlace={onPlace} />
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

/** What happened under one folder, or in the project when it is null. A folder in \`inner\` has a section of its own. */
function useShare({ acts, touched, live }: Pick<Props, "acts" | "touched" | "live">, folder: string | null, inner: string) {
  const place = useMemo(() => {
    const others = inner === "" ? [] : inner.split("\n");
    return (path: string) =>
      folder === null
        ? isAbsolute(path)
          ? null
          : path
        : others.some((other) => below(other, path) !== null)
          ? null
          : below(folder, path);
  }, [folder, inner]);
  const ownActs = useMemo(
    () =>
      acts.flatMap((act) => {
        const path = place(act.path);
        return path === null ? [] : [{ ...act, path }];
      }),
    [acts, place],
  );
  const ownTouched = useMemo(
    () =>
      touched.flatMap(({ last, times }) => {
        const path = place(last.path);
        return path === null ? [] : [{ last: { ...last, path }, times }];
      }),
    [touched, place],
  );
  const ownLive = useMemo(
    () => ({
      ...live,
      lit: new Map(
        [...live.lit].flatMap(([full, until]) => {
          const path = place(full);
          return path === null ? [] : [[path, until] as const];
        }),
      ),
      latest: live.latest === null ? null : place(live.latest),
    }),
    [live, place],
  );
  return { acts: ownActs, touched: ownTouched, live: ownLive };
}

function Section({
  folder,
  inner = "",
  titled,
  ...props
}: Props & { readonly folder: string | null; readonly inner?: string; readonly titled: boolean }) {
  const share = useShare(props, folder, inner);
  const root = folder ?? props.root;
  const { onFile } = props;
  return (
    <section className="fy-act-folder">
      {titled ? (
        <h3 title={root}>
          {nameOf(root)}
          <span>{shortFolder(parentOf(root))}</span>
        </h3>
      ) : null}
      <LiveTree
        {...props}
        {...share}
        thread={folder === null ? props.thread : `${props.thread}\n${folder}`}
        root={root}
        onFile={folder === null ? onFile : (path) => onFile(`${folder}/${path}`)}
      />
    </section>
  );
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
  return { places, onPlace };
}

export function Folders(props: Props) {
  const { acts, environmentId } = props;
  const { places, onPlace } = usePlaces();
  const starts = useMemo(() => foldersOutside(acts), [acts]);
  const repositories = [...new Set([...places.values()].flatMap(({ home, git }) => (git && home !== null ? [home] : [])))];
  const placeOf = (start: string): Place | undefined => {
    const known = places.get(start);
    if (known && known.again >= 0) return known;
    const home = repositories.find((folder) => start === folder || below(folder, start) !== null);
    return home === undefined ? undefined : { home, git: true };
  };
  const found = new Map(
    starts.flatMap((start) => {
      const place = placeOf(start);
      // A loose file in the home folder is no reason to list all of it. It is under Touched.
      return place?.home && (place.git || depth(place.home) >= SHALLOWEST) ? [[place.home, place.git] as const] : [];
    }),
  );
  // One folder inside another is shown there. Only a repository is never swallowed by a plain folder around it.
  const apart = [...found.keys()].filter(
    (home) => ![...found].some(([other, git]) => below(other, home) !== null && (git || !found.get(home))),
  );
  const lately = new Map(apart.map((home) => [home, acts.findLastIndex(({ path }) => below(home, path) !== null)]));
  const latest = apart.toSorted((a, b) => lately.get(b)! - lately.get(a)!).slice(0, MOST_FOLDERS);
  const shown = apart.filter((home) => latest.includes(home));
  const idle = shown.length > 0 && acts.every(({ act, path }) => act === "git" || isAbsolute(path));
  const project = <Section key="project" {...props} folder={null} titled={shown.length > 0} />;
  return (
    <>
      {starts
        .slice(-MOST_SEARCHED)
        .filter((start) => placeOf(start) === undefined)
        .slice(-AT_ONCE)
        .map((start) => (
          <Boundary key={start} name="activity folders">
            <Home environmentId={environmentId} start={start} at={start} onPlace={onPlace} />
          </Boundary>
        ))}
      {idle ? null : project}
      {shown.map((home) => (
        <Section
          key={home}
          {...props}
          folder={home}
          inner={apart.filter((other) => below(home, other) !== null).join("\n")}
          titled
        />
      ))}
      {idle ? project : null}
      {apart.length > shown.length ? (
        <p className="fy-faint">Files in {apart.length - shown.length} more folders are under Touched.</p>
      ) : null}
    </>
  );
}
