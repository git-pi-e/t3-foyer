// The stylesheet's colours as text, for what is painted on a canvas element.
const ROLES = { bg: "--fc-bg", fg: "--fc-fg", card: "--fc-card", accent: "--fc-accent", hue3: "--fleet-violet" } as const;

export type Palette = Readonly<Record<keyof typeof ROLES, string>>;

/** Read it once after each change of `state.look`, and never while painting. */
export function readPalette(dialog: HTMLElement): Palette {
  // The browser works out a mix of colours only for a real property, so one element wears each of them in turn.
  const probe = document.createElement("i");
  probe.hidden = true;
  dialog.append(probe);
  const colours = Object.entries(ROLES).map(([role, variable]) => {
    probe.style.color = `var(${variable})`;
    return [role, getComputedStyle(probe).color];
  });
  probe.remove();
  return Object.fromEntries(colours) as unknown as Palette;
}
