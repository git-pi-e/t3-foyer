// The Files view: the project, and every other folder the agent went to or changed something in.
import { useEffect, useMemo, useRef, type ComponentProps } from "react";

import { below, isAbsolute, nameOf, parentOf, shortFolder, type FileAct } from "../../core/activity";
import { isWide, LATELY, type Place } from "./places";
import { LiveTree } from "./Tree";

type Props = ComponentProps<typeof LiveTree>;

const MOST_FOLDERS = 6;

/** What happened under one folder, or in the project when it is null. A folder in `inner` has a section of its own. */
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
          // Nothing is left of a visit to the section's own folder.
          return path === null || path === "" ? [] : [[path, until] as const];
        }),
      ),
      current: new Map(
        [...live.current].flatMap(([full, act]) => {
          const path = place(full);
          return path === null || path === "" ? [] : [[path, { ...act, path }] as const];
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
  const { onFile, follow, live } = props;
  const title = useRef<HTMLHeadingElement>(null);
  const arrived = follow && folder !== null && live.latest === `${folder}/` ? live.pulse : 0;
  useEffect(() => {
    if (arrived > 0) title.current?.scrollIntoView({ block: "nearest" });
  }, [arrived]);
  return (
    <section className="fy-act-folder">
      {titled ? (
        <h3 ref={title} title={root} data-lit={folder !== null && live.lit.has(`${folder}/`) ? "" : undefined}
          data-now={folder !== null && live.current.has(`${folder}/`) ? "" : undefined}
        >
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

export function Folders({
  steps,
  outside,
  placeOf,
  ...props
}: Props & {
  readonly steps: ReadonlyArray<FileAct>;
  readonly outside: ReadonlyArray<string>;
  readonly placeOf: (start: string) => Place | undefined;
}) {
  const found = new Map(
    outside.flatMap((start) => {
      const place = placeOf(start);
      // A loose file in the home folder is no reason to list all of it. It is under Touched.
      return place?.home && (place.git || !isWide(place.home)) ? [[place.home, place.git] as const] : [];
    }),
  );
  // One folder inside another is shown there. Only a repository is never swallowed by a plain folder around it.
  const apart = [...found.keys()].filter(
    (home) => ![...found].some(([other, git]) => below(other, home) !== null && (git || !found.get(home))),
  );
  const lately = new Map(apart.map((home) => [home, steps.findLastIndex(({ path }) => below(home, path) !== null)]));
  const latest = apart.toSorted((a, b) => lately.get(b)! - lately.get(a)!).slice(0, MOST_FOLDERS);
  const shown = apart.filter((home) => latest.includes(home));
  // The project comes first, until the agent has been elsewhere for a while.
  const idle = shown.length > 0 && steps.filter(({ act }) => act !== "git").slice(-LATELY).every(({ path }) => isAbsolute(path));
  const project = <Section key="project" {...props} folder={null} titled={shown.length > 0} />;
  return (
    <>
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
