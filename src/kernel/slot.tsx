// The only Foyer code in T3's startup bundle.
// Everything else loads as a separate chunk, so a broken Foyer leaves the stock app running.
import {
  Component,
  memo,
  useSyncExternalStore,
  type ComponentType,
  type ErrorInfo,
  type ReactNode,
} from "react";

export type SlotId =
  | "layout"
  | "sidebarTop"
  | "hero"
  | "header"
  | "composerBar"
  | "composer"
  | "visits"
  | "questions"
  | "document"
  | "message"
  | "selection"
  | "linkMenu"
  | "openLink";

type Props = Record<string, unknown>;

export interface SlotContribution {
  /** Adjusts the original's props. Runs on every render, so it must be cheap and use no hooks. */
  readonly patch?: (props: Props) => Props;
  readonly before?: ComponentType<{ slotProps: Props }>;
  readonly after?: ComponentType<{ slotProps: Props }>;
  /** Rendered after the original's own children. Only the layout slot has room for it. */
  readonly inside?: ComponentType;
  /** Takes the original's place and may render it. The original returns if this one crashes. */
  readonly replace?: ComponentType<{ slotProps: Props; Original: ComponentType<Props> }>;
  /** Takes the place of a function's call and may make it. Only for the slots that are functions. */
  readonly call?: (original: (props: Props) => unknown, props: Props) => unknown;
}

export interface SlotFault {
  readonly slot: string;
  readonly message: string;
  readonly at: number;
}

const EMPTY: SlotContribution = {};
const OFF_KEY = "foyer:off";
const contributions = new Map<SlotId, SlotContribution>();
const listeners = new Set<() => void>();
let faults: ReadonlyArray<SlotFault> = [];

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function contribute(slot: SlotId, contribution: SlotContribution) {
  contributions.set(slot, contribution);
  emit();
}

export function reportFault(slot: string, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (faults.some((fault) => fault.slot === slot && fault.message === message)) return;
  console.error(`[foyer] ${slot}`, error);
  faults = [...faults, { slot, message, at: Date.now() }].slice(-20);
  emit();
}

export function useFaults(): ReadonlyArray<SlotFault> {
  return useSyncExternalStore(subscribe, () => faults);
}

/** Keeps one feature's crash to itself. */
export class Boundary extends Component<
  { readonly name: string; readonly fallback?: ReactNode; readonly children: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch(error: unknown, _info: ErrorInfo) {
    reportFault(this.props.name, error);
  }

  override render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}

function patched(slot: SlotId, contribution: SlotContribution, props: Props): Props {
  if (!contribution.patch) return props;
  try {
    return contribution.patch(props);
  } catch (error) {
    reportFault(slot, error);
    return props;
  }
}

const useContribution = (slot: SlotId) =>
  useSyncExternalStore(subscribe, () => contributions.get(slot) ?? EMPTY);

function Inside({ slot }: { readonly slot: SlotId }) {
  const { inside: Content } = useContribution(slot);
  return Content ? (
    <Boundary name={slot}>
      <Content />
    </Boundary>
  ) : null;
}

/** Wraps one upstream component. The build calls this from the module that stands in for it. */
export function wrapSlot<P extends object>(
  slot: SlotId,
  Upstream: ComponentType<P>,
): ComponentType<P> {
  const Original = Upstream as unknown as ComponentType<Props>;
  // This is there from the first render, so T3's pages keep their place when Foyer arrives.
  const inside = <Inside slot={slot} />;
  function FoyerSlot(given: Props) {
    const contribution = useContribution(slot);
    const props =
      slot === "layout"
        ? {
            ...given,
            children: (
              <>
                {given.children as ReactNode}
                {inside}
              </>
            ),
          }
        : given;
    const next = patched(slot, contribution, props);
    const { before: Before, after: After, replace: Replace } = contribution;
    // The original keeps its position in this list, so it stays mounted when Foyer arrives.
    return (
      <>
        {Before ? (
          <Boundary name={`${slot}:before`}>
            <Before slotProps={props} />
          </Boundary>
        ) : null}
        {Replace ? (
          <Boundary name={slot} fallback={<Original {...next} />}>
            <Replace slotProps={next} Original={Original} />
          </Boundary>
        ) : (
          <Original {...next} />
        )}
        {After ? (
          <Boundary name={`${slot}:after`}>
            <After slotProps={props} />
          </Boundary>
        ) : null}
      </>
    );
  }
  FoyerSlot.displayName = `Foyer(${slot})`;
  return memo(FoyerSlot) as unknown as ComponentType<P>;
}

/** Wraps one upstream function that takes an object. Before Foyer arrives, or if its part fails, the call goes through as it came. */
export function wrapFunction<Given, Result>(slot: SlotId, upstream: (given: Given) => Result): (given: Given) => Result {
  const original = upstream as (props: Props) => unknown;
  return (given) => {
    const contribution = contributions.get(slot) ?? EMPTY;
    const props = patched(slot, contribution, given as Props);
    return (contribution.call ? contribution.call(original, props) : original(props)) as Result;
  };
}

/** `?foyer=off` turns Foyer off on this device, and `?foyer=on` turns it back on. */
function isOff(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const flag = /[?&#]foyer=(on|off)\b/.exec(window.location.href)?.[1];
    if (flag === "off") window.localStorage.setItem(OFF_KEY, "1");
    if (flag === "on") window.localStorage.removeItem(OFF_KEY);
    return window.localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}

if (!isOff()) {
  import("../index").then((module) => module.start()).catch((error) => reportFault("start", error));
}
