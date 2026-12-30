// Keep or undo each change that agents made to the Markdown file on screen, one at a time.
// The changes come from the edits T3 recorded, so this works in folders without Git as well.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useConfig } from "../../core/config";
import { changesIn, flip, gist, hasWords, linesToday, stateOf, type Change } from "../../core/edits";
import { when } from "../../core/format";
import { useSettled } from "../../host/activity";
import { useEditDiff, useEdits, useReplaceText } from "../../host/edits";
import { useSubagents } from "../../host/family";
import type { FoyerEdit, FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import type { DocumentProps } from "../../slots/props";
import { Button, IconButton, toast, useNow } from "../../ui/kit";
import { PATIENCE, SETTLE, useOneLook } from "./one-look";

const KEY = "foyer:kept:v1";
const MOST_EDITS = 24;
const MOST_AGENTS = 24;

function load(): ReadonlySet<string> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return new Set(Array.isArray(saved) ? saved.filter((key) => typeof key === "string") : []);
  } catch {
    return new Set();
  }
}

let kept = load();
const listeners = new Set<() => void>();
function keep(keys: ReadonlyArray<string>) {
  kept = new Set([...kept, ...keys].slice(-2_000));
  for (const listener of listeners) listener();
  try {
    window.localStorage.setItem(KEY, JSON.stringify([...kept]));
  } catch {
    // Without storage, kept changes come back after a reload.
  }
}
const useKept = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => kept,
  );

function EditProbe({
  agent,
  onEdits,
  onRead,
}: {
  readonly agent: FoyerThreadRef;
  readonly onEdits: (id: string, edits: ReadonlyArray<FoyerEdit>) => void;
  /** For an agent that has ended: called once all of it is seen, so that the connection can go. */
  readonly onRead: ((id: string) => void) | null;
}) {
  const edits = useEdits(agent);
  useEffect(() => onEdits(agent.id, edits), [agent.id, edits, onEdits]);
  const settled = useSettled(agent);
  useEffect(() => {
    if (onRead === null) return;
    const timer = setTimeout(() => onRead(agent.id), settled ? SETTLE : PATIENCE);
    return () => clearTimeout(timer);
  }, [onRead, settled, agent.id]);
  return null;
}

function DiffProbe({
  environmentId,
  edit,
  isFile,
  onChanges,
}: {
  readonly environmentId: string;
  readonly edit: FoyerEdit;
  readonly isFile: (path: string) => boolean;
  readonly onChanges: (id: string, changes: ReadonlyArray<Change>) => void;
}) {
  const diff = useEditDiff(environmentId, edit);
  useEffect(() => {
    if (diff !== null) onChanges(edit.id, changesIn(diff, edit.id, isFile));
  }, [diff, edit.id, isFile, onChanges]);
  return null;
}

