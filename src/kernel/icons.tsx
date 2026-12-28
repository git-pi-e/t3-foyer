// Draws T3's own icons in the style of Foyer's, so the two do not stand side by side in different hands.
// The build puts this in front of Lucide, the icon library T3 uses. An icon without a match here stays as T3 has it.
import { createElement, forwardRef, useSyncExternalStore, type ComponentType, type SVGProps } from "react";

import { GLYPHS, SOLID } from "./glyphs";

interface IconProps extends SVGProps<SVGSVGElement> {
  readonly size?: string | number;
  readonly absoluteStrokeWidth?: boolean;
}

/** Sent by Foyer's settings, which load after T3 has drawn its first icons. */
export const ICONS_EVENT = "foyer:icons";

function read(): boolean {
  if (typeof window === "undefined") return false;
  try {
    // The address counts first, because the first icons are drawn before `isOff` in slot.tsx has stored it.
    const flag = /[?&#]foyer=(on|off)\b/.exec(window.location.href)?.[1];
    if (flag === "off" || (flag !== "on" && window.localStorage.getItem("foyer:off") === "1")) return false;
    const chosen = (settings: unknown) => (settings as { features?: { t3Icons?: unknown } } | null)?.features?.t3Icons;
    const saved = chosen(JSON.parse(window.localStorage.getItem("foyer:config:v1") ?? "null"));
    if (typeof saved === "boolean") return saved;
    return typeof __FOYER_DEFAULTS__ === "undefined" || chosen(__FOYER_DEFAULTS__) !== false;
  } catch {
    return true;
  }
}

let shown = read();
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  const update = (event: Event) => {
    if (event instanceof StorageEvent && event.key !== null && !["foyer:off", "foyer:config:v1"].includes(event.key)) return;
    const told: unknown = event instanceof CustomEvent ? event.detail : null;
    const next = typeof told === "boolean" ? told : read();
    if (next === shown) return;
    shown = next;
    for (const listener of listeners) listener();
  };
  window.addEventListener(ICONS_EVENT, update);
  window.addEventListener("storage", update);
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

// An icon with a colour of its own for its inside or its outline, such as a badge that covers what lies behind it.
// Phosphor's shapes have no inside and outline to colour apart, so T3's own drawing stays there.
const TWO_COLOURS = /(?:^|[\s:])(?:fill-(?!none\b|current\b)|stroke-(?!current\b|muted-foreground\b|\[?[\d.]))/;

/** Stands in for one Lucide icon and takes the same props. */
export function redrawn(name: string, Original: ComponentType<IconProps> | undefined) {
  const glyph = GLYPHS[name];
  if (!Original || glyph === undefined) return Original;
  const solid = SOLID[name];
  const Redrawn = forwardRef<SVGSVGElement, IconProps>(function Redrawn(props, ref) {
    const own = useSyncExternalStore(subscribe, () => shown);
    if (!own || TWO_COLOURS.test(props.className ?? "")) return createElement(Original, { ...props, ref } as IconProps);
    // Lucide draws with lines and Phosphor with shapes, so what only concerns a line has nothing to act on.
    const { size = 24, className = "", children, absoluteStrokeWidth: _absolute, strokeWidth: _width, stroke: _stroke, fill, ...rest } = props;
    const filled = solid !== undefined && (/(?:^|\s)fill-(?!none\b)/.test(className) || (fill !== undefined && fill !== "none"));
    const labelled = children != null || rest["aria-label"] !== undefined || rest["aria-labelledby"] !== undefined || rest.role !== undefined;
    return (
      <svg
        ref={ref}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 256 256"
        fill="currentColor"
        aria-hidden={labelled ? undefined : true}
        {...rest}
        className={`lucide lucide-${name} ${className}`}
      >
        {children}
        <g dangerouslySetInnerHTML={{ __html: filled ? solid : glyph }} />
      </svg>
    );
  });
  Redrawn.displayName = `Foyer(${name})`;
  return Redrawn;
}
