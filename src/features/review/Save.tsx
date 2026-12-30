// The button under a message that saves a decision made there. Question cards are recorded without it.
import { useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { createPortal } from "react-dom";

import { useConfig } from "../../core/config";
import { useWorkspace } from "../../core/data";
import { draftFor, LONGEST_SAVED, movedAlong, type MessageAuthor, type SavedDecision } from "../../core/saved";
import { authorOf, MessageButton, shownText, useMessageThread, useThreadPlace } from "../../host/messageTools";
import type { FoyerThreadRef } from "../../host/types";
import { Boundary } from "../../kernel/slot";
import type { MessageProps, SelectionProps } from "../../slots/props";
import { Button, Empty, Icon, placeBeside, toast } from "../../ui/kit";
import { addSaved, onSaved, removeSaved, savedHas, useSaved } from "./saved-store";

interface Target {
  readonly key: string;
  readonly thread: FoyerThreadRef;
  readonly by: MessageAuthor;
  /** What the box starts with, and whether the person selected it. */
  readonly start: string;
  readonly picked: boolean;
  readonly beside: DOMRect;
}

// One box for the whole window. T3 takes a message off the page when it scrolls away.
// A box inside it would go too, and the rest of the typing would land in the composer.
let target: Target | null = null;
const listeners = new Set<() => void>();

function show(next: Target | null) {
  target = next;
  for (const listener of listeners) listener();
}

const onTarget = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const useTarget = () => useSyncExternalStore(onTarget, () => target);

/** Typed and not saved yet. A click elsewhere closes the box and must not cost the text. */
const drafts = new Map<string, string>();

function SaveForm({ target: { key, thread, by, start, picked }, close }: { readonly target: Target; readonly close: () => void }) {
  const place = useThreadPlace(thread);
  const { projects } = useWorkspace();
  const known = useSaved().find((entry) => entry.key === key);
  const [text, setText] = useState(() => (picked && !known ? start : (drafts.get(key) ?? known?.text ?? start)));
  if (!place) return <Empty>T3 does not know this thread any more, so there is no project to save this in.</Empty>;
  const type = (next: string) => {
    // An empty box is no draft, or it would hide what the next selection brings.
    if (next.trim() === "") drafts.delete(key);
    else drafts.set(key, next);
    setText(next);
  };
  const done = (worked: boolean, said: string) => {
    if (!worked) return;
    drafts.delete(key);
    toast(said);
    close();
  };
  const ready = text.trim() !== "" && text.trim() !== known?.text;
  const save = () => {
    if (!ready) return;
    const project = projects.find((entry) => entry.project.members.some(({ ref }) => ref === place.projectRef))?.project;
    const entry: SavedDecision = {
      key,
      projectRef: place.projectRef,
      project: project?.key,
      projectTitle: project?.title,
      environmentId: thread.environmentId,
      threadId: thread.id,
      thread: place.title,
      text: text.trim(),
      by,
      // An imported entry can come from a clock that is ahead, and this one still has to win.
      at: Math.max(Date.now(), (known?.at ?? 0) + 1),
    };
    done(addSaved([entry]), "Saved. Decisions in the header lists it.");
  };
  return (
    <form
      className="fy-save"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h2>{known ? "Saved decision" : "Save as decision"}</h2>
      <textarea
        autoFocus
        rows={3}
        aria-label="What was decided?"
        placeholder="What was decided?"
        maxLength={LONGEST_SAVED}
        value={text}
        onChange={(event) => type(event.currentTarget.value)}
        onKeyDown={(event) => {
          // Enter also ends the choice of a word in Japanese, Chinese and others.
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          save();
        }}
      />
      {text === "" && !known ? (
        <p className="fy-faint">Select words in the message before you open this, and they show up here.</p>
      ) : text.length >= LONGEST_SAVED ? (
        <p className="fy-faint">Only the first {LONGEST_SAVED.toLocaleString()} characters fit.</p>
      ) : null}
      <div className="fy-actions">
        <Button type="submit" look="solid" disabled={!ready}>
          Save
        </Button>
        {known && picked && text !== start ? (
          <Button look="quiet" onClick={() => type(start)}>
            Use the selected words
          </Button>
        ) : null}
        {known ? (
          <Button look="quiet" onClick={() => done(removeSaved(key), "Removed from the decisions.")}>
            Remove
          </Button>
        ) : null}
      </div>
    </form>
  );
}

/** Keeps saved decisions with their threads when those move to another project. */
function FollowMoves() {
  const { threads, projects } = useWorkspace();
  const saved = useSaved();
  const moved = useMemo(() => movedAlong(saved, threads, projects.map(({ project }) => project)), [saved, threads, projects]);
  const failed = useRef(false);
  useEffect(() => {
    // A device without room would get the same message again and again.
    if (moved.length > 0 && !failed.current) failed.current = !addSaved(moved);
  }, [moved]);
  return null;
}

/** Draws the box. Foyer's root holds it, so it outlives the message it belongs to. */
export function SaveHost() {
  const current = useTarget();
  const hasSaved = useSaved().length > 0;
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    // The browser reports a closing late. By then the box can be open again, for another message.
    const onToggle = () => {
      if (!element.matches(":popover-open")) show(null);
    };
    element.addEventListener("toggle", onToggle);
    return () => element.removeEventListener("toggle", onToggle);
  }, []);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    if (!current) {
      // From the keyboard, the button can take the focus back and be pressed again while the box is open.
      if (element.matches(":popover-open")) element.hidePopover();
      setPlace(null);
      return;
    }
    if (!element.matches(":popover-open")) element.showPopover();
    // T3 puts agents' messages on the left and the others on the right.
    setPlace(placeBeside(current.beside, element.offsetWidth, current.by === "agent" ? "start" : "end"));
    element.querySelector("textarea")?.focus();
  }, [current]);
  const box = (
    <div
      ref={panel}
      popover="auto"
      data-slot="popover-popup"
      className="fy-popover fy-panel"
      // Clear until it has a place. Hiding it outright would block focus inside it.
      style={place ?? { opacity: 0 }}
    >
      {current ? (
        <Boundary key={current.key} name="save as decision" fallback={<Empty>This part stopped working. Customize, Health says why.</Empty>}>
          <SaveForm target={current} close={() => panel.current?.hidePopover()} />
        </Boundary>
      ) : null}
    </div>
  );
  return (
    <>
      {hasSaved ? (
        <Boundary name="saved decisions of moved threads">
          <FollowMoves />
        </Boundary>
      ) : null}
      {createPortal(box, document.body)}
    </>
  );
}

