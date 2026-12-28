// A note that goes along with the answer picked in an agent's question.
// T3 takes either an option or typed text, so the two are sent together as typed text.
import { useEffect, useState, useSyncExternalStore } from "react";

import { readConfig, useConfig } from "../../core/config";
import type { ComposerProps, QuestionProps } from "../../slots/props";
import { Button } from "../../ui/kit";

type Props = Record<string, unknown>;
type Ref = { readonly environmentId: string; readonly threadId: string };

const threadOf = ({ environmentId, threadId }: Ref) => `${environmentId}:${threadId}`;

// Only the composer has the call that types an answer, and only the question card knows the options.
const typeAnswer = new Map<string, ComposerProps["onChangeActivePendingUserInputCustomAnswer"]>();
const cards = new Map<string, QuestionProps>();
const notes = new Map<string, string>();
const listeners = new Set<() => void>();

function setNote(key: string, text: string) {
  if (text === "") notes.delete(key);
  else notes.set(key, text);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// T3 keeps one onSend for every thread it shows, so the thread belongs to what is remembered.
const sends = new WeakMap<object, { readonly thread: string; readonly send: ComposerProps["onSend"] }>();

/** Makes T3's own send button and Enter take the note of the open question along. */
export function patchAnswering(slotProps: Props): Props {
  const props = slotProps as unknown as ComposerProps;
  const thread = threadOf(props.routeThreadRef);
  typeAnswer.set(thread, props.onChangeActivePendingUserInputCustomAnswer);
  if (props.pendingUserInputs.length === 0) {
    cards.delete(thread);
    return slotProps;
  }
  let entry = sends.get(props.onSend);
  if (entry?.thread !== thread) {
    entry = {
      thread,
      send: (...args) => {
        const card = cards.get(thread);
        if (card) typeWith(card, pickedIn(card));
        return props.onSend(...args);
      },
    };
    sends.set(props.onSend, entry);
  }
  return { ...slotProps, onSend: entry.send };
}

function active({ pendingUserInputs, questionIndex }: QuestionProps) {
  const request = pendingUserInputs[0];
  const question = request?.questions[Math.min(questionIndex, request.questions.length - 1)];
  return request && question ? { question, key: `${request.requestId}:${question.id}` } : null;
}

const valueOf = ({ label, value }: { readonly label: string; readonly value?: string | undefined }) => value ?? label;

function pickedIn(props: QuestionProps): ReadonlyArray<string> {
  const question = active(props)?.question;
  const values = question ? props.answers[question.id]?.selectedOptionValues : undefined;
  return question?.options.filter((option) => values?.includes(valueOf(option))).map(({ label }) => label) ?? [];
}

/** T3 counts ticks and no text for these, so an answer in words would never be sent. */
const takesNote = ({ options, allowCustomAnswer, multiSelect, required, minSelections }: NonNullable<ReturnType<typeof active>>["question"]) =>
  options.length > 0 && allowCustomAnswer !== false && !(multiSelect && required && minSelections !== undefined);

/** Writes the picked labels, or what was typed instead, and the note as the answer. Returns false when there is no note, or no way to do so. */
function typeWith(props: QuestionProps, labels: ReadonlyArray<string>): boolean {
  const current = active(props);
  const type = typeAnswer.get(threadOf(props.threadRef));
  const note = current ? notes.get(current.key)?.trim() : "";
  if (!current || !type || !note || !takesNote(current.question)) return false;
  const answer = labels.join(", ") || props.answers[current.question.id]?.customAnswer?.trim();
  const text = answer ? `${answer}\n\n${note}` : note;
  type(current.question.id, text, text.length, text.length, false);
  setNote(current.key, "");
  return true;
}

function answerWith(props: QuestionProps, labels: ReadonlyArray<string>) {
  // T3 reads the answer from its own state, which has it after the next render.
  if (typeWith(props, labels)) setTimeout(props.onAdvance, 60);
}

const wrapped = new WeakMap<object, { readonly props: { current: QuestionProps }; readonly toggle: QuestionProps["onToggleOption"] }>();

/** Makes a click on an option take the note along. */
export function patchQuestions(slotProps: Props): Props {
  if (!readConfig().features.answerNotes) return slotProps;
  const props = slotProps as unknown as QuestionProps;
  cards.set(threadOf(props.threadRef), props);
  let entry = wrapped.get(props.onToggleOption);
  if (!entry) {
    const latest = { current: props };
    entry = {
      props: latest,
      toggle: (questionId, picked) => {
        const now = latest.current;
        const current = active(now);
        const option = current?.question.options.find((choice) => valueOf(choice) === picked);
        // T3 takes the pick first, because that is when it puts text typed before in a safe place.
        const taken = now.onToggleOption(questionId, picked);
        // With several answers to pick, the button beside the note sends them.
        const noted = current?.question.id === questionId && !current.question.multiSelect && notes.get(current.key)?.trim();
        if (!taken || !option || !noted || !takesNote(current.question)) return taken;
        answerWith(now, [option.label]);
        return false;
      },
    };
    wrapped.set(props.onToggleOption, entry);
  }
  entry.props.current = props;
  return { ...slotProps, onToggleOption: entry.toggle };
}

export function QuestionNote({ slotProps }: { readonly slotProps: Props }) {
  const { features } = useConfig();
  const props = slotProps as unknown as QuestionProps;
  const current = active(props);
  const note = useSyncExternalStore(subscribe, () => (current ? (notes.get(current.key) ?? "") : ""));
  const [open, setOpen] = useState(false);
  const thread = threadOf(props.threadRef);
  const request = props.pendingUserInputs[0]?.requestId;
  useEffect(
    () => () => {
      // A card that is gone must not add its note to the next message. A newer one may be in its place already.
      if (cards.get(thread)?.pendingUserInputs[0]?.requestId === request) cards.delete(thread);
    },
    [thread, request],
  );
  if (!features.answerNotes || !current || !takesNote(current.question) || props.disabled) return null;
  const { question, key } = current;
  const picked = pickedIn(props);
  return (
    <div className="fy-note" data-open={open || note !== "" ? "" : undefined}>
      {open || note !== "" ? (
        <>
          <input
            autoFocus
            aria-label="Note to send with your answer"
            placeholder={question.multiSelect ? "Add a note to your answers" : "Add a note, then pick an answer"}
            maxLength={2_000}
            value={note}
            onChange={(event) => setNote(key, event.currentTarget.value)}
            onKeyDown={(event) => {
              // The digits pick answers everywhere else on the card.
              event.stopPropagation();
              // Enter and Escape also end the choice of a word in Japanese, Chinese and others.
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Escape") {
                event.preventDefault();
                setNote(key, "");
                setOpen(false);
              }
              if (event.key === "Enter") {
                // T3 would send the form this field stands in.
                event.preventDefault();
                if (question.multiSelect) answerWith(props, picked);
              }
            }}
          />
          {question.multiSelect ? (
            <Button
              look="solid"
              disabled={note.trim() === ""}
              onClick={() => answerWith(props, picked)}
            >
              Answer with note
            </Button>
          ) : null}
        </>
      ) : (
        <Button look="quiet" icon="note" onClick={() => setOpen(true)}>
          Add a note
        </Button>
      )}
    </div>
  );
}
