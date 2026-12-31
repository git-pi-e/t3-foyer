// Foyer's own controls, built on native elements.
// They carry T3's `data-slot` names, so a theme that restyles buttons restyles these too.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { createPortal } from "react-dom";

import { Boundary } from "../kernel/slot";
import { CANVAS_ICONS, ICONS, type IconName } from "./icons";

export type { IconName };

export const isIcon = (name: string): name is IconName => Object.hasOwn(ICONS, name);

const DRAWINGS: Readonly<Record<string, string>> = { ...ICONS, ...CANVAS_ICONS };

export function Icon({ name, size = 16 }: { readonly name: string; readonly size?: number }) {
  return (
    <svg
      aria-hidden="true"
      className="lucide fy-icon"
      width={size}
      height={size}
      viewBox="0 0 256 256"
      fill="currentColor"
      dangerouslySetInnerHTML={{ __html: DRAWINGS[Object.hasOwn(DRAWINGS, name) ? name : "circle"]! }}
    />
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon?: string;
  readonly look?: "pill" | "solid" | "quiet";
}

export function Button({ icon, look = "pill", children, className = "", ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      data-slot="button"
      {...rest}
      className={`fy-button fy-button-${look} ${children === undefined ? "fy-button-icon" : ""} ${className}`}
    >
      {icon ? <Icon name={icon} size={15} /> : null}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  icon,
  ...rest
}: Omit<ButtonProps, "children" | "icon"> & { readonly label: string; readonly icon: string }) {
  return <Button look="quiet" {...rest} icon={icon} aria-label={label} title={label} />;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  readonly checked: boolean;
  readonly onChange: (next: boolean) => void;
  readonly label: string;
  readonly disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      data-slot="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className="fy-switch"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  readonly options: ReadonlyArray<{
    readonly value: T;
    readonly label: string;
    readonly disabled?: string;
  }>;
  readonly value: T;
  readonly onChange: (next: T) => void;
  readonly label: string;
  readonly className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`fy-segmented ${className}`}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          // It still takes a click, because a dead button cannot say what it needs.
          aria-disabled={option.disabled !== undefined}
          title={option.disabled}
          onClick={() => (option.disabled === undefined ? onChange(option.value) : toast(option.disabled))}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** Says so when a panel or dialog crashes, because an empty box would look like missing data. */
function Contained({ name, children }: { readonly name: string; readonly children: ReactNode }) {
  return (
    <Boundary name={name} fallback={<Empty>This part stopped working. Customize, Health says why.</Empty>}>
      {children}
    </Boundary>
  );
}

/** A native modal dialog, which traps focus and closes on Escape by itself. */
export function Dialog({
  title,
  onClose,
  children,
  wide = false,
}: {
  readonly title: string;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      data-slot="dialog-popup"
      aria-labelledby={titleId}
      className={`fy-dialog ${wide ? "fy-dialog-wide" : ""}`}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="fy-dialog-body">
        <header>
          <h2 id={titleId}>{title}</h2>
          <IconButton label="Close" icon="close" onClick={onClose} />
        </header>
        <Contained name={`dialog: ${title}`}>{children}</Contained>
      </div>
    </dialog>
  );
}

/** Where a panel of this width goes: under the button, or above it where there is more room, and never off the window. */
export function placeBeside(rect: DOMRect, width: number, align: "start" | "end"): CSSProperties {
  const wanted = align === "end" ? rect.right - width : rect.left;
  const below = window.innerHeight - rect.bottom - 16;
  const above = rect.top - 16;
  const upward = below < 260 && above > below;
  const left = Math.max(8, Math.min(wanted, window.innerWidth - width - 8));
  // It grows out of the middle of its button, so it is plain which one opened it.
  const from = Math.max(12, Math.min(rect.left + rect.width / 2 - left, width - 12));
  return {
    left,
    transformOrigin: `${Math.round(from)}px ${upward ? "100%" : "0"}`,
    maxHeight: Math.max(160, upward ? above : below),
    ...(upward ? { bottom: window.innerHeight - rect.top + 8 } : { top: rect.bottom + 8 }),
  };
}

/** What a panel grows from once it has its place. The stylesheet eases the step, and leaves it out for people who asked for less motion. */
const UNPLACED: CSSProperties = { opacity: 0, scale: "0.96" };

/**
 * A button with a panel under it. The panel is in the top layer, so nothing clips it.
 * The browser pairs the two through `popoverTarget`, so a second click closes the panel.
 * With `press` it opens as the mouse button goes down, and letting go over one of its buttons presses that, as in a menu on the Mac.
 */