const rowOf = (node: Node | null | undefined) =>
  (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-message-id]") ?? null;

/** The message with the selection, and the words. T3 can draw its buttons in a row of their own, so the id decides and not the row. */
function selected(): { readonly id: string; readonly text: string; readonly node: Node } | null {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  const node = range.startContainer;
  const row = rowOf(node);
  const id = row?.dataset.messageId;
  if (!row || !id) return null;
  if (rowOf(range.endContainer)?.dataset.messageId !== id) {
    // Three clicks on a last paragraph end at the start of whatever comes next, with no word of it.
    const inside = range.cloneRange();
    inside.setEnd(row, row.childNodes.length);
    if (inside.toString().trim() !== range.toString().trim()) return null;
  }
  const text = String(selection).trim().slice(0, LONGEST_SAVED);
  return text === "" ? null : { id, text, node };
}

interface Opener {
  readonly id: string;
  readonly isSaved: () => boolean;
  readonly open: (picked: string, beside: DOMRect) => void;
}

/** The buttons on screen. A message can be there twice, in the thread and in a card on the Fleet canvas. */
const openers = new Map<Element, Opener>();

const chatOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest("[data-assistant-citation-viewport]") ?? null;

function openerFor(found: ReturnType<typeof selected>): Opener | null {
  if (!found) return null;
  for (const [element, opener] of openers) if (opener.id === found.id && chatOf(element) === chatOf(found.node)) return opener;
  return null;
}

/** The message each button on screen belongs to. T3 gives its button only the text, and the row around it names the message. */
const messageOf = new WeakMap<object, string>();

