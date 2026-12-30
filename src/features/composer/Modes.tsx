import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { readConfig, useConfig } from "../../core/config";
import { swarmPrompt } from "../../core/model";
import { isRepository } from "../../host/repository";
import { reportFault } from "../../kernel/slot";
import type { ComposerBarProps, ComposerProps } from "../../slots/props";
import { Segmented, toast } from "../../ui/kit";

type Mode = "one" | "compare" | "swarm";
type Props = Record<string, unknown>;

// Composers set to swarm. A mode lasts for one message, so it is never stored.
let swarming: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

function setSwarm(key: string, on: boolean) {
  const next = new Set(swarming);
  if (on) next.add(key);
  else next.delete(key);
  swarming = next;
  for (const listener of listeners) listener();
}

const useSwarm = (key: string) =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => swarming.has(key),
  );

const keyOf = ({ routeThreadRef }: Pick<ComposerBarProps, "routeThreadRef">) =>
  `${routeThreadRef.environmentId}:${routeThreadRef.threadId}`;

/** One agent, several models side by side, or one agent that leads a team. */
export function ComposerModes({ slotProps }: { readonly slotProps: Props }) {
  const { features } = useConfig();
  const props = slotProps as unknown as ComposerBarProps;
  const key = keyOf(props);
  const swarm = useSwarm(key);
  const root = useRef<HTMLSpanElement>(null);
  const narrow = useNarrowComposer(root);
  // T3 owns comparing, so this only turns its own multi-model selection on and off.
  const selectModels = props.onMultipleModelSelectionsChange as (
    next: ReadonlyArray<unknown> | null,
  ) => void;
  const picked = props.multipleModelSelections?.length ?? 0;
  // From the click on Compare until the list of models closes.
  const [choosing, setChoosing] = useState(false);
  const comparing = choosing || picked > 0;
  const listOpen = useSyncExternalStore(props.modelPickerOpen.subscribe, props.modelPickerOpen.getState);
  useAddingClicks(features.composerModes && comparing && listOpen);
  const wasOpen = useRef(false);
  useEffect(() => {
    const closed = wasOpen.current && !listOpen;
    wasOpen.current = listOpen;
    if (!closed || !choosing) return;
    setChoosing(false);
    if (picked > 1) return;
    selectModels(null);
    toast("Compare needs at least two models, so this stays with one.");
  });
  if (!features.composerModes) return null;
  const mode: Mode = comparing ? "compare" : swarm ? "swarm" : "one";
  const compareBlocked =
    props.routeKind !== "draft"
      ? "Compare starts new threads, so it works from a new thread."
      : !props.multipleModelsEnabled
        ? "This machine’s T3 Code cannot start several models at once."
        : null;
  const change = (next: Mode) => {
    // A second click on Compare opens the list again.
    if (next === mode && next !== "compare") return;
    if (next === "compare") {
      if (lacksGit(props.routeThreadRef.environmentId, props.workspaceCwd)) {
        toast("Compare needs a Git project, because each model works in a worktree of its own. Pick a project first.");
        return;
      }
      if (picked === 0) {
        selectModels([props.selectedModelSelection]);
        toast("Click every model you want to compare. Click one again to leave it out.");
      }
      setChoosing(true);
      props.modelPickerOpen.setState(true);
    } else if (comparing) {
      setChoosing(false);
      selectModels(null);
    }
    setSwarm(key, next === "swarm");
  };
  const options: ReadonlyArray<{ value: Mode; label: string; disabled?: string }> = [
    { value: "one", label: "One" },
    {
      value: "compare",
      label: picked > 1 ? `Compare ${picked}` : "Compare",
      ...(compareBlocked ? { disabled: compareBlocked } : {}),
    },
    { value: "swarm", label: "Swarm" },
  ];
  return (
    <span ref={root} className="fy-modes-slot">
      {narrow ? (
        <select
          aria-label="How to run this"
          className="fy-modes"
          value={mode}
          onChange={(event) => change(event.currentTarget.value as Mode)}
        >
          {options.map(({ value, label, disabled }) => (
            <option key={value} value={value} disabled={disabled !== undefined}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <Segmented<Mode>
          label="How to run this"
          className="fy-modes"
          value={mode}
          onChange={change}
          options={options}
        />
      )}
    </span>
  );
}

/** A failure here must not take Compare down, because T3 checks again when the message is sent. */
function lacksGit(environmentId: string, folder: string | null): boolean {
  try {
    return isRepository(environmentId, folder) === false;
  } catch (error) {
    reportFault("compare", error);
    return false;
  }
}

const MODEL ='[data-model-picker-content] [role="option"]';

/**
 * T3 adds a model to the others only on a click with Shift, and swaps them all for it on a plain one.
 * While comparing, every click means "this one too", so T3 gets to see each of them with Shift.
 */
function useAddingClicks(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const addShift = (event: MouseEvent | KeyboardEvent) => {
      const choice = event instanceof MouseEvent ? event.target instanceof Element && event.target.closest(MODEL) : event.key === "Enter";
      if (choice) Object.defineProperty(event, "shiftKey", { value: true });
    };
    const kinds = ["mousedown", "mouseup", "click", "keydown"] as const;
    for (const kind of kinds) window.addEventListener(kind, addShift, true);
    return () => {
      for (const kind of kinds) window.removeEventListener(kind, addShift, true);
    };
  }, [on]);
}

function useNarrowComposer(root: React.RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const form = root.current?.closest("[data-chat-composer-form]");
    if (!form) return;
    const observer = new ResizeObserver(([entry]) =>
      setNarrow((entry?.contentRect.width ?? 0) < 480),
    );
    observer.observe(form);
    return () => observer.disconnect();
  }, [root]);
  return narrow;
}

type Send = (...args: unknown[]) => void;
const wrapped = new WeakMap<Send, { readonly key: string; readonly send: Send }>();

/** Adds the swarm instructions to the message as it is sent. */
export function patchComposer(slotProps: Props): Props {
  if (!readConfig().features.composerModes) return slotProps;
  const props = slotProps as unknown as ComposerProps;
  const original = props.onSend as unknown as Send;
  const key = keyOf(props);
  const known = wrapped.get(original);
  // The same function comes back for the same composer, so T3's memoized composer stays still.
  if (known?.key === key) return { ...slotProps, onSend: known.send };
  const { promptRef } = props;
  const send: Send = (...args) => {
    if (swarming.has(key) && !answering.has(key)) {
      promptRef.current = swarmPrompt(readConfig(), promptRef.current);
      setSwarm(key, false);
    }
    original(...args);
  };
  wrapped.set(original, { key, send });
  return { ...slotProps, onSend: send };
}

// Composers whose text answers an agent's question. Those go out exactly as typed.
const answering = new Set<string>();

export function trackAnswering(slotProps: Props) {
  const props = slotProps as unknown as ComposerProps;
  const key = keyOf(props);
  if (props.pendingUserInputs.length > 0) answering.add(key);
  else answering.delete(key);
}