export function Popover({
  trigger,
  children,
  className = "",
  align = "end",
  press = false,
}: {
  readonly trigger: (button: {
    readonly "aria-expanded": boolean;
    readonly popoverTarget: string;
    readonly onPointerDown?: (event: PointerEvent<HTMLButtonElement>) => void;
    readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  }) => ReactNode;
  readonly children: (close: () => void) => ReactNode;
  readonly className?: string;
  readonly align?: "start" | "end";
  readonly press?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  // The press that opened the panel is not over yet.
  const isPressing = useRef(false);
  const pressed = {
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => {
      isPressing.current = false;
      if (event.pointerType !== "mouse" || event.button !== 0 || event.ctrlKey || panel.current?.matches(":popover-open")) return;
      isPressing.current = true;
      panel.current?.showPopover();
    },
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      // The end of the same press, which would close the panel again.
      if (isPressing.current && event.detail > 0) event.preventDefault();
      isPressing.current = false;
    },
  };
  useEffect(() => {
    const element = panel.current;
    if (!element) return;
    const onToggle = (event: Event) => {
      const opened = (event as ToggleEvent).newState === "open";
      setOpen(opened);
      if (!opened) setPlace(null);
    };
    element.addEventListener("toggle", onToggle);
    return () => element.removeEventListener("toggle", onToggle);
  }, []);
  useLayoutEffect(() => {
    // A closed panel measures nothing. Asking for a place makes the browser style the whole page first, and every thread has several of these.
    if (!open || !panel.current || !anchor.current) return;
    const own = anchor.current.getBoundingClientRect();
    // A button that a narrow row keeps in its menu for more opens its panel where that menu's button is.
    const menu = own.width === 0 ? anchor.current?.closest("[data-overflow]")?.querySelector("[data-overflow-button]") : null;
    // The browser sends Tab into a panel after its button. A button that is not on screen cannot hand it over.
    if (own.width === 0) panel.current.focus({ preventScroll: true });
    setPlace(placeBeside(menu?.getBoundingClientRect() ?? own, panel.current.offsetWidth, align));
  }, [open, align]);
  return (
    <span ref={anchor} className="fy-popover-anchor">
      {trigger({ "aria-expanded": open, popoverTarget: id, ...(press ? pressed : {}) })}
      {/* In the body, because the header and wallpaper recolour everything inside them. */}
      {createPortal(
        <div
          ref={panel}
          id={id}
          popover="auto"
          tabIndex={-1}
          data-slot="popover-popup"
          className={`fy-popover ${className}`}
          // Clear and a little small until it has a place. Hiding it outright would block focus inside it.
          style={place ?? UNPLACED}
          onPointerUp={(event) => {
            if (!isPressing.current) return;
            isPressing.current = false;
            (event.target as Element).closest("button")?.click();
          }}
        >
          {open ? <Contained name="panel">{children(() => panel.current?.hidePopover())}</Contained> : null}
        </div>,
        document.body,
      )}
    </span>
  );
}

export function Empty({ children }: { readonly children: ReactNode }) {
  return <p className="fy-empty">{children}</p>;
}

interface ToastEntry {
  readonly id: number;
  readonly text: string;
}

let toasts: ReadonlyArray<ToastEntry> = [];
let nextToast = 0;
const toastListeners = new Set<() => void>();
const publishToasts = (next: ReadonlyArray<ToastEntry>) => {
  toasts = next;
  for (const listener of toastListeners) listener();
};

export function toast(text: string) {
  const id = nextToast++;
  publishToasts([...toasts, { id, text }].slice(-3));
  setTimeout(() => publishToasts(toasts.filter((entry) => entry.id !== id)), 6_000);
}

export function Toasts() {
  const shown = useSyncExternalStore(
    (listener) => {
      toastListeners.add(listener);
      return () => {
        toastListeners.delete(listener);
      };
    },
    () => toasts,
  );
  const box = useRef<HTMLDivElement>(null);
  const newest = shown.at(-1)?.id;
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // An open dialog lies over everything but the layer it is in. What is opened last there is on top.
    if (element.matches(":popover-open")) element.hidePopover();
    if (newest !== undefined) element.showPopover();
  }, [newest]);
  // In the body, because Fleet's quick view cuts everything in T3's own window down to the chat.
  return createPortal(
    <div ref={box} popover="manual" className="fy-toasts" role="status">
      {shown.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>,
    document.body,
  );
}

// One clock for every part that shows a time.
// With a timer each, they would draw at a dozen different moments in every half minute, and go on while the window is hidden.
let now = Date.now();
const clockListeners = new Set<() => void>();
let stopClock: (() => void) | null = null;

function startClock(): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;
  const tick = () => {
    now = Date.now();
    for (const listener of [...clockListeners]) listener();
  };
  const run = () => {
    clearInterval(timer);
    timer = document.hidden ? undefined : setInterval(tick, 30_000);
  };
  const onShown = () => {
    run();
    // The times on screen are as old as the window was hidden.
    if (!document.hidden) tick();
  };
  document.addEventListener("visibilitychange", onShown);
  now = Date.now();
  run();
  return () => {
    document.removeEventListener("visibilitychange", onShown);
    clearInterval(timer);
  };
}

function watchClock(listener: () => void) {
  clockListeners.add(listener);
  stopClock ??= startClock();
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size > 0) return;
    stopClock?.();
    stopClock = null;
  };
}

/** The current time, refreshed every half minute while the window can be seen. */
export function useNow(): number {
  return useSyncExternalStore(watchClock, () => now);
}