const plain = (path: string) => path.replace(/^\/private(?=\/)/, "").replace(/^\.\//, "");

const PROBLEMS = {
  changed: "The file changed in the meantime, so nothing was changed. Look at it again first.",
  busy: "T3 is still saving what was typed in this file. Try again in a moment.",
  refused: "T3 could not save this file, so nothing was changed.",
  unknown: "T3 did not answer, so look at the file before trying again.",
};

export function DocumentChanges({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const { features } = useConfig();
  const props = slotProps as unknown as DocumentProps;
  // T3 does not save files outside the project folder, or on a connection that may only read.
  if (!features.documentChanges || props.loading || props.cwd === "" || props.onTaskListChange === undefined) return null;
  return <Changes key={`${props.cwd}\n${props.relativePath}\n${props.threadRef.threadId}`} {...props} />;
}

function Changes({ text, cwd, relativePath, threadRef }: DocumentProps) {
  const thread = { environmentId: threadRef.environmentId, id: threadRef.threadId };
  const subagents = useSubagents(thread);
  const [byAgent, setByAgent] = useState<ReadonlyMap<string, ReadonlyArray<FoyerEdit>>>(new Map());
  const [byEdit, setByEdit] = useState<ReadonlyMap<string, ReadonlyArray<Change>>>(new Map());
  // Undone from here, so it can be put back until the file is closed. The whole text on both sides makes that exact.
  const [undone, setUndone] = useState<ReadonlyMap<string, { readonly made: string; readonly undone: string }>>(new Map());
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const { watched, onRead } = useOneLook(subagents.slice(0, MOST_AGENTS));
  const done = useKept();
  const now = useNow();
  const replace = useReplaceText();
  const bar = useRef<HTMLElement>(null);

  const full = plain(`${cwd.replace(/\/+$/, "")}/${relativePath}`);
  const isFile = useCallback(
    (path: string) => plain(path) === full || plain(path) === plain(relativePath),
    [full, relativePath],
  );
  const onEdits = useCallback(
    (id: string, edits: ReadonlyArray<FoyerEdit>) => {
      const here = edits.filter(({ paths }) => paths.some(isFile));
      setByAgent((before) => {
        const known = before.get(id) ?? [];
        const ids = new Set(known.map((edit) => edit.id));
        const fresh = here.filter((edit) => !ids.has(edit.id));
        return fresh.length === 0 ? before : new Map(before).set(id, [...known, ...fresh]);
      });
    },
    [isFile],
  );
  const onChanges = useCallback(
    (id: string, changes: ReadonlyArray<Change>) => setByEdit((before) => new Map(before).set(id, changes)),
    [],
  );
  const edits = useMemo(
    // Newest first. T3 lists them oldest first, and two can end in the same moment.
    () => [...byAgent.values()].flat().sort((a, b) => a.at - b.at).toReversed().slice(0, MOST_EDITS),
    [byAgent],
  );
  const today = useMemo(
    () => linesToday(edits.toReversed().map(({ id }) => byEdit.get(id) ?? []), new Set(undone.keys())),
    [edits, byEdit, undone],
  );
  const open = useMemo(
    () =>
      edits.flatMap(({ id, at }) =>
        (byEdit.get(id) ?? []).flatMap((change) => {
          if (done.has(change.key) || !hasWords(change)) return [];
          const state = undone.get(change.key)?.undone === text ? "undone" : stateOf(text, change, today.get(change.key));
          // One that was undone elsewhere, or changed again since, is no longer the agent's to answer for.
          return state === "made" || (state === "undone" && undone.has(change.key)) ? [{ change, state, at }] : [];
        }),
      ),
    [edits, byEdit, done, undone, text, today],
  );
  const current = open[Math.min(index, open.length - 1)];
  useHighlight(bar, current?.state === "made" ? current.change : null, text);

  const turn = async (change: Change, to: "made" | "undone") => {
    const known = undone.get(change.key);
    const next = to === "made" && known?.undone === text ? known.made : flip(text, change, to, today.get(change.key));
    if (next === null) {
      toast("The text around this change is different now, so nothing was changed.");
      return;
    }
    setBusy(true);
    const saved = await replace(threadRef.environmentId, cwd, relativePath, text, next).catch(() => "refused" as const);
    setBusy(false);
    // Without an answer the save may still have worked. The pair below only counts once the file says so.
    if (saved !== "saved") toast(PROBLEMS[saved]);
    if (saved !== "saved" && saved !== "unknown") return;
    setUndone((before) => {
      const after = new Map(before);
      if (to === "undone") after.set(change.key, { made: text, undone: next });
      // Without an answer it may still be undone, and then it has to stay on the list.
      else if (saved === "unknown") return before;
      else after.delete(change.key);
      return after;
    });
  };
  const count = open.length;
  const step = (by: number) => setIndex((Math.min(index, count - 1) + by + count) % count);
  return (
    <>
      <EditProbe agent={thread} onEdits={onEdits} onRead={null} />
      {watched.map((agent) => (
        <Boundary key={agent.id} name="document changes: agent">
          <EditProbe agent={agent} onEdits={onEdits} onRead={agent.endedAt === null ? null : onRead} />
        </Boundary>
      ))}
      {edits.map((edit) => (
        <DiffProbe key={edit.id} environmentId={threadRef.environmentId} edit={edit} isFile={isFile} onChanges={onChanges} />
      ))}
      {current ? (
        <section ref={bar} className="fy-changes" aria-label="Changes by agents">
          <header>
            <strong>{gist(current.change).replace(/\*\*|`/g, "")}</strong>
            <span>{current.at > 0 ? when(current.at, now) : ""}</span>
            {count > 1 ? (
              <>
                <IconButton label="Previous change" icon="up" onClick={() => step(-1)} />
                <span className="fy-changes-count">
                  {Math.min(index, count - 1) + 1} of {count}
                </span>
                <IconButton label="Next change" icon="down" onClick={() => step(1)} />
              </>
            ) : null}
          </header>
          <div className="fy-changes-text">
            {current.change.before.length > 0 ? <del>{current.change.before.join("\n")}</del> : null}
            {current.change.after.length > 0 ? <ins>{current.change.after.join("\n")}</ins> : null}
          </div>
          <footer>
            {current.state === "made" ? (
              <>
                <Button disabled={busy} onClick={() => void turn(current.change, "undone")}>
                  Undo
                </Button>
                <Button look="solid" icon="check" disabled={busy} onClick={() => keep([current.change.key])}>
                  Keep
                </Button>
                {count > 1 ? (
                  <Button look="quiet" disabled={busy} onClick={() => keep(open.filter(({ state }) => state === "made").map(({ change }) => change.key))}>
                    Keep all
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                <span className="fy-good">Undone</span>
                <Button disabled={busy} onClick={() => void turn(current.change, "made")}>
                  Put it back
                </Button>
                <Button look="quiet" onClick={() => keep([current.change.key])}>
                  Done
                </Button>
              </>
            )}
          </footer>
        </section>
      ) : null}
    </>
  );
}

const words = (line: string) =>
  line
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:>\s*)*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,6}\s+)?/, "")
    .replace(/[*_`~|\\]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const PAINT = "foyer-change";
const BLOCKS = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote";

/** Marks the new text in the document itself. The browser paints it, and T3's own elements stay as they are. */
function useHighlight(bar: React.RefObject<HTMLElement | null>, change: Change | null, text: string) {
  const key = change?.key;
  useEffect(() => {
    const page = bar.current?.nextElementSibling;
    if (!change || !page || !("highlights" in CSS)) return;
    const wanted = change.after.map(words).filter((line) => line.length > 2);
    if (wanted.length === 0) return;
    // T3 draws only the part of a long file that is near the screen and swaps blocks while it scrolls.
    // So each block is judged once, when it arrives, and the marks of the others stay.
    const marked = new Map<Element, Range>();
    const judge = (block: Element) => {
      const shown = words(block.textContent ?? "");
      // The innermost block only, or a quote would paint its paragraph twice.
      const isIt =
        shown !== "" &&
        !block.querySelector("p, li") &&
        wanted.some((line) => shown === line || shown.includes(line) || (shown.length > 12 && line.includes(shown)));
      if (!isIt) return void marked.delete(block);
      const range = document.createRange();
      range.selectNodeContents(block);
      marked.set(block, range);
    };
    const paint = () => CSS.highlights.set(PAINT, new Highlight(...marked.values()));
    for (const block of page.querySelectorAll(BLOCKS)) judge(block);
    paint();

    // The first part inside the page that scrolls. Going through them one by one stops at it, without a list of all the others.
    const walker = document.createTreeWalker(page, NodeFilter.SHOW_ELEMENT);
    let scroller: HTMLElement | null = null;
    for (let node = walker.nextNode(); node && !scroller; node = walker.nextNode()) {
      const element = node as HTMLElement;
      if (element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY)) scroller = element;
    }
    const show = () => {
      const first = marked.values().next().value;
      if (!first || !scroller) return;
      const [at, view] = [first.getBoundingClientRect(), scroller.getBoundingClientRect()];
      if (at.top < view.top || at.bottom > view.bottom) scroller.scrollBy({ top: at.top - view.top - view.height / 3 });
    };
    let isShown = marked.size > 0;
    if (!isShown && scroller) {
      // T3 draws only what is near the screen, so this goes to about the right place first.
      const lines = text.split(/\r?\n/);
      const line = Math.max(0, lines.indexOf(change.after.find((entry) => entry.trim() !== "") ?? ""));
      scroller.scrollTop = (line / Math.max(1, lines.length)) * scroller.scrollHeight - scroller.clientHeight / 3;
    }
    show();
    let frame = 0;
    const arrived = new Set<Element>();
    const observer = new MutationObserver((records) => {
      for (const { target, addedNodes } of records) {
        // New words inside a block change that block, and a new block brings itself and what is in it.
        const around = (target instanceof Element ? target : target.parentElement)?.closest(BLOCKS);
        if (around) arrived.add(around);
        for (const node of addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(BLOCKS)) arrived.add(node);
          for (const block of node.querySelectorAll(BLOCKS)) arrived.add(block);
        }
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        for (const block of marked.keys()) if (!block.isConnected) marked.delete(block);
        for (const block of arrived) if (block.isConnected && page.contains(block)) judge(block);
        arrived.clear();
        paint();
        if (!isShown && marked.size > 0) {
          isShown = true;
          show();
        }
      });
    });
    observer.observe(page, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      CSS.highlights.delete(PAINT);
    };
    // The change keeps its key for good, so the object itself says nothing new.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, text]);
}