function SaveControl({ thread, text }: { readonly thread: FoyerThreadRef; readonly text: string }) {
  // Stands for this button while it is on screen. A long thread draws one for every message, so each is drawn once.
  const [self] = useState(() => ({}));
  const { environmentId, id: threadId } = thread;
  const keyOf = (message = messageOf.get(self)) => (message === undefined ? null : `${environmentId}:${threadId}:${message}`);
  // Each asks about itself only. Opening the box or saving a decision then draws one button again, and not every message.
  const isOpen = useSyncExternalStore(onTarget, () => target !== null && target.key === keyOf());
  const isSaved = useSyncExternalStore(onSaved, () => savedHas(keyOf() ?? ""));
  const [, redraw] = useReducer((count: number) => count + 1, 0);
  const open = (picked: string, beside: DOMRect) => {
    const message = messageOf.get(self);
    const key = keyOf(message);
    if (message === undefined || key === null) return;
    show({ key, thread, by: authorOf(thread, message), start: picked || draftFor(text), picked: picked !== "", beside });
  };
  const anchor = (element: HTMLSpanElement | null) => {
    if (!element) return;
    // A thread in a window of its own has another document, where this box cannot open.
    const message = element.ownerDocument === document ? rowOf(element)?.dataset.messageId : undefined;
    element.style.display = message === undefined ? "none" : "";
    if (message === undefined) return;
    const earlier = messageOf.get(self);
    messageOf.set(self, message);
    const key = keyOf(message) ?? "";
    openers.set(element, { id: message, isSaved: () => savedHas(key), open });
    // The row is only known now. A saved message is drawn again before the first paint, so it never shows the other icon.
    // T3 can also hand a row on to another message, and then the button has to ask again.
    if (earlier !== message && (earlier !== undefined || savedHas(key) || target?.key === key)) redraw();
    return () => {
      openers.delete(element);
    };
  };
  // Read before the click, because that can take the selection away and closes a box that is open.
  const before = useRef({ picked: "", isOpen: false });
  const prepare = () => {
    const found = selected();
    before.current = { picked: found !== null && found.id === messageOf.get(self) ? found.text : "", isOpen };
  };
  return (
    <span ref={anchor} className="fy-save-anchor">
      <MessageButton
        label={isSaved ? "Saved decision" : "Save as decision"}
        data-saved={isSaved ? "" : undefined}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onPointerDown={prepare}
        onKeyDown={prepare}
        onClick={(event) => {
          const { picked, isOpen: wasOpen } = before.current;
          if (wasOpen) show(null);
          else open(picked, event.currentTarget.getBoundingClientRect());
        }}
      >
        <Icon name={isSaved ? "done" : "decisions"} size={12} />
      </MessageButton>
    </span>
  );
}

function WithThread({ text }: { readonly text: string }) {
  const thread = useMessageThread();
  const shown = shownText(text);
  // A message can be nothing but pictures and files.
  return thread && shown !== "" ? <SaveControl thread={thread} text={shown} /> : null;
}

/** T3's bar for selected words lies over the buttons of the message when its last line is selected, so the bar can save as well. */
export function SaveSelection({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const { dismiss, className } = slotProps as unknown as SelectionProps;
  const isFrame = className !== undefined;
  const mark = useRef<HTMLSpanElement>(null);
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [isSaved, setSaved] = useState(false);
  // T3 keeps the bar while the selection moves on, also to a message without the button.
  useLayoutEffect(() => {
    const beside = mark.current?.previousElementSibling;
    const opener = isFrame ? null : openerFor(selected());
    setBar(beside instanceof HTMLElement && opener ? beside : null);
    setSaved(opener?.isSaved() === true);
  });
  // T3 measured and placed the bar before it had this button.
  useLayoutEffect(() => {
    if (!bar) return;
    bar.style.width = "max-content";
    const end = Math.min(window.innerWidth, chatOf(selected()?.node ?? null)?.getBoundingClientRect().right ?? window.innerWidth) - 8;
    const over = bar.getBoundingClientRect().right - end;
    if (over > 0) bar.style.left = `${Math.max(8, bar.offsetLeft - over)}px`;
    // Above the words it grows upwards, or a second row would lie on them.
    const words = document.getSelection()?.getRangeAt(0).getBoundingClientRect();
    const lowest = words && bar.offsetTop < words.top ? words.top : window.innerHeight - 8;
    bar.style.top = `${bar.offsetTop - Math.max(0, bar.offsetTop + bar.offsetHeight - lowest)}px`;
  });
  const save = () => {
    const found = selected();
    const opener = openerFor(found);
    const beside = bar?.getBoundingClientRect();
    if (!found || !opener || !beside) return;
    document.getSelection()?.removeAllRanges();
    dismiss();
    opener.open(found.text, beside);
  };
  return (
    <>
      <span ref={mark} hidden />
      {bar
        ? createPortal(
            <MessageButton label={isSaved ? "Saved decision" : "Save as decision"} inWords onClick={save}>
              <Icon name={isSaved ? "done" : "decisions"} size={14} />
            </MessageButton>,
            bar,
          )
        : null}
    </>
  );
}

/** Beside T3's copy button, under your messages and under replies. */
export function SaveDecision({ slotProps }: { readonly slotProps: Record<string, unknown> }) {
  const { features } = useConfig();
  const { text, label } = slotProps as unknown as MessageProps;
  // A label means a copy button for something else, such as the link of a prompt.
  if (!features.saveDecisions || !features.headerDecisions || label !== undefined) return null;
  return <WithThread text={text} />;
}
