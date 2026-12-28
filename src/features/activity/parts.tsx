import type { ReactNode } from "react";
import { useState } from "react";

import type { Act, FileAct } from "../../core/activity";
import { Button } from "../../ui/kit";

const ACTS: Record<Act, { readonly label: string; readonly severity?: string }> = {
  read: { label: "Read" },
  edit: { label: "Edit", severity: "warn" },
  create: { label: "Create", severity: "good" },
  write: { label: "Write", severity: "good" },
  delete: { label: "Delete", severity: "bad" },
  move: { label: "Move", severity: "ask" },
  git: { label: "Git" },
};

/** What happened, with a question mark when it was only read off a shell command. */
export function ActTag({ act }: { readonly act: FileAct }) {
  const { label, severity } = ACTS[act.act];
  return (
    <em
      className="fy-tag fy-act"
      data-severity={severity}
      title={act.guessed ? "Worked out from a shell command, so it may be wrong" : undefined}
    >
      {label}
      {act.guessed ? "?" : ""}
    </em>
  );
}

const STEP = 60;

/**
 * A list that starts short, because a long thread can hold thousands of rows.
 * Give it rows made with `memo`, so a new one at the top leaves the others alone.
 */
export function LongList<T>({
  rows,
  children,
}: {
  readonly rows: ReadonlyArray<T>;
  readonly children: (row: T) => ReactNode;
}) {
  const [shown, setShown] = useState(STEP);
  return (
    <>
      <ul className="fy-files">{rows.slice(0, shown).map(children)}</ul>
      {rows.length > shown ? (
        <Button look="quiet" onClick={() => setShown(shown + STEP * 5)}>
          Show more ({(rows.length - shown).toLocaleString()} left)
        </Button>
      ) : null}
    </>
  );
}
