// Small pieces that several tiles and sheets are made of.
import type { ButtonHTMLAttributes, ReactNode } from "react";

import { Act } from "../parts";

/** A line over a terminal or a screen that says why nothing goes on in it. `again` is the word on its button, if anything can be done. */
export function Strip({ text, again, onAgain }: { readonly text: string; readonly again: string | null; readonly onAgain: () => void }) {
  return (
    <div className="fc-strip" role="status">
      {text}
      {again ? (
        <Act icon="refresh" label={again} onClick={onAgain}>
          {again}
        </Act>
      ) : null}
    </div>
  );
}

/** A row of a list that does something, with a word at its end. */
export function Item({ hint, children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { readonly hint: string }) {
  return (
    <li>
      <button type="button" className="fc-item fc-focus" {...rest}>
        {children}
        <small>{hint}</small>
      </button>
    </li>
  );
}

export type Tone = "wait" | "bad" | undefined;

/** A name, a number and its bar. `share` goes from 0 to 100, and more fills it as well. */
export function Gauge({ name, value, share, tone, title, children }: {
  readonly name: string;
  readonly value: string;
  readonly share: number;
  readonly tone: Tone;
  readonly title?: string;
  readonly children?: ReactNode;
}) {
  return (
    <span className="fc-gauge" data-tone={tone} title={title}>
      <span className="fc-cut">{name}</span>
      <output>{value}</output>
      <i style={{ backgroundSize: `${Math.min(100, share)}% 100%` }} />
      {children}
    </span>
  );
}
