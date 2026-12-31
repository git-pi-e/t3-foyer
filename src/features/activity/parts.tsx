import type { ReactNode } from "react";
import { useState } from "react";

import type { Act, FileAct } from "../../core/activity";
import { Button } from "../../ui/kit";

const ACTS: Record<Act, { readonly label: string; readonly now: string; readonly severity?: string }> = {
  read: { label: "Read", now: "Reading" },
  edit: { label: "Edit", now: "Editing", severity: "warn" },
  create: { label: "Create", now: "Writing", severity: "good" },
  write: { label: "Write", now: "Writing", severity: "good" },
  delete: { label: "Delete", now: "Deleting", severity: "bad" },
  move: { label: "Move", now: "Moving", severity: "ask" },
  git: { label: "Git", now: "Git" },
  visit: { label: "Folder", now: "Running" },
  changed: { label: "Changed", now: "Changing", severity: "warn" },
};

/** What happened, with a question mark when it was only read off a shell command. `now` is for a step that hasn't ended. */
export function ActTag({ act, now = false }: { readonly act: FileAct; readonly now?: boolean }) {
  const { label, now: doing, severity } = ACTS[act.act];
  return (
    <em
      className="fy-tag fy-act"
      data-severity={severity}
      title={
        act.act === "changed"
          ? `Git sees ${act.label} here. No step names this file, so a script changed it, or someone else`
          : act.guessed
            ? "Worked out from a shell command, so it may be wrong"
            : undefined
      }
    >
      {now ? doing : label}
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
