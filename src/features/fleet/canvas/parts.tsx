// Small controls that every part of the canvas shares, on native elements.
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

import { Boundary } from "../../../kernel/slot";
import { Icon } from "../../../ui/kit";

/** Keeps a crash to one part, and lets the person try that part again. */
export function Part({ name, className = "", children }: { readonly name: string; readonly className?: string; readonly children: ReactNode }) {
  const [round, setRound] = useState(0);
  return (
    <Boundary
      key={round}
      name={`fleet ${name}`}
      fallback={
        <p className={`fc-broken ${className}`}>
          This part stopped working.
          <button type="button" className="fc-act" onClick={() => setRound(round + 1)}>
            Try again
          </button>
        </p>
      }
    >
      {children}
    </Boundary>
  );
}

interface ActProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly icon: string;
  /** Read out and shown as the tooltip. */
  readonly label: string;
  readonly size?: number;
}

/** A button. With children they stand beside the icon, and `label` still says what it does. */
export function Act({ icon, label, size = 16, className = "", children, ...rest }: ActProps) {
  return (
    <button type="button" aria-label={label} title={label} {...rest} className={`fc-act ${className}`}>
      <Icon name={icon} size={size} />
      {children}
    </button>
  );
}

/** How long the second press counts. */
const SURE = 4_000;

/** Something that cannot be taken back. The first press asks, and only the second one does it. */
export function Sure({ ask, onSure, children, ...rest }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & { readonly ask: string; readonly onSure: () => void }) {
  const [asks, setAsks] = useState(false);
  useEffect(() => {
    if (!asks) return;
    const timer = setTimeout(() => setAsks(false), SURE);
    return () => clearTimeout(timer);
  }, [asks]);
  return (
    <button
      type="button"
      className="fc-act"
      {...rest}
      data-asks={asks || undefined}
      onBlur={() => setAsks(false)}
      onClick={() => {
        setAsks(!asks);
        if (asks) onSure();
      }}
    >
      {asks ? ask : children}
    </button>
  );
}
